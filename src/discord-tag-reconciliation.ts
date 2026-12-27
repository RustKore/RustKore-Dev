import { readPublicArchitectureQuestions } from "./architecture.js";
import { DiscordClient } from "../integrations/discord/client.js";
import { buildArchitectureTagPlan } from "../integrations/discord/architecture-tags-plan.js";
import { sha256Json } from "../integrations/discord/architecture-publication-approval.js";
import channelConfig from "../integrations/discord/channels.json";
import { preflight, type EventEnv } from "./discord-events.js";

type Database = D1Database;
type TagReconciliationEnv = EventEnv;

const MAX_BATCH_SIZE = 10;
const validSnowflake = (value: unknown): value is string => typeof value === "string" && /^\d{17,20}$/.test(value);
const validDId = (value: unknown): value is string => typeof value === "string" && /^D\d{2}$/.test(value);

function sameArchiveInstant(left: unknown, right: unknown) {
	if (typeof left !== "string" || typeof right !== "string") return false;
	const leftMs = Date.parse(left), rightMs = Date.parse(right);
	return Number.isFinite(leftMs) && Number.isFinite(rightMs) && leftMs === rightMs;
}

function normalizeIds(value: unknown) {
	if (!Array.isArray(value) || value.length < 1 || value.length > MAX_BATCH_SIZE || value.some((item) => !validDId(item))) throw new Error("dIds must contain 1–10 canonical Dxx identifiers");
	const ids = value as string[];
	if (new Set(ids).size !== ids.length) throw new Error("dIds must be unique");
	return ids;
}

