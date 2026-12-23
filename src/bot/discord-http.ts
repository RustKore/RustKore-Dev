import { BOT_GROUNDED_BUDGET, readBotAdmissionLimits, readBotKillSwitches } from './config';
import { deriveLedgerKey, normalizeRequest, type AuthorizedContext, type BotRequest } from './contracts';
import { BotBudgetLedger, type D1DatabaseLike } from './budget';
import { RequestRateLimiter } from './limits';
import { queryDeterministic, type BotQueryResult } from './queries';
import { retrieveAfterDeterministicWithArchitecture, type KnowledgeEvidence } from './knowledge';
import { inferenceAllowed, usageNeurons } from './inference';
import { type EvidenceSelection, type SelectableEvidence } from './hybrid';
import { GROUNDED_INFERENCE_TIMEOUT_MS, WorkersAiProvider } from './workers-ai';
import {
	collectInitialGroundedSources,
	createGroundedToolExecutor,
	GROUNDED_DISCORD_DELIVERY_RESERVE_MS,
	GROUNDED_RUNTIME_SAFETY_MARGIN_MS,
	runGroundedConversation,
	type GroundedSource,
} from './grounded-generation';
import { recordBotOperationalMetric } from './metrics';
import { decisionEmbed, type DecisionEmbedContent, type DecisionSnapshot } from '../discord-events';
import { ARCHITECTURE_PORTUGUESE_BUTTON_ID } from '../../integrations/discord/architecture-components.js';
import { architecturePublicationDigest, sha256Json } from '../../integrations/discord/architecture-publication-approval.js';

export const DISCORD_INTERACTION_PATH = '/api/bot/interactions';
export const DISCORD_BODY_LIMIT = 16 * 1024;
const OFFICIAL_GUILD = '1578496950393639105';
const MAX_ALLOWED_BOT_CHANNELS = 50;
const TIMESTAMP_WINDOW_SECONDS = 300;
const MAX_REPLY_CHARS = 1_900;
/** Leave half a second inside the Worker post-response execution ceiling. */
const DEFERRED_GROUNDED_EXECUTION_MS = 29_500;
const limiter = new RequestRateLimiter({ perActor: 6, perConversation: 60, windowMs: 60_000, maxKeys: 10_000 });

export function validateAiSelection(
	selection: unknown,
	evidence: SelectableEvidence[],
	usage: { inputTokens: number; outputTokens: number },
): selection is EvidenceSelection {
	if (!selection || typeof selection !== 'object' || Array.isArray(selection)) return false;
	const value = selection as { status?: unknown; evidenceIds?: unknown };
	if (Object.keys(selection).length !== 2 || Object.keys(selection).some((key) => key !== 'status' && key !== 'evidenceIds')) return false;
	if (!['select', 'insufficient', 'clarify', 'social'].includes(String(value.status)) || !Array.isArray(value.evidenceIds)) return false;
	const ids = value.evidenceIds;
	if (ids.length > 5 || ids.some((id) => typeof id !== 'string') || new Set(ids).size !== ids.length) return false;
	const byId = new Map(evidence.map((item) => [item.id, item]));
	if (ids.some((id) => !byId.has(id))) return false;
	const selected = new Set(ids as string[]);
	for (const id of selected) {
		for (const required of byId.get(id)?.requiredEvidenceIds ?? []) if (!selected.has(required)) return false;
	}
	if (value.status === 'select' ? ids.length === 0 : ids.length !== 0) return false;
	return usageNeurons(usage) !== null;
}