async function readDiscordPlan(db: Database, env: TagReconciliationEnv, dIds: string[]) {
	const forumId = env.DISCORD_DECISIONS_FORUM_CHANNEL_ID;
	if (!env.DISCORD_BOT_TOKEN || !validSnowflake(forumId) || !validSnowflake(env.DISCORD_APPLICATION_ID)) throw new Error("Discord publisher configuration is unavailable");
	if (env.DISCORD_EVENT_DELIVERY_ENABLED !== "true") throw new Error("Discord event delivery is disabled");
	const questions = await readPublicArchitectureQuestions(db, false);
	if (questions.length !== 53 || questions.some((question) => question.state !== "open" && question.state !== "closed")) throw new Error("Public architecture inventory is not the expected 53 questions");
	const byDId = new Map(questions.map((question: any) => [question.canonicalId, question]));
	const selected = dIds.map((dId) => byDId.get(dId));
	if (selected.some((question) => !question)) throw new Error("One or more D-IDs are not public architecture questions");

	let calls = 0;
	const client = new DiscordClient({ token: env.DISCORD_BOT_TOKEN, maxRetries: 0, timeoutMs: 5_000, fetcher: (input, init) => {
		if (++calls > 40) throw new Error("Discord verification request budget exceeded");
		const request = input instanceof Request ? input : new Request(input, init);
		return env.discord_api ? env.discord_api.fetch(request) : fetch(request);
	} });
	const checked = await preflight(client, env, forumId, "decisions", false);

	const topics = [];
	for (const question of selected as any[]) {
		const match = String(question.discordTopicUrl ?? "").match(/^https:\/\/discord\.com\/channels\/(\d{17,20})\/(\d{17,20})$/);
		if (!match || match[1] !== channelConfig.guildId) {
			topics.push({ questionId: question.canonicalId, readError: "official_topic_url_missing_or_invalid" });
			continue;
		}
		try {
			const thread = await client.get<any>(`/channels/${match[2]}`);
			const starter = await client.get<any>(`/channels/${match[2]}/messages/${match[2]}`);
			topics.push({ ...thread, questionId: question.canonicalId, starter });
		} catch {
			topics.push({ questionId: question.canonicalId, threadId: match[2], readError: "discord_topic_read_failed" });
		}
	}
	let plan = buildArchitectureTagPlan(selected, checked.forum.available_tags ?? [], topics, { guildId: channelConfig.guildId, forumId, botId: checked.botId, expectedQuestionCount: dIds.length });

	const linkRows = await db.prepare(`SELECT l.entity_id AS entityId,l.archive_state AS archiveState,l.guild_id AS guildId,l.channel_id AS channelId,
		l.thread_id AS threadId,l.starter_message_id AS starterMessageId,l.processed_revision AS processedRevision,
		(SELECT MAX(q.aggregate_revision) FROM discord_event_outbox q WHERE q.entity_type='decision' AND q.entity_id=l.entity_id AND q.destination_key='discussions') AS latestRevision,
		(SELECT q.status FROM discord_event_outbox q WHERE q.entity_type='decision' AND q.entity_id=l.entity_id AND q.destination_key='discussions' ORDER BY q.aggregate_revision DESC LIMIT 1) AS latestOutboxState,
		life.archive_timestamp AS archiveTimestamp FROM discord_entity_links l
		LEFT JOIN discord_decision_topic_lifecycle life ON life.decision_id=l.entity_id
		WHERE l.entity_type='decision' AND l.destination_key='discussions' AND l.entity_id IN (${dIds.map(() => "?").join(",")})`).bind(...selected.map((question: any) => question.id)).all<any>();
	const links = new Map(linkRows.results.map((row) => [row.entityId, row]));
	const topicByDId = new Map(topics.map((topic: any) => [topic.questionId, topic]));
	plan = plan.map((item: any) => {
		const question = byDId.get(item.dId) as any, topic = topicByDId.get(item.dId) as any, link = links.get(question.id);
		if (!link || link.guildId !== channelConfig.guildId || link.channelId !== forumId || link.threadId !== item.threadId || link.starterMessageId !== item.threadId) return { ...item, result: "conflict", reason: "official_discord_association_mismatch" };
		if (link.latestOutboxState !== "published" || Number(link.processedRevision) < Number(link.latestRevision)) return { ...item, result: "conflict", reason: "outbox_revision_not_fully_published" };
		if (typeof topic?.thread_metadata?.locked !== "boolean" || typeof topic?.thread_metadata?.archived !== "boolean") return { ...item, result: "conflict", reason: "moderation_state_unavailable" };
		if (topic?.thread_metadata?.locked === true) return { ...item, result: "conflict", reason: "moderator_locked_topic_preserved" };
		if (topic?.thread_metadata?.archived === true) {
			if (question.state === "open" || link.archiveState !== "closed_by_bot" || !sameArchiveInstant(topic.thread_metadata.archive_timestamp, link.archiveTimestamp)) {
				return { ...item, result: "conflict", reason: "moderator_archive_preserved" };
			}
		}
		return item;
	});
	const snapshot = dIds.map((dId) => {
		const question = byDId.get(dId) as any, topic = topicByDId.get(dId) as any, link = links.get(question.id);
		return { dId, decisionId: question.id, sourceRevision: question.revision, state: question.state, primaryTheme: question.primaryTheme, secondaryTheme: question.secondaryTheme,
			topicId: topic?.id ?? null, currentTagIds: Array.isArray(topic?.applied_tags) ? [...topic.applied_tags].sort() : null,
			archived: topic?.thread_metadata?.archived ?? null, locked: topic?.thread_metadata?.locked ?? null,
			link: link ? { guildId: link.guildId, channelId: link.channelId, threadId: link.threadId, starterMessageId: link.starterMessageId, processedRevision: link.processedRevision, latestRevision: link.latestRevision, latestOutboxState: link.latestOutboxState, archiveState: link.archiveState, archiveTimestamp: link.archiveTimestamp } : null };
	});
	const planSha256 = await sha256Json({ dIds, plan, snapshot });
	return { plan, snapshot, planSha256, d1Queries: 2, discordRequests: calls };
}

export async function enqueueArchitectureTagRefreshes(db: Database, snapshots: any[], guard: { sql: string; bindings: unknown[] }) {
	if (!snapshots.length) return { queued: 0, alreadyQueued: 0 };
	const expectedRows = `expected AS (SELECT
		json_extract(value,'$.decisionId') AS decision_id,
		json_extract(value,'$.sourceRevision') AS source_revision,
		json_extract(value,'$.state') AS question_state,
		json_extract(value,'$.primaryTheme') AS primary_theme,
		json_extract(value,'$.secondaryTheme') AS secondary_theme,
		json_extract(value,'$.link.guildId') AS guild_id,
		json_extract(value,'$.link.channelId') AS channel_id,
		json_extract(value,'$.link.threadId') AS thread_id,
		json_extract(value,'$.link.starterMessageId') AS starter_message_id,
		json_extract(value,'$.link.processedRevision') AS processed_revision,
		json_extract(value,'$.link.latestRevision') AS latest_revision,
		json_extract(value,'$.link.latestOutboxState') AS latest_outbox_state,
		json_extract(value,'$.link.archiveState') AS archive_state,
		json_extract(value,'$.link.archiveTimestamp') AS archive_timestamp
		FROM json_each(?))`;
	const validExpected = `SELECT COUNT(*) FROM expected e JOIN architecture_decisions d ON d.id=e.decision_id
		JOIN architecture_question_discord_classification c ON c.decision_id=e.decision_id
		JOIN discord_entity_links l ON l.entity_type='decision' AND l.entity_id=e.decision_id AND l.destination_key='discussions'
		JOIN discord_event_outbox q ON q.entity_type='decision' AND q.entity_id=e.decision_id AND q.destination_key='discussions' AND q.aggregate_revision=e.latest_revision
		WHERE d.visibility='public' AND d.status<>'draft' AND d.revision=e.source_revision AND d.question_state=e.question_state
		AND c.primary_theme=e.primary_theme AND c.secondary_theme IS e.secondary_theme AND e.primary_theme IS NOT NULL
		AND l.guild_id=e.guild_id AND l.channel_id=e.channel_id AND l.thread_id=e.thread_id AND l.starter_message_id=e.starter_message_id
		AND l.processed_revision=e.processed_revision AND q.status='published' AND e.latest_outbox_state='published'
		AND e.latest_revision=(SELECT MAX(latest.aggregate_revision) FROM discord_event_outbox latest WHERE latest.entity_type='decision' AND latest.entity_id=e.decision_id AND latest.destination_key='discussions')`;
	const update = await db.prepare(`WITH ${expectedRows}
		UPDATE discord_event_outbox SET
		aggregate_revision=(SELECT COALESCE(MAX(revision.aggregate_revision),0)+1 FROM discord_event_outbox revision WHERE revision.entity_type='decision' AND revision.entity_id=discord_event_outbox.entity_id AND revision.destination_key='discussions'),
		status='pending',attempts=0,next_attempt_at=unixepoch(),lease_token=NULL,lease_until=NULL,reconcile_required=0,last_error_code=NULL,publication_block_reason=NULL,published_at=NULL,
		notification_required=0,snapshot_completed=0,notification_completed=1,notification_reconcile_required=0,updated_at=unixepoch()
		WHERE entity_type='decision' AND destination_key='discussions' AND status='published'
		AND EXISTS(SELECT 1 FROM expected e WHERE e.decision_id=discord_event_outbox.entity_id AND e.latest_revision=discord_event_outbox.aggregate_revision)
		AND (${validExpected})=${snapshots.length} AND (${guard.sql})`).bind(JSON.stringify(snapshots), ...guard.bindings).run();
	const changed = update.meta.changes ?? 0;
	if (changed === snapshots.length) return { queued: changed, alreadyQueued: 0 };
	if (changed !== 0) throw new Error("Outbox refresh batch changed only part of its selection; inspect before retrying");
	const ids = snapshots.map((snapshot) => snapshot.decisionId), placeholders = ids.map(() => "?").join(",");
	const states = await db.prepare(`SELECT q.entity_id AS entityId,q.status,q.aggregate_revision AS revision,l.processed_revision AS processedRevision
		FROM discord_event_outbox q JOIN discord_entity_links l ON l.entity_type='decision' AND l.entity_id=q.entity_id AND l.destination_key='discussions'
		WHERE q.entity_type='decision' AND q.destination_key='discussions' AND q.entity_id IN (${placeholders})
		AND q.aggregate_revision=(SELECT MAX(latest.aggregate_revision) FROM discord_event_outbox latest WHERE latest.entity_type='decision' AND latest.entity_id=q.entity_id AND latest.destination_key='discussions')`).bind(...ids).all<any>();
	const safePending = states.results.length === ids.length && states.results.every((row) => ["pending", "uncertain"].includes(row.status) && Number(row.revision) > Number(row.processedRevision));
	if (safePending) return { queued: 0, alreadyQueued: ids.length };
	throw new Error("One or more selected decisions have an active, blocked, unpublished, or missing outbox association");
}