type Env = {
	rustkore_db: D1DatabaseLike;
	API_RATE_LIMITER?: { limit(input: { key: string; delta?: number }): Promise<{ success: boolean }> };
	BOT_ENABLED?: string;
	BOT_AI_ENABLED?: string;
	BOT_GATEWAY_ENABLED?: string;
	BOT_DAILY_REQUEST_LIMIT?: string;
	BOT_DAILY_ACTOR_LIMIT?: string;
	BOT_ALLOWED_CHANNEL_IDS?: string;
	DISCORD_APPLICATION_ID?: string;
	DISCORD_APPLICATION_PUBLIC_KEY?: string;
	DISCORD_DECISIONS_FORUM_CHANNEL_ID?: string;
	BOT_LEDGER_HMAC_SECRET?: string;
	AI?: { run(model: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown> };
};

type InteractionResponse =
	| { type: 1 }
	| { type: 4; data: { content?: string; embeds?: unknown[]; flags?: 64; allowed_mentions: { parse: [] } } }
	| { type: 5; data: { flags?: 64; allowed_mentions: { parse: [] } } };
const response = (body: InteractionResponse, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const limitReply = (content: string, max = MAX_REPLY_CHARS) => [...content].slice(0, max).join('');
const privateReply = (content: string) =>
	response({ type: 4, data: { content: limitReply(content), flags: 64, allowed_mentions: { parse: [] } } });
const privateEmbedReply = (embed: unknown) => response({ type: 4, data: { embeds: [embed], flags: 64, allowed_mentions: { parse: [] } } });
const hex = (value: string) => /^[0-9a-f]{128}$/i.test(value);
const snowflake = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);

export function parseBotAllowedChannelIds(value: string | undefined): Set<string> | null {
	if (value === undefined || value.trim() === '') return new Set();
	const entries = value.split(',').map((entry) => entry.trim());
	if (entries.length > MAX_ALLOWED_BOT_CHANNELS || entries.some((entry) => !snowflake(entry))) return null;
	return new Set(entries);
}

async function verifySignature(request: Request, body: Uint8Array, publicKeyHex: string): Promise<boolean> {
	const signatureHex = request.headers.get('X-Signature-Ed25519') ?? '';
	const timestamp = request.headers.get('X-Signature-Timestamp') ?? '';
	if (!hex(signatureHex) || !/^\d{10,13}$/.test(timestamp) || !/^[0-9a-f]{64}$/i.test(publicKeyHex)) return false;
	const seconds = Number(timestamp);
	if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1_000 - seconds) > TIMESTAMP_WINDOW_SECONDS) return false;
	try {
		const keyBytes = Uint8Array.from(publicKeyHex.match(/.{2}/g)!, (part) => Number.parseInt(part, 16));
		const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'Ed25519' }, false, ['verify']);
		const signed = new Uint8Array(timestamp.length + body.byteLength);
		signed.set(new TextEncoder().encode(timestamp));
		signed.set(body, timestamp.length);
		const signature = Uint8Array.from(signatureHex.match(/.{2}/g)!, (part) => Number.parseInt(part, 16));
		return crypto.subtle.verify('Ed25519', key, signature, signed);
	} catch {
		return false;
	}
}

function allowedConversation(payload: any, env: Env): boolean {
	if (payload.guild_id !== OFFICIAL_GUILD || !snowflake(payload.channel_id)) return false;
	const channel = payload.channel;
	if (!channel || channel.id !== payload.channel_id || !Number.isInteger(channel.type)) return false;
	if (![0, 11, 15].includes(channel.type)) return false;
	const allowed = parseBotAllowedChannelIds(env.BOT_ALLOWED_CHANNEL_IDS);
	return allowed !== null && allowed.has(channel.id);
}

function extractQuestion(payload: any): { question: string; context: AuthorizedContext } | null {
	const channelId = payload.channel_id as string;
	if (payload.data?.type === 1 && payload.data?.name === 'ask') {
		const options = payload.data.options;
		if (
			!Array.isArray(options) ||
			options.length !== 1 ||
			!['question', 'pergunta'].includes(options[0]?.name) ||
			typeof options[0]?.value !== 'string'
		)
			return null;
		return {
			question: options[0].value,
			context: {
				visibility: 'public_project',
				serverId: payload.guild_id,
				channelId,
				conversationId: channelId,
				relationship: 'new_message',
				references: [],
			},
		};
	}
	if (payload.data?.type === 3 && ['Ask RustKore', 'Perguntar ao RustKore'].includes(payload.data?.name)) {
		const targetId = payload.data.target_id;
		const message = snowflake(targetId) ? payload.data.resolved?.messages?.[targetId] : null;
		if (
			!message ||
			message.id !== targetId ||
			message.channel_id !== channelId ||
			!snowflake(message.author?.id) ||
			message.author?.bot ||
			message.webhook_id ||
			typeof message.content !== 'string' ||
			new TextEncoder().encode(message.content).byteLength > 4_000
		)
			return null;
		return {
			question: message.content,
			context: {
				visibility: 'public_project',
				serverId: payload.guild_id,
				channelId,
				conversationId: channelId,
				relationship: 'linked_project_artifact',
				references: [
					{
						id: targetId,
						kind: 'discord_correlation',
						label: 'Selected public Discord message',
						url: `https://discord.com/channels/${payload.guild_id}/${channelId}/${targetId}`,
					},
				],
			},
		};
	}
	return null;
}

function formattedQuery(result: BotQueryResult): string {
	const citations = result.citations.slice(0, 3).map((item) => `[${item.label}](${item.url})`);
	const citationText = citations.join(' · ');
	const textLimit = Math.max(0, MAX_REPLY_CHARS - (citationText ? citationText.length + 2 : 0));
	return `${result.text.slice(0, textLimit)}${citationText ? `\n\n${citationText}` : ''}`;
}
function localeOf(payload: any) {
	return typeof payload.locale === 'string' ? payload.locale : typeof payload.guild_locale === 'string' ? payload.guild_locale : 'en';
}
function localeForQuestion(question: string, fallback: string): string {
	const text = question
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	if (/[ãõç]/i.test(question) || /\b(como|qual|quais|porque|projeto|funciona|devera|est[aá]|sao|entre|navegacao)\b/.test(text))
		return 'pt-BR';
	if (/\b(what|which|how|why|where|when|does|should|work|project|between|implemented|planned)\b/.test(text)) return 'en';
	return fallback;
}
function messageFor(payload: any, pt: string, en: string) {
	return localeOf(payload).toLowerCase().startsWith('pt') ? pt : en;
}

export type VerifiedPortuguesePublication = DecisionEmbedContent & { sourceContentSha256: string; sourceRevision: number };
const exactObjectKeys = (value: unknown, keys: readonly string[]) => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join('|') === [...keys].sort().join('|');

/** A translation is usable only for the exact approved English publication copy and copy revision assessed. */
export async function verifyCurrentPortuguesePublication(input: {
	copyJson: unknown; copySha256: unknown; copyApprovalState: unknown; copySourceRevision: unknown; copySourceSha256: unknown; currentSourceSha256: unknown;
	translationLocale: unknown; translationJson: unknown; translationSha256: unknown; translationSourceRevision: unknown; translationSourceContentSha256: unknown;
	assessmentJson: unknown; assessmentSha256: unknown;
}): Promise<VerifiedPortuguesePublication | null> {
	if (typeof input.copyJson !== 'string' || typeof input.copySha256 !== 'string' || input.copyApprovalState !== 'approved' ||
		typeof input.copySourceSha256 !== 'string' || typeof input.currentSourceSha256 !== 'string' || input.copySourceSha256 !== input.currentSourceSha256 ||
		input.translationLocale !== 'pt-BR' || typeof input.translationJson !== 'string' || typeof input.translationSha256 !== 'string' ||
		input.translationSourceContentSha256 !== input.copySha256 || Number(input.translationSourceRevision) !== Number(input.copySourceRevision) ||
		typeof input.assessmentJson !== 'string' || typeof input.assessmentSha256 !== 'string') return null;
	try {
		const copy = JSON.parse(input.copyJson), translated = JSON.parse(input.translationJson), assessment = JSON.parse(input.assessmentJson);
		if (await sha256Json(copy) !== input.copySha256 || await sha256Json(translated) !== input.translationSha256 || await sha256Json(assessment) !== input.assessmentSha256) return null;
		const keys = ['title','question','discussion','conclusion','alternatives'];
		if (!exactObjectKeys(copy,keys) || !exactObjectKeys(translated,keys) ||
			![copy,translated].every((item:any)=>typeof item.title==='string'&&typeof item.question==='string'&&typeof item.discussion==='string'&&typeof item.conclusion==='string'&&Array.isArray(item.alternatives)) ||
			translated.alternatives.length !== copy.alternatives.length) return null;
		if (!copy.alternatives.every((item:any)=>exactObjectKeys(item,['id','title'])&&typeof item.id==='string'&&item.id&&typeof item.title==='string'&&item.title.trim()) ||
			!translated.alternatives.every((item:any,index:number)=>exactObjectKeys(item,['id','title'])&&typeof item.id==='string'&&typeof item.title==='string'&&item.title.trim()&&item.id===copy.alternatives[index].id)) return null;
		const automatedAssessment=assessment?.kind==='automated_semantic'&&assessment?.result==='equivalent'&&typeof assessment?.agent==='string'&&Boolean(assessment.agent)&&typeof assessment?.policyVersion==='string'&&typeof assessment?.evidence==='string'&&Boolean(assessment.evidence.trim())&&assessment.englishContentSha256===input.copySha256&&assessment.translationContentSha256===input.translationSha256;
		const humanAssessment=assessment?.kind==='human_editorial_review'&&assessment?.result==='equivalent'&&typeof assessment?.reviewerId==='string'&&Boolean(assessment.reviewerId)&&Number.isSafeInteger(assessment?.reviewedAt)&&typeof assessment?.authorizationReference==='string'&&Boolean(assessment.authorizationReference.trim())&&assessment.sourceContentSha256===input.copySha256&&assessment.translationContentSha256===input.translationSha256;
		if (!automatedAssessment&&!humanAssessment) return null;
		return {title:translated.title,problem:translated.question,discussion:translated.discussion,conclusion:translated.conclusion||null,
			alternatives:translated.alternatives.map((item:any)=>({id:item.id,title:item.title})),sourceContentSha256:input.copySha256,sourceRevision:Number(input.copySourceRevision)};
	} catch { return null; }
}