export async function reconcileArchitectureTagBatch(db: Database, env: TagReconciliationEnv, body: any, guard: { sql: string; bindings: unknown[] }) {
	if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid reconciliation request");
	if (Object.keys(body).some((key) => !["action", "dIds", "planSha256"].includes(key))) throw new Error("Unsupported reconciliation request field");
	const dIds = normalizeIds(body.dIds);
	if (body.action !== "dry_run" && body.action !== "enqueue") throw new Error("action must be dry_run or enqueue");
	const verified = await readDiscordPlan(db, env, dIds);
	const conflicts = verified.plan.filter((item: any) => item.result === "conflict");
	const counts = { planned: verified.plan.filter((item: any) => item.result === "planned").length, alreadyCurrent: verified.plan.filter((item: any) => item.result === "already_current").length, conflicts: conflicts.length };
	if (body.action === "dry_run") return { mode: "read_only", dIds, planSha256: verified.planSha256, counts, plan: verified.plan, discordRequests: verified.discordRequests };
	if (typeof body.planSha256 !== "string" || !/^[a-f0-9]{64}$/.test(body.planSha256) || body.planSha256 !== verified.planSha256) throw new Error("Discord state changed since dry-run; run dry_run again");
	const eligible = verified.plan.filter((item: any) => item.result === "planned");
	if (!eligible.length) return { mode: "outbox_enqueue", queued: 0, alreadyQueued: 0, conflicts, counts, planSha256: verified.planSha256 };
	const eligibleDIds = new Set(eligible.map((item: any) => item.dId));
	const verifiedSnapshots = verified.snapshot.filter((snapshot: any) => eligibleDIds.has(snapshot.dId));
	const result = await enqueueArchitectureTagRefreshes(db, verifiedSnapshots, guard);
	return { mode: "outbox_enqueue", ...result, conflicts, counts, planSha256: verified.planSha256, dIds: eligible.map((item: any) => item.dId) };
}