async function architecturePortugueseReply(payload: any, env: Env, deadline: number): Promise<Response> {
	const unavailable = 'A versão em português desta publicação não está disponível no momento.';
	const message = payload.message, member = payload.member?.user ?? payload.user;
	if (payload.guild_id!==OFFICIAL_GUILD||!snowflake(payload.channel_id)||!snowflake(message?.id)||message.channel_id!==payload.channel_id||message.author?.bot!==true||!snowflake(member?.id)||member.bot===true||!snowflake(env.DISCORD_DECISIONS_FORUM_CHANNEL_ID)) return privateReply(unavailable);
	try {
		const linked=await awaitWithinDeadline(env.rustkore_db.prepare(`SELECT d.id,d.title,d.problem,d.decision_class AS decisionClass,d.status,d.question_state AS questionState,d.conclusion,d.revision,d.discord_topic_url AS discordTopicUrl,
			COALESCE((SELECT canonical_id FROM decision_identity_associations a WHERE a.decision_id=d.id LIMIT 1),d.id) AS publicId,alt.id AS alternativeId,alt.title AS alternativeTitle,alt.position,
			classification.primary_theme AS primaryTheme,classification.secondary_theme AS secondaryTheme,
			copy.content_json AS publicationCopyJson,copy.content_sha256 AS publicationCopySha256,copy.source_revision AS copySourceRevision,copy.source_sha256 AS copySourceSha256,copy.approval_state AS copyApprovalState,
			translation.locale AS translationLocale,translation.content_json AS translationJson,translation.content_sha256 AS translationSha256,translation.source_revision AS translationSourceRevision,
			translation.source_content_sha256 AS translationSourceContentSha256,translation.assessment_json AS translationAssessmentJson,translation.assessment_sha256 AS translationAssessmentSha256
			FROM discord_entity_links link JOIN architecture_decisions d ON d.id=link.decision_id
			LEFT JOIN architecture_question_discord_classification classification ON classification.decision_id=d.id
			LEFT JOIN discord_architecture_publication_copies copy ON copy.decision_id=d.id
			LEFT JOIN discord_architecture_publication_translations translation ON translation.decision_id=d.id AND translation.locale='pt-BR'
			LEFT JOIN architecture_alternatives alt ON alt.decision_id=d.id
			WHERE link.entity_type='decision' AND link.destination_key='discussions' AND link.target_kind='forum_thread' AND link.guild_id=? AND link.thread_id=? AND link.starter_message_id=? AND link.channel_id=?
			AND d.visibility='public' AND d.status<>'draft' ORDER BY alt.position,alt.id LIMIT 20`).bind(OFFICIAL_GUILD,payload.channel_id,message.id,env.DISCORD_DECISIONS_FORUM_CHANNEL_ID).all<any>(),deadline);
		const rows=linked.results??[];if(!rows.length)return privateReply(unavailable);const decision=rows[0];
		const currentAlternatives=rows.filter((row:any)=>typeof row.alternativeId==='string'&&typeof row.alternativeTitle==='string').filter((row:any,index:number,all:any[])=>all.findIndex((candidate)=>candidate.alternativeId===row.alternativeId)===index).map((row:any)=>({id:String(row.alternativeId),title:String(row.alternativeTitle)}));
		const sourceSha256=await awaitWithinDeadline(architecturePublicationDigest({id:decision.id,title:decision.title,problem:decision.problem,decisionClass:decision.decisionClass,conclusion:decision.conclusion??null,alternatives:currentAlternatives}),deadline);
		const editorial=await awaitWithinDeadline(verifyCurrentPortuguesePublication({copyJson:decision.publicationCopyJson,copySha256:decision.publicationCopySha256,copyApprovalState:decision.copyApprovalState,
			copySourceRevision:decision.copySourceRevision,copySourceSha256:decision.copySourceSha256,currentSourceSha256:sourceSha256,translationLocale:decision.translationLocale,translationJson:decision.translationJson,
			translationSha256:decision.translationSha256,translationSourceRevision:decision.translationSourceRevision,translationSourceContentSha256:decision.translationSourceContentSha256,
			assessmentJson:decision.translationAssessmentJson,assessmentSha256:decision.translationAssessmentSha256}),deadline);
		if(!editorial)return privateReply(unavailable);
		const snapshot:DecisionSnapshot={id:String(decision.id),publicId:String(decision.publicId),sourceSha256,discordTopicUrl:decision.discordTopicUrl??null,title:String(decision.title),problem:String(decision.problem),discussion:'',decisionClass:String(decision.decisionClass),primaryTheme:String(decision.primaryTheme??""),secondaryTheme:typeof decision.secondaryTheme==="string"?decision.secondaryTheme:null,
			state:String(decision.status),questionState:decision.questionState==='open'||decision.questionState==='closed'?decision.questionState:null,conclusion:typeof decision.conclusion==='string'?decision.conclusion:null,
			alternatives:currentAlternatives.map((alternative)=>({...alternative,advantages:[],disadvantages:[],tradeoffs:[]}))};
		const embed=decisionEmbed(snapshot,{entityType:'decision',entityId:snapshot.id,sourceActivityId:'translation',aggregateRevision:Number(decision.revision)},{locale:'pt-BR',content:editorial,footerIconUrl:message.embeds?.[0]?.footer?.icon_url??null,rejectTruncation:true});
		return privateEmbedReply(embed);
	} catch { return privateReply(unavailable); }
}

function evidenceCitation(evidence: KnowledgeEvidence) {
	return {
		id: evidence.id,
		kind:
			evidence.source.type === 'roadmap'
				? ('roadmap' as const)
				: evidence.source.type === 'architecture'
					? ('architecture' as const)
					: ('repository_file' as const),
		label:
			`${evidence.source.repository === 'rustkore' ? 'RustKore' : 'RustKore-DEV'}: ${evidence.source.title}${evidence.source.section ? ` — ${evidence.source.section}` : ''}`.slice(
				0,
				160,
			),
		url: evidence.source.url,
		state: evidence.state,
	};
}

function knowledgeReply(payload: any, status: 'ambiguous' | 'none' | 'unavailable') {
	if (status === 'unavailable')
		return messageFor(
			payload,
			'A fonte está temporariamente indisponível. Tente novamente mais tarde.',
			'The source is temporarily unavailable. Please try again later.',
		);
	if (status === 'ambiguous')
		return messageFor(
			payload,
			'Não consegui identificar com segurança o aspecto do RustKore. Você pode especificar o componente ou comportamento?',
			'I could not identify the RustKore aspect with confidence. Could you specify the component or behavior?',
		);
	return messageFor(
		payload,
		'Não encontrei evidências públicas suficientes para responder a essa pergunta.',
		'I could not find enough public evidence to answer that question.',
	);
}

function relatedSourcesReply(payload: any, evidence: KnowledgeEvidence[]) {
	const links = evidence.slice(0, 3).map(evidenceCitation);
	const languagePt = localeOf(payload).toLowerCase().startsWith('pt');
	const text = languagePt
		? 'Encontrei fontes relacionadas, mas não uma resposta objetiva que corresponda diretamente à pergunta.'
		: 'I found related sources, but not a direct, deterministic answer to this question.';
	return `${text}\n\n${links.map((item) => `[${item.label}](${item.url})`).join(' · ')}`.slice(0, MAX_REPLY_CHARS);
}

type InteractionExecutionContext = { waitUntil(promise: Promise<unknown>): void };
const webhookBase = (applicationId: string, token: string) =>
	`https://discord.com/api/v10/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(token)}/messages/@original`;

async function editOriginalResponse(payload: any, content: string, timeoutMs = GROUNDED_DISCORD_DELIVERY_RESERVE_MS): Promise<boolean> {
	const token = payload.token;
	if (
		typeof token !== 'string' ||
		token.length < 1 ||
		token.length > 256 ||
		content.length > MAX_REPLY_CHARS ||
		!Number.isFinite(timeoutMs) ||
		timeoutMs < 1
	)
		return false;
	try {
		const result = await fetch(webhookBase(payload.application_id, token), {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
			signal: AbortSignal.timeout(Math.min(GROUNDED_DISCORD_DELIVERY_RESERVE_MS, Math.floor(timeoutMs))),
		});
		return result.ok;
	} catch {
		// The original reply may have expired or Discord may be unavailable; never retry a tokenized URL.
		return false;
	}
}

function reservedDeliveryWindowMs(deadlineAt: number): number {
	const available = Math.floor(deadlineAt - performance.now() - GROUNDED_RUNTIME_SAFETY_MARGIN_MS);
	return available >= GROUNDED_DISCORD_DELIVERY_RESERVE_MS ? GROUNDED_DISCORD_DELIVERY_RESERVE_MS : 0;
}