// The same bounded, authenticated reconciliation and outbox refresh used for tags.
// A plan never creates an approval or edits an architectural record.
export async function reconcileDecisionApprovals(db:Database,env:TagReconciliationEnv,body:any,guard:{sql:string;bindings:unknown[]}) {
	const { currentDecisionApproval, approvedDecisionCopies, matchesApprovalMessage, approvalMessageUrl }=await import("./discord-decision-approvals.js");
	const { decisionSnapshot }=await import("./discord-events.js");
	if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(k=>!["action","dIds","planSha256"].includes(k)))throw new Error("Invalid reconciliation request");
	const dIds=normalizeIds(body.dIds);
	if(body.action!=="dry_run"&&body.action!=="enqueue")throw new Error("action must be dry_run or enqueue");
	const verified=await readDiscordPlan(db,env,dIds);
	const client=new DiscordClient({token:env.DISCORD_BOT_TOKEN!,maxRetries:0,timeoutMs:5000,fetcher:(input,init)=>{
		const request=input instanceof Request?input:new Request(input,init);
		return env.discord_api?env.discord_api.fetch(request):fetch(request);
	}});
	const checked=await preflight(client,env,env.DISCORD_DECISIONS_FORUM_CHANNEL_ID!,"decisions",false);
	const plan:any[]=[];
	for(const item of verified.snapshot) {
		const base=verified.plan.find((p:any)=>p.dId===item.dId);
		if(!base||!item.link){plan.push({dId:item.dId,result:"conflict",reason:"official_discord_association_mismatch"});continue;}
		if(base.result==="conflict"){plan.push({dId:item.dId,result:"conflict",reason:base.reason});continue;}
		if(item.state!=="closed"){plan.push({dId:item.dId,result:"conflict",reason:"question_not_closed"});continue;}
		if(!checked.canPin){plan.push({dId:item.dId,result:"conflict",reason:"pin_messages_permission_missing"});continue;}
		const source=await db.prepare("SELECT conclusion FROM architecture_decisions WHERE id=? AND visibility='public' AND question_state='closed'").bind(item.decisionId).first<{conclusion:string|null}>();
		const approval=await currentDecisionApproval(db,item.decisionId,source?.conclusion??null);
		const snapshot=await decisionSnapshot(db,item.decisionId,env.architecture_publication_approvals);
		if(!approval||!snapshot||"unpublishable" in snapshot){plan.push({dId:item.dId,result:"conflict",reason:"architecture_approval_unverified"});continue;}
		const copies=await approvedDecisionCopies(db,snapshot);
		if(!copies){plan.push({dId:item.dId,result:"conflict",reason:"architecture_translation_not_reviewed"});continue;}
		const delivery=await db.prepare("SELECT * FROM discord_decision_approval_messages WHERE approval_history_id=?").bind(approval.id).first<any>();
		const identity={approvalId:approval.id,revision:approval.revision,copySha:copies.copySha,translationSha:copies.translationSha,
			messageId:delivery?.message_id??null,deliveryState:delivery?.delivery_state??null,archiveCompleted:delivery?.archive_completed??0,archived:item.archived};
		if(delivery?.delivery_state==="sending"){plan.push({dId:item.dId,result:"conflict",reason:"approval_delivery_uncertain",...identity});continue;}
		if(delivery?.archive_completed===1&&item.archived!==true) {
			// An active topic may have been deliberately reopened. Do not enqueue an
			// archive merely because a historical delivery was marked complete.
			plan.push({dId:item.dId,result:"conflict",reason:"active_after_archive_preserved",...identity});continue;
		}
		let current=false;
		if(delivery?.message_id) {
			try {
				const m=await client.get<any>(`/channels/${item.topicId}/messages/${delivery.message_id}`);
				if(delivery.thread_id!==item.topicId||!matchesApprovalMessage(m,item.decisionId,approval,item.topicId,checked.botId))throw new Error("mismatch");
				const starter=await client.get<any>(`/channels/${item.topicId}/messages/${item.link.starterMessageId}`);
				const url=approvalMessageUrl("1578496950393639105",item.topicId,delivery.message_id);
				current=m.pinned===true&&delivery.archive_completed===1&&delivery.copy_sha256===copies.copySha&&delivery.translation_sha256===copies.translationSha&&
					typeof starter.embeds?.[0]?.description==="string"&&starter.embeds[0].description.includes(url)&&base.result==="already_current";
			} catch {plan.push({dId:item.dId,result:"conflict",reason:"approval_message_unverified",...identity});continue;}
		}
		plan.push({dId:item.dId,result:current?"already_current":"planned",...identity});
	}
	const planSha256=await sha256Json({dIds,plan,snapshot:verified.snapshot});
	const counts={planned:plan.filter(p=>p.result==="planned").length,alreadyCurrent:plan.filter(p=>p.result==="already_current").length,conflicts:plan.filter(p=>p.result==="conflict").length};
	if(body.action==="dry_run")return {mode:"read_only",dIds,plan,counts,planSha256};
	if(body.planSha256!==planSha256)throw new Error("Discord state changed since dry-run; run dry_run again");
	const selected=new Set(plan.filter(p=>p.result==="planned").map(p=>p.dId));
	const result=await enqueueArchitectureTagRefreshes(db,verified.snapshot.filter((s:any)=>selected.has(s.dId)),guard);
	return {mode:"outbox_enqueue",...result,counts,planSha256};
}