async function finishDeferredGrounded(input: {
	payload: any;
	ledger: BotBudgetLedger;
	db: D1DatabaseLike;
	request: BotRequest;
	initialSources: GroundedSource[];
	locale: string;
	provider: WorkersAiProvider;
	startedAt: number;
	executionDeadlineAt: number;
}): Promise<void> {
	const { payload, ledger, db, request, initialSources, locale, provider, startedAt, executionDeadlineAt } = input;
	try {
		const outcome = await runGroundedConversation(
			{
				request,
				initialSources,
				provider,
				ledger,
				model: BOT_GROUNDED_BUDGET.modelId,
				maxOutputTokens: BOT_GROUNDED_BUDGET.maxOutputTokens,
				executionDeadlineAt,
				finalizeRequest: false,
				onInferenceCompleted: ({ inferenceMs, reservedNeurons, actualNeurons, usage }) =>
					recordBotOperationalMetric({
						event: 'grounded_inference_completed',
						inferenceMs,
						reservedNeurons,
						actualNeurons,
						inputTokens: usage.inputTokens,
						outputTokens: usage.outputTokens,
						...(usage.reasoningTokens === undefined ? {} : { reasoningTokens: usage.reasoningTokens }),
						totalMs: performance.now() - startedAt,
					}),
			},
			createGroundedToolExecutor(db as D1Database, locale),
		);
		if (outcome.status === 'tool_request') {
			await ledger.finishRequest(request.requestKey, 'failed').catch(() => {});
			recordBotOperationalMetric({
				event: 'inference_failed',
				reason: 'gateway_repository_tools_required',
				inferenceMs: 0,
				reservedNeurons: 0,
				totalMs: performance.now() - startedAt,
			});
			return;
		}
		const deliveryWindow = reservedDeliveryWindowMs(executionDeadlineAt);
		const delivered =
			deliveryWindow > 0
				? await editOriginalResponse(payload, outcome.text || knowledgeReply(payload, 'unavailable'), deliveryWindow)
				: false;
		await ledger.finishRequest(request.requestKey, delivered && outcome.status !== 'rejected' ? 'completed' : 'failed').catch(() => {});
		if (!delivered)
			recordBotOperationalMetric({
				event: 'inference_failed',
				reason: 'delivery_failed',
				inferenceMs: 0,
				reservedNeurons: 0,
				totalMs: performance.now() - startedAt,
			});
	} catch {
		await ledger.finishRequest(request.requestKey, 'failed').catch(() => {});
		const deliveryWindow = reservedDeliveryWindowMs(executionDeadlineAt);
		if (deliveryWindow > 0) await editOriginalResponse(payload, knowledgeReply(payload, 'unavailable'), deliveryWindow);
		recordBotOperationalMetric({
			event: 'inference_failed',
			reason: 'provider_error',
			inferenceMs: 0,
			reservedNeurons: 0,
			totalMs: performance.now() - startedAt,
		});
	}
}

export async function awaitWithinDeadline<T>(task: Promise<T>, deadline: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	return Promise.race([
		task,
		new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error('interaction_deadline')), Math.max(1, deadline - performance.now()));
		}),
	]).finally(() => {
		if (timer) clearTimeout(timer);
	});
}

async function finishRequestWithinDeadline(
	ledger: BotBudgetLedger,
	requestKey: string,
	status: 'completed' | 'rejected' | 'failed',
	deadline: number,
): Promise<void> {
	const update = ledger.finishRequest(requestKey, status);
	try {
		await awaitWithinDeadline(update, deadline);
	} catch {
		void update.catch(() => {});
	}
}

async function readBodyWithinLimit(
	request: Request,
	deadline: number,
): Promise<{ ok: true; body: Uint8Array } | { ok: false; status: 400 | 408 | 413 }> {
	const reader = request.body?.getReader();
	if (!reader) return { ok: true, body: new Uint8Array() };
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		while (true) {
			const { done, value } = await awaitWithinDeadline(reader.read(), deadline);
			if (done) break;
			total += value.byteLength;
			if (total > DISCORD_BODY_LIMIT) {
				void reader.cancel().catch(() => {});
				return { ok: false, status: 413 };
			}
			chunks.push(value);
		}
	} catch (error) {
		void reader.cancel().catch(() => {});
		return { ok: false, status: error instanceof Error && error.message === 'interaction_deadline' ? 408 : 400 };
	} finally {
		reader.releaseLock();
	}
	const body = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		body.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { ok: true, body };
}

export async function handleDiscordInteraction(request: Request, env: Env, ctx?: InteractionExecutionContext): Promise<Response> {
	const deadline = performance.now() + 2_700;
	const startedAt = performance.now();
	if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
	const contentType = (request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
	if (contentType !== 'application/json') return new Response(null, { status: 415 });
	const contentLength = request.headers.get('content-length');
	if (contentLength && !/^\d+$/.test(contentLength)) return new Response(null, { status: 400 });
	const declared = Number(contentLength ?? 0);
	if (declared > DISCORD_BODY_LIMIT) return new Response(null, { status: 413 });
	const read = await readBodyWithinLimit(request, deadline);
	if (!read.ok) return new Response(null, { status: read.status });
	const bytes = read.body;
	if (!env.DISCORD_APPLICATION_PUBLIC_KEY) return new Response(null, { status: 401 });
	let signatureValid = false;
	try {
		signatureValid = await awaitWithinDeadline(verifySignature(request, bytes, env.DISCORD_APPLICATION_PUBLIC_KEY), deadline);
	} catch {
		return new Response(null, { status: 408 });
	}
	if (!signatureValid) return new Response(null, { status: 401 });
	let payload: any;
	try {
		payload = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
	} catch {
		return new Response(null, { status: 400 });
	}
	if (
		!payload ||
		typeof payload !== 'object' ||
		Array.isArray(payload) ||
		payload.application_id !== env.DISCORD_APPLICATION_ID ||
		!snowflake(payload.id) ||
		!Number.isInteger(payload.type)
	)
		return new Response(null, { status: 400 });
	if (payload.type === 1) return response({ type: 1 });
	if (payload.type === 3 && payload.data?.custom_id === ARCHITECTURE_PORTUGUESE_BUTTON_ID) {
		if (payload.data.component_type !== 2 || !snowflake(env.DISCORD_DECISIONS_FORUM_CHANNEL_ID))
			return privateReply('A versão em português desta publicação não está disponível no momento.');
		return architecturePortugueseReply(payload, env, deadline);
	}
	if (payload.type === 2 && payload.data?.type === 1 && payload.data?.name === 'architecture') {
		return privateReply('Open the public RustKore architecture catalogue: https://rustkore.dev/architecture.html?view=decisions');
	}
	if (payload.type !== 2 || !allowedConversation(payload, env))
		return privateReply(
			messageFor(
				payload,
				'Este comando está disponível somente nos canais públicos autorizados do RustKore.',
				'This command is available only in RustKore public, authorized channels.',
			),
		);
	const command = extractQuestion(payload);
	if (!command)
		return privateReply(
			messageFor(
				payload,
				'Não consegui identificar uma pergunta suportada nessa interação. Use `/ask` para fazer uma pergunta específica sobre o projeto.',
				'I could not identify a supported question in this interaction. Use `/ask` to ask a specific question about the project.',
			),
		);
	const responseLocale = localeForQuestion(command.question, localeOf(payload));
	if (!readBotKillSwitches(env).bot || !env.BOT_LEDGER_HMAC_SECRET || new TextEncoder().encode(env.BOT_LEDGER_HMAC_SECRET).byteLength < 32)
		return privateReply(
			messageFor(payload, 'O assistente está temporariamente indisponível.', 'The assistant is temporarily unavailable.'),
		);
	let normalized: Awaited<ReturnType<typeof normalizeRequest>>;
	try {
		normalized = await awaitWithinDeadline(
			normalizeRequest(
				{
					requestId: payload.id,
					transport: 'discord_http',
					serverId: payload.guild_id,
					channelId: payload.channel_id,
					actorId: payload.member?.user?.id,
					actorKind: payload.member?.user?.bot ? 'bot' : 'human',
					text: command.question,
					locale: responseLocale,
					addressed: true,
				},
				command.context,
				env.BOT_LEDGER_HMAC_SECRET,
			),
			deadline,
		);
	} catch {
		return new Response(null, { status: 408 });
	}
	if (!normalized.ok)
		return privateReply(messageFor(payload, 'Não foi possível validar esta pergunta.', 'This question could not be validated.'));
	let conversationKey: string;
	try {
		conversationKey = await awaitWithinDeadline(deriveLedgerKey(env.BOT_LEDGER_HMAC_SECRET, 'actor', payload.channel_id), deadline);
	} catch {
		return new Response(null, { status: 408 });
	}
	if (!limiter.admit(normalized.value.actorKey, conversationKey).allowed)
		return privateReply(
			messageFor(
				payload,
				'Você atingiu o limite temporário de perguntas. Tente novamente em instantes.',
				'You have reached the temporary question limit. Try again shortly.',
			),
		);
	if (env.API_RATE_LIMITER) {
		let rateLimitSuccess = false;
		try {
			rateLimitSuccess = (
				await awaitWithinDeadline(
					env.API_RATE_LIMITER.limit({ key: `bot-interactions:${request.headers.get('cf-connecting-ip') ?? 'unknown'}` }),
					deadline,
				)
			).success;
		} catch {
			return privateReply(messageFor(payload, 'Este canal está temporariamente indisponível.', 'This channel is temporarily unavailable.'));
		}
		if (!rateLimitSuccess)
			return privateReply(
				messageFor(
					payload,
					'Este canal está recebendo muitas solicitações. Tente novamente em instantes.',
					'This channel is receiving too many requests. Try again shortly.',
				),
			);
	}
	const ledger = new BotBudgetLedger(env.rustkore_db);
	const admitted = await awaitWithinDeadline(
		ledger.beginInteractionRequest(normalized.value.requestKey, normalized.value.actorKey, readBotAdmissionLimits(env)),
		deadline,
	).catch(() => 'storage_error' as const);
	if (admitted === 'duplicate')
		return privateReply(messageFor(payload, 'Esta interação já foi processada.', 'This interaction was already processed.'));
	if (admitted !== 'created')
		return privateReply(
			admitted === 'storage_error'
				? messageFor(payload, 'Não foi possível acessar o assistente agora.', 'The assistant could not be reached right now.')
				: messageFor(
						payload,
						'O limite de solicitações foi atingido. Tente novamente mais tarde.',
						'The request limit has been reached. Try again later.',
					),
		);
	try {
		const deterministic = await awaitWithinDeadline(
			queryDeterministic(env.rustkore_db as D1Database, normalized.value.text, responseLocale),
			deadline,
		);
		const result =
			deterministic.status === 'out_of_scope' && command.context.relationship === 'linked_project_artifact'
				? { ...deterministic, status: 'ambiguous' as const, text: '' }
				: deterministic;
		const aiEnabled = inferenceAllowed(readBotKillSwitches(env)) && !!env.AI && !!ctx;
		if ((result.status === 'answer' || result.status === 'stale') && !aiEnabled) {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			recordBotOperationalMetric({ event: 'deterministic_answer', totalMs: performance.now() - startedAt });
			return response({ type: 4, data: { content: formattedQuery(result), allowed_mentions: { parse: [] } } });
		}
		if (result.status === 'social') {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			return privateReply(result.text);
		}
		// Protected deterministic sources must not be reconstructed through static retrieval or sent to AI.
		if (result.status === 'unavailable') {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			return privateReply(result.text);
		}
		if (result.status === 'out_of_scope') {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			recordBotOperationalMetric({ event: 'inference_avoided', reason: 'out_of_scope', totalMs: performance.now() - startedAt });
			return privateReply(result.text);
		}
		if (aiEnabled) {
			const retrievalStartedAt = performance.now();
			const prepared = await awaitWithinDeadline(
				collectInitialGroundedSources(env.rustkore_db as D1Database, normalized.value.text, responseLocale, result),
				deadline,
			);
			recordBotOperationalMetric({
				event: 'retrieval_completed',
				retrievalMs: performance.now() - retrievalStartedAt,
				evidenceCount: prepared.sources.length,
				excerptChars: prepared.sources.reduce((count, source) => count + source.text.length, 0),
			});
			const deferred = await awaitWithinDeadline(
				Promise.resolve(response({ type: 5, data: { allowed_mentions: { parse: [] } } })),
				deadline,
			);
			const provider = new WorkersAiProvider(env.AI!, GROUNDED_INFERENCE_TIMEOUT_MS);
			// The background deadline is anchored before waitUntil is scheduled. Each model
			// call recalculates its timeout after D1 reservation and preserves time for ledger
			// settlement, the Discord edit, and platform shutdown margin.
			const executionDeadlineAt = performance.now() + DEFERRED_GROUNDED_EXECUTION_MS;
			try {
				ctx.waitUntil(
					finishDeferredGrounded({
						payload,
						ledger,
						db: env.rustkore_db,
						request: normalized.value,
						initialSources: prepared.sources,
						locale: responseLocale,
						provider,
						startedAt,
						executionDeadlineAt,
					}),
				);
			} catch {
				await ledger.finishRequest(normalized.value.requestKey, 'failed').catch(() => {});
				return privateReply(messageFor(payload, 'Não foi possível iniciar a resposta.', 'Could not start the response.'));
			}
			return deferred;
		}
		const resolution = await retrieveAfterDeterministicWithArchitecture(env.rustkore_db as D1Database, normalized.value.text, result);
		if (resolution.retrieval) {
			recordBotOperationalMetric({
				event: 'retrieval_completed',
				retrievalMs: resolution.retrieval.metrics.elapsedMs,
				evidenceCount: resolution.retrieval.evidence.length,
				excerptChars: resolution.retrieval.metrics.excerptChars,
			});
		}
		if (resolution.status !== 'evidence_available') {
			await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
			if (resolution.status === 'no_evidence') {
				recordBotOperationalMetric({
					event: 'retrieval_empty',
					retrievalMs: resolution.retrieval.metrics.elapsedMs,
					totalMs: performance.now() - startedAt,
				});
				recordBotOperationalMetric({
					event: 'inference_avoided',
					reason: result.status === 'ambiguous' ? 'ambiguous' : 'no_evidence',
					totalMs: performance.now() - startedAt,
				});
			}
			return privateReply(knowledgeReply(payload, result.status === 'ambiguous' ? 'ambiguous' : 'none'));
		}
		await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'completed', deadline);
		recordBotOperationalMetric({ event: 'inference_avoided', reason: 'disabled', totalMs: performance.now() - startedAt });
		return privateReply(relatedSourcesReply(payload, resolution.retrieval.evidence));
	} catch {
		await finishRequestWithinDeadline(ledger, normalized.value.requestKey, 'failed', deadline);
		return privateReply(messageFor(payload, 'Não foi possível concluir a consulta agora.', 'The query could not be completed right now.'));
	}
}
