import { archiveDecisionTopic, decisionArchiveRecovery, validDecisionThread, sameDecisionArchiveInstant } from "./discord-decision-archive.js";
import { syncDecisionApproval, assertDecisionCopiesCurrent } from "./discord-decision-approvals.js";
import { DiscordApiError, DiscordClient, DiscordRequestUncertainError, DiscordRequestNotIssuedError } from "../integrations/discord/client.js";
import { correlationIconUrl, readEmbedCorrelation } from "../integrations/discord/correlation.js";
import channelConfig from "../integrations/discord/channels.json";
import publicationApprovals from "../integrations/discord/architecture-publication-approvals.json";
import { architecturePublicationDigest, architecturePublicationIsApproved, sha256Json } from "../integrations/discord/architecture-publication-approval.js";
import { translatePublicContent } from "../public/content-i18n.js";
import { architecturePublicationComponents } from "../integrations/discord/architecture-components.js";
import { desiredArchitectureForumTags, resolveArchitectureTagIds } from "../integrations/discord/architecture-tags.js";
import { taskDashboardStateSql } from "./task-state.js";
import { GITHUB_PUBLIC_REPOSITORIES, validatePublicGitHubEntity } from "./github-events.js";

type Database = D1Database;
export type EventEnv = {
	DISCORD_EVENT_DELIVERY_ENABLED?: string;
	ARCHITECTURE_DELIBERATION_ENABLED?: string;
	DISCORD_BOT_TOKEN?: string;
	DISCORD_APPLICATION_ID?: string;
	DISCORD_TASKS_FORUM_CHANNEL_ID?: string;
	DISCORD_DECISIONS_FORUM_CHANNEL_ID?: string;
	DISCORD_ISSUES_FORUM_CHANNEL_ID?: string;
	DISCORD_RELEASES_CHANNEL_ID?: string;
	DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID?: string;
	DISCORD_TASKS_TAGS?: string;
	DISCORD_ISSUES_TAGS?: string;
	DISCORD_PULL_REQUESTS_TAGS?: string;
	architecture_publication_approvals?: { version: number; decisions: Record<string, { source_sha256: string; reviewed_by:string; reviewed_at:string }> };
	GITHUB_API_TOKEN?: string;
	github_api?: { fetch(request: Request): Promise<Response> };
	discord_api?: { fetch(request: Request): Promise<Response> };
};
type ClaimedEvent = {
	id: string; sourceActivityId: string; entityType: "task" | "decision" | "issue" | "pull_request" | "release"; entityId: string; destinationKey: "tasks" | "discussions" | "issues" | "pull_requests" | "releases"; aggregateRevision: number;
	status: "pending" | "uncertain" | "processing"; attempts: number; reconcileRequired: number; leaseToken: string;
	attemptedTopicName: string | null;
	notificationRequired: number; snapshotCompleted: number; notificationCompleted: number; notificationReconcileRequired: number;
};
export type DiscordCorrelationIdentity = Pick<ClaimedEvent, "entityType" | "entityId" | "sourceActivityId" | "aggregateRevision">;
type ForumChannel = { id?: string; guild_id?: string; type?: number; flags?: number; available_tags?: Array<{ id?: string; name?: string; moderated?: boolean }>; permission_overwrites?: Array<{id?:string;type?:number;allow?:string;deny?:string}> };
type ForumThread = { last_message_id?:string|null; id?: string; guild_id?: string; parent_id?: string; type?: number; name?: string; owner_id?: string; applied_tags?: string[]; thread_metadata?: { archive_timestamp?: string; archived?: boolean; locked?: boolean } };
type ForumMessage = { pinned?:boolean; id?: string; channel_id?: string; author?: { id?: string }; content?: string; components?: Array<{ components?: Array<{ type?: number; style?: number; url?: string; custom_id?: string; label?: string }> }>; embeds?: Array<{ description?:string; footer?: { text?: string; icon_url?: string; proxy_icon_url?: string } }> };
type PublicGitHubSnapshot = { repository:string; repositoryId:string; remoteId:string; issueNumber?:number; tagName?:string; pullRequest?:boolean; draft?:boolean; headSha?:string; reviewState?:string; requestedReviewers?:number; checkState?:string; checksPassed?:number; checksFailed?:number; checksPending?:number; title:string; body:string; state:string; labels:string[]; url:string; createdAt:string; updatedAt:string; publishedAt:string|null; prerelease:boolean; downloads:Array<{name:string;url:string}> };
type TaskSnapshot = { id: string; title: string; description: string; module: string; priority: number; complexity: string | null; state: string; agentName: string | null; dependencies: Array<{ id: string; title: string }> };

const GUILD_ID = channelConfig.guildId;
const MAX_ATTEMPTS = 12;
const LEASE_SECONDS = 45;
const MIN_WRITE_LEASE_SECONDS = 3;
const RETRY_BASE_SECONDS = 30;
const MAX_RETRY_SECONDS = 365 * 86_400;
const MAX_REST_CALLS_PER_DELIVERY = 12;
const DELIVERY_WALL_BUDGET_MS = 10_000;
const MAX_REST_CALL_MS = 1_500;
const MIN_REST_CALL_MS = 250;
const FINALIZE_RESERVE_MS = 1_000;
const MAX_ARCHIVED_PAGES = 3;
const ARCHIVED_PAGE_SIZE = 100;
const MAX_MATCHING_TOPICS = 5;
const MAX_RECONCILED_MESSAGES = 100;
// One scheduled run may deliver several events. Workers Free allows 50 external subrequests per
// invocation, so the run stops before a delivery could exceed that, keeping 2 spare.
const MAX_EVENTS_PER_RUN = 10;
const REST_CALL_BUDGET_PER_RUN = 48;
const RUN_WALL_BUDGET_MS = 60_000;
// D1 allows 50 queries per invocation on Workers Free (a batch counts as one). The scheduled run
// spends 2 before delivering. The costliest delivery path (a notification on an archived legacy
// topic: reopen, rename, starter upgrade, snapshot and notification) uses about 24, plus 1 for its
// failure write, so another delivery only starts while D1_QUERIES_PER_DELIVERY queries remain.
const D1_QUERY_BUDGET_PER_RUN = 50;
const D1_QUERIES_PER_DELIVERY = 30;
const MIN_REST_CALLS_PER_DELIVERY = 18;
const MAX_RECONCILED_PAGES = 5;
function eventSubtext(label:string) { return `-# ${label}`; }
const TASK_SNAPSHOT_LABEL = eventSubtext("🧩 New task");
const TASK_UPDATED_LABEL = eventSubtext("🧩 Development task");
const ISSUE_SNAPSHOT_LABEL = eventSubtext("🐛 GitHub issue");
const PULL_REQUEST_SNAPSHOT_LABEL = eventSubtext("🔀 GitHub pull request");
function gitHubSnapshotLabel(entityType: "issue" | "pull_request") { return entityType === "pull_request" ? PULL_REQUEST_SNAPSHOT_LABEL : ISSUE_SNAPSHOT_LABEL; }
function gitHubButtonLabel(entityType: "issue" | "pull_request") { return entityType === "pull_request" ? "View pull request" : "View issue"; }
const permissions = { VIEW_CHANNEL: 1n << 10n, SEND_MESSAGES: 1n << 11n, EMBED_LINKS: 1n << 14n, READ_MESSAGE_HISTORY: 1n << 16n, MANAGE_THREADS: 1n << 34n, SEND_MESSAGES_IN_THREADS: 1n << 38n };
const requiredPermissions = Object.values(permissions).reduce((all, permission) => all | permission, 0n);
const ADMINISTRATOR = 1n << 3n;
const FORBIDDEN_BOT_PERMISSIONS = ADMINISTRATOR | (1n << 4n) | (1n << 28n); // Manage Channels and Manage Roles.
const REQUIRE_TAG_FLAG = 1 << 4;
const safeCodes = new Set(["configuration", "identity_mismatch", "destination_mismatch", "permissions", "rate_limited", "upstream_rejected", "upstream_uncertain", "invalid_response", "link_too_long", "storage", "architecture_approval_unverified", "architecture_translation_not_reviewed", "approval_delivery_uncertain", "archive_verification_pending", "pin_verification_pending", "archive_intervention"]);
const EVENT_COLORS = { brand: 0xc67446, info: 0x4f8bd6, success: 0x3d9b72, rejection: 0xc94b4b, discussion: 0x8a63c7, neutral: 0x747f8d } as const;

function cleanCode(value: string) { return safeCodes.has(value) ? value : "storage"; }
function now() { return Math.floor(Date.now() / 1000); }
function sameArchiveInstant(left: unknown, right: unknown) {
	if (typeof left !== "string" || typeof right !== "string") return false;
	const leftMs = Date.parse(left), rightMs = Date.parse(right);
	return Number.isFinite(leftMs) && Number.isFinite(rightMs) && leftMs === rightMs;
}
function retryTime(attempts: number, retryAfterMs?: number) {
	const seconds = retryAfterMs === undefined ? Math.min(MAX_RETRY_SECONDS, RETRY_BASE_SECONDS * 2 ** Math.min(attempts - 1, 10)) : Math.ceil(retryAfterMs / 1000);
	return now() + Math.max(1, Math.min(MAX_RETRY_SECONDS, seconds));
}
function validSnowflake(value: unknown): value is string { return typeof value === "string" && /^\d{17,20}$/.test(value); }
function safeTopicText(value: unknown, max: number) {
	const clean = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/@(everyone|here)/gi, "@\u200b$1").replace(/<@([!&]?\d+)>/g, "@\u200b$1").trim();
	return [...clean].slice(0, max).join("") || "Task";
}
const DISCORD_MARKDOWN_SPECIAL = new Set(["\\", "`", "*", "_", "{", "}", "[", "]", "(", ")", "#", "+", "-", ".", "!", "|", ">", "~"]);
function escapeDiscordMarkdownText(value: string) {
	return [...value].map((character) => DISCORD_MARKDOWN_SPECIAL.has(character) ? `\\${character}` : character).join("");
}
function escapeApprovedMarkdownLiteral(value: string) {
	let rendered = "";
	for (let index = 0; index < value.length; index++) {
		const character = value[index];
		const next = value[index + 1];
		if (character === "\\" && next && DISCORD_MARKDOWN_SPECIAL.has(next)) {
			rendered += `\\${next}`;
			index++;
			continue;
		}
		rendered += DISCORD_MARKDOWN_SPECIAL.has(character) ? `\\${character}` : character;
	}
	return rendered;
}
function approvedBoldClosingDelimiter(value: string, from: number) {
	let close = value.indexOf("**", from);
	while (close >= 0) {
		if (value[close - 1] !== "*") {
			// In a form such as **Conventional A***, the first star is part of the
			// technical name and the final two stars close the approved bold span.
			if (value[close + 2] === "*") return { close: close + 1, end: close + 3 };
			return { close, end: close + 2 };
		}
		close = value.indexOf("**", close + 2);
	}
	return null;
}
// Discussion copies are reviewed content; allow only bold, inline code, and list prefixes.
// All other Markdown syntax stays escaped, and mention neutralization runs before parsing.
function preserveApprovedDiscussionMarkdown(value: string) {
	return value.split("\n").map((line) => {
		const listPrefix = line.match(/^(\s*(?:[-*]\s+|•\s+|\d{1,3}\.\s+))/)?.[0] ?? "";
		const text = line.slice(listPrefix.length);
		let rendered = listPrefix;
		for (let index = 0; index < text.length;) {
			if (text.startsWith("**", index) && text[index - 1] !== "*" && text[index + 2] !== "*") {
				const delimiter = approvedBoldClosingDelimiter(text, index + 2);
				const content = delimiter && delimiter.close > index + 2 ? text.slice(index + 2, delimiter.close) : "";
				if (delimiter && content) {
					rendered += `**${escapeApprovedMarkdownLiteral(content)}**`;
					index = delimiter.end;
					continue;
				}
			}
			if (text[index] === "`" && text[index - 1] !== "`" && text[index + 1] !== "`") {
				const end = text.indexOf("`", index + 1);
				const content = end > index + 1 ? text.slice(index + 1, end) : "";
				if (content && text[end - 1] !== "`" && text[end + 1] !== "`") {
					rendered += `\`${content}\``;
					index = end + 1;
					continue;
				}
			}
			const literalEnd = text[index] === "\\" && text[index + 1] && DISCORD_MARKDOWN_SPECIAL.has(text[index + 1]) ? index + 2 : index + 1;
			rendered += escapeApprovedMarkdownLiteral(text.slice(index, literalEnd));
			index = literalEnd;
		}
		return rendered;
	}).join("\n");
}
function safeDiscordText(value: unknown, max: number, preserveNewlines = false, preserveApprovedMarkdown = false) {
	const controls = preserveNewlines ? /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g;
	const clean = String(value ?? "").replace(/\r\n?/g,"\n").replace(controls, " ").replace(/@(everyone|here)/gi, "@\u200b$1").replace(/<@([!&]?\d+)>/g, "@\u200b$1").trim();
	const safe = preserveApprovedMarkdown ? preserveApprovedDiscussionMarkdown(clean) : escapeDiscordMarkdownText(clean);
	return [...safe].slice(0, max).join("") || "—";
}
function markerFor(row: Pick<ClaimedEvent, "entityId" | "entityType">) { return row.entityType === "decision" ? `rk-decision:${row.entityId}` : row.entityType === "issue" ? `rk-issue:${row.entityId}` : row.entityType === "pull_request" ? `rk-pull-request:${row.entityId}` : row.entityType === "release" ? `rk-release:${row.entityId}` : `rk-task:${row.entityId}`; }
function friendlyFooter(row: Pick<ClaimedEvent, "entityType">) { return row.entityType === "decision" ? "RustKore · Architecture" : row.entityType === "issue" ? "RustKore · GitHub Issues" : row.entityType === "pull_request" ? "RustKore · Pull Requests" : row.entityType === "release" ? "RustKore · Releases" : "RustKore · Development Tasks"; }
export function buildEntityNavigationUrl(baseUrl: string, row: Pick<ClaimedEvent, "entityType" | "entityId">) {
	const url = new URL(baseUrl);
	const questionView = row.entityType === "decision" && url.searchParams.size === 1 && url.searchParams.getAll("view").length === 1 && url.searchParams.get("view") === "decisions" && url.hash.startsWith("#question=");
	if (url.protocol !== "https:" || url.username || url.password || url.search && !questionView || !isAllowedEntityUrl(url, row)) throw new Error("identity_mismatch");
	if(url.toString().length<=512)return url.toString();
	if(row.entityType==="release")return `https://github.com/${url.pathname.split("/").slice(1,3).join("/")}/releases`;
	throw new Error("link_too_long");
}
function isAllowedEntityUrl(url: URL, row: Pick<ClaimedEvent, "entityType" | "entityId">) {
	if (row.entityType === "task") return url.hostname === "rustkore.dev" && url.pathname === "/" && url.hash === `#task/${encodeURIComponent(row.entityId)}`;
	if (row.entityType === "decision") return url.hostname === "rustkore.dev" && url.pathname === "/architecture.html" && ["decision", "question"].some((key) => url.hash === `#${key}=${encodeURIComponent(row.entityId)}`);
	const [repositoryId, remoteId, extra] = row.entityId.split(":");
	if (extra !== undefined || !/^\d+$/.test(remoteId ?? "")) return false;
	const repository = repositoryId === "1472554035" ? "RustKore/RustKore" : repositoryId === "1472413946" ? "RustKore/RustKore-Dev" : null;
	if (!repository || url.hostname !== "github.com" || url.hash) return false;
	if (row.entityType === "issue") return url.pathname === `/${repository}/issues/${remoteId}`;
	if (row.entityType === "pull_request") return url.pathname === `/${repository}/pull/${remoteId}`;
	return url.pathname.startsWith(`/${repository}/releases/tag/`) && url.pathname.length > `/${repository}/releases/tag/`.length;
}
function linkButton(label: string, url: string) { if (!label || label.length > 80) throw new Error("invalid_response"); if(url.length>512)throw new Error("link_too_long"); return [{ type: 1, components: [{ type: 2, style: 5, label, url }] }]; }
function entityButton(row: ClaimedEvent, baseUrl: string, label: string) {
	return linkButton(label, buildEntityNavigationUrl(baseUrl,row));
}
function decisionPublicationButtons(row: ClaimedEvent, snapshot: DecisionSnapshot) {
	const links = entityButton(row, decisionPageUrl(row.entityId, snapshot.questionState), "Architecture reference");
	return architecturePublicationComponents(links);
}
function correlationEvent(action?: string) { return action ? action.toLowerCase().replaceAll(".", "_") : "snapshot"; }
function eventCorrelationIcon(row: DiscordCorrelationIdentity, kind: "snapshot" | "event", action?: string) {
	return correlationIconUrl({ kind, entityType: row.entityType, entityId: row.entityId, revision: String(row.aggregateRevision), sourceId: row.sourceActivityId, event: correlationEvent(action) });
}
function taskPageUrl(id: string) { return `https://rustkore.dev/#task/${encodeURIComponent(id)}`; }
function decisionPageUrl(id: string, questionState?: "open" | "closed" | null) { return questionState ? `https://rustkore.dev/architecture.html?view=decisions#question=${encodeURIComponent(id)}` : `https://rustkore.dev/architecture.html#decision=${encodeURIComponent(id)}`; }
function discordThreadIdFromOfficialUrl(value:string|null|undefined) {
	if(!value)return null;
	try{const url=new URL(value),match=url.pathname.match(/^\/channels\/(\d{17,20})\/(\d{17,20})$/);if(url.protocol!=="https:"||url.hostname!=="discord.com"||url.username||url.password||url.search||url.hash||!match||match[1]!==GUILD_ID)return null;return match[2];}catch{return null;}
}
export function resolveDecisionTopicCorrelation(officialUrl:string|null|undefined,linkedThreadId:string|null|undefined) {
	const officialThreadId=discordThreadIdFromOfficialUrl(officialUrl);
	if(officialUrl&&!officialThreadId||officialThreadId&&linkedThreadId&&officialThreadId!==linkedThreadId)return {action:"blocked" as const,threadId:null};
	if(officialThreadId&&!linkedThreadId)return {action:"adopt" as const,threadId:officialThreadId};
	if(linkedThreadId)return {action:"linked" as const,threadId:linkedThreadId};
	return {action:"create" as const,threadId:null};
}
function taskSnapshotLabel(row: Pick<ClaimedEvent,"aggregateRevision">) { return row.aggregateRevision <= 1 ? TASK_SNAPSHOT_LABEL : TASK_UPDATED_LABEL; }
function decisionSnapshotLabel(snapshot: DecisionSnapshot) {
	void snapshot;
	return "";
}
function decisionTopicTitle(snapshot: DecisionSnapshot) {
	return safeTopicText(`${snapshot.publicId ? `${snapshot.publicId} · ` : ""}${snapshot.title}`,100);
}
function messageCorrelationUrls(message: ForumMessage) {
	return (message.components ?? []).flatMap((row) => (row.components ?? []).filter((component) => component.type === 2 && component.style === 5 && typeof component.url === "string").map((component) => component.url!));
}
function validCorrelationParameters(url: URL, row: Pick<ClaimedEvent, "entityType" | "entityId" | "sourceActivityId" | "aggregateRevision">, kind: "snapshot" | "event", action?: string) {
	const p = url.searchParams;
	const compact=p.getAll("rk");
	if(compact.length===1&&p.size===1){
		try{
			const [version,ref,type,rawEntity,revision,rawSource,actionCode,...extra]=compact[0].split(".");
			const types:Record<string,ClaimedEvent["entityType"]>={t:"task",d:"decision",i:"issue",r:"release"};
			const actions:Record<string,string>={s:"task.submitted",a:row.entityType==="decision"?"approved":"submission.accepted",r:row.entityType==="decision"?"rejected":"submission.rejected",i:"task.integrated",u:"superseded",p:"applied_decision",c:"closed",o:"reopened"};
			const entity=decodeURIComponent(rawEntity??""),source=decodeURIComponent(rawSource??"");
			const resolvedAction=actionCode?actions[actionCode]:undefined;
			const allowedActions:Record<string,Set<string>>={task:new Set(["task.submitted","submission.accepted","submission.rejected","task.integrated"]),decision:new Set(["approved","rejected","superseded","applied_decision"]),issue:new Set(["closed","reopened"])};
			return extra.length===0&&version==="1"&&types[type]===row.entityType&&(ref==="s"||ref==="e")&&ref===(kind==="snapshot"?"s":"e")
				&&entity===row.entityId&&revision===String(row.aggregateRevision)&&source===row.sourceActivityId&&isAllowedEntityUrl(url,row)
				&&(kind==="event"?Boolean(resolvedAction&&allowedActions[row.entityType]?.has(resolvedAction)&&(action===undefined||resolvedAction===action)):actionCode===undefined);
		}catch{return false;}
	}
	const actionRequired = kind === "event";
	const keys = ["rk_ref", "rk_type", "rk_entity", "rk_revision", "rk_source", ...(actionRequired ? ["rk_action"] : [])];
	const allowedActions:Record<string,Set<string>>={task:new Set(["task.submitted","submission.accepted","submission.rejected","task.integrated"]),decision:new Set(["approved","rejected","superseded","applied_decision"]),issue:new Set(["closed","reopened"])};
	return url.protocol === "https:" && !url.username && !url.password && p.size === keys.length && keys.every((key) => p.getAll(key).length === 1)
		&& [...p.keys()].every((key) => keys.includes(key))
		&& p.get("rk_ref") === kind && p.get("rk_type") === row.entityType && p.get("rk_entity") === row.entityId
		&& p.get("rk_revision") === String(row.aggregateRevision) && p.get("rk_source") === row.sourceActivityId
		&& (actionRequired ? Boolean(allowedActions[row.entityType]?.has(p.get("rk_action")!)) && (action === undefined || p.get("rk_action") === action) : action === undefined)
		&& isAllowedEntityUrl(url, row);
}
function hasCorrelation(message: ForumMessage, row: Pick<ClaimedEvent, "entityType" | "entityId" | "sourceActivityId" | "aggregateRevision">, kind: "snapshot" | "event", action?: string) {
	const icon = readEmbedCorrelation(message.embeds);
	if (icon.state === "invalid") return false;
	if (icon.state === "valid") {
		const eventMatches = kind === "snapshot" ? icon.value.event === "snapshot" : action ? icon.value.event === correlationEvent(action) : new Set(["task_submitted","submission_accepted","submission_rejected","task_integrated","approved","rejected","superseded","applied_decision","closed","reopened"]).has(icon.value.event);
		return icon.value.kind === kind && icon.value.entityType === row.entityType && icon.value.entityId === row.entityId
			&& icon.value.revision === String(row.aggregateRevision) && icon.value.sourceId === row.sourceActivityId && eventMatches;
	}
	const urls = messageCorrelationUrls(message);
	return urls.length === 1 && urls.some((raw) => {
		try {
			return validCorrelationParameters(new URL(raw), row, kind, action);
		} catch { return false; }
	});
}
function hasEntityCorrelation(message:ForumMessage,row:Pick<ClaimedEvent,"entityType"|"entityId">) {
	const icon = readEmbedCorrelation(message.embeds);
	if (icon.state === "invalid") return false;
	if (icon.state === "valid") return icon.value.kind === "snapshot" && icon.value.event === "snapshot" && /^\d+$/.test(icon.value.revision) && icon.value.entityType === row.entityType && icon.value.entityId === row.entityId;
	const urls=messageCorrelationUrls(message);
	return urls.length===1&&urls.some((raw)=>{try{const url=new URL(raw),p=url.searchParams;if(url.protocol!=="https:"||url.username||url.password||!isAllowedEntityUrl(url,row))return false;if(p.size===1&&p.getAll("rk").length===1){const[version,ref,type,rawEntity,revision,rawSource,actionCode,...extra]=p.get("rk")!.split(".");const types:Record<string,string>={t:"task",d:"decision",i:"issue",r:"release"};return extra.length===0&&!actionCode&&version==="1"&&ref==="s"&&types[type]===row.entityType&&decodeURIComponent(rawEntity??"")===row.entityId&&/^\d+$/.test(revision??"")&&Boolean(decodeURIComponent(rawSource??""));}return p.size===5&&["rk_ref","rk_type","rk_entity","rk_revision","rk_source"].every((key)=>p.getAll(key).length===1)&&[...p.keys()].every((key)=>["rk_ref","rk_type","rk_entity","rk_revision","rk_source"].includes(key))&&p.get("rk_ref")==="snapshot"&&p.get("rk_type")==row.entityType&&p.get("rk_entity")==row.entityId&&/^\d+$/.test(p.get("rk_revision")??"")&&Boolean(p.get("rk_source"));}catch{return false;}});
}
function legacyFooterHasEntityMarker(footer:string|undefined,row:Pick<ClaimedEvent,"entityId"|"entityType">) { const marker=markerFor(row);return footer===marker||footer?.startsWith(`${marker} · `)===true; }
function hasLegacyEntityFooterMarker(message:ForumMessage) { return message.embeds?.some((embed)=>/^(?:rk-(?:decision|task|issue|pull-request|release):[^ ·]+)(?: · |$)/.test(embed.footer?.text??""))===true; }
function legacyMarkerFor(entityId: string, sourceActivityId: string) { return `rk:t:${entityId}:${sourceActivityId}`; }
function legacyStarterContent(entityId: string, sourceActivityId: string) {
	return `A new RustKore task is available to discuss: https://rustkore.dev/#task/${encodeURIComponent(entityId)}\n${legacyMarkerFor(entityId,sourceActivityId)}`;
}
function isLegacyTopic(thread: ForumThread, message: ForumMessage, entityId: string, sourceActivityId: string) {
	return Boolean(thread.name?.includes(legacyMarkerFor(entityId,sourceActivityId)) || message.content === legacyStarterContent(entityId,sourceActivityId));
}
function topicHasTaskMarker(thread: ForumThread, row: Pick<ClaimedEvent,"entityId" | "entityType">, sourceActivityId: string, expectedNames: ReadonlySet<string>) {
	return Boolean((thread.name && expectedNames.has(thread.name)) || thread.name?.endsWith(`[${markerFor(row)}]`) || thread.name?.includes(legacyMarkerFor(row.entityId,sourceActivityId)));
}
function starterHasTaskMarker(message: ForumMessage, row: Pick<ClaimedEvent,"entityId" | "entityType" | "aggregateRevision">, sourceActivityId: string) {
	const icon = readEmbedCorrelation(message.embeds);
	if (icon.state !== "absent") return icon.state === "valid" && icon.value.kind === "snapshot" && icon.value.event === "snapshot" && /^\d+$/.test(icon.value.revision) && icon.value.entityId === row.entityId && icon.value.entityType === row.entityType;
	if (hasEntityCorrelation(message,row) || message.embeds?.some((embed) => {
		const footer=embed.footer?.text, marker=markerFor(row);
		return footer === marker || footer?.startsWith(`${marker} · `) === true;
	})) return true;
	return message.content === legacyStarterContent(row.entityId,sourceActivityId);
}
function snapshotMarkerFor(row: Pick<ClaimedEvent, "entityId" | "entityType" | "aggregateRevision">) { return row.entityType === "task" ? `rk-snapshot:${row.entityId}:${row.aggregateRevision}` : `rk-snapshot:${row.entityType}:${row.entityId}:${row.aggregateRevision}`; }
function starterHasExactSnapshot(message:ForumMessage,row:ClaimedEvent) {
	const icon=readEmbedCorrelation(message.embeds);
	return icon.state!=="absent"?icon.state==="valid"&&hasCorrelation(message,row,"snapshot"):hasCorrelation(message,row,"snapshot")||message.embeds?.some((embed)=>embed.footer?.text?.split(" · ").includes(snapshotMarkerFor(row)))===true;
}
function notificationMarkerFor(row: Pick<ClaimedEvent, "entityId" | "sourceActivityId" | "entityType">) { return row.entityType === "task" ? `rk-event:${row.entityId}:${row.sourceActivityId}` : `rk-event:${row.entityType}:${row.entityId}:${row.sourceActivityId}`; }
function topicNameFor(row: Pick<ClaimedEvent, "entityId" | "entityType">, title = "Task") {
	return safeTopicText(title, 100);
}

const NOTIFICATION_ACTIONS = new Set(["task.submitted", "submission.accepted", "submission.rejected", "task.integrated"]);
const PREFLIGHT_CACHE_MS = 120_000;
let cachedPreflight: { key: string; api?: EventEnv["discord_api"]; expiresAt: number; result: Promise<{ botId: string; forum: ForumChannel; statusTags: Record<string, string>; themeTags:Record<string,string>; canPin:boolean }> } | null = null;

export function taskEventOutboxStatement(db: Database, taskId: string, sourceActivityId: string) {
	return db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,
		notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
		SELECT a.id,a.id,'task',a.task_id,a.task_id,'tasks',COALESCE((SELECT MAX(q.aggregate_revision)+1 FROM discord_event_outbox q WHERE q.entity_type='task' AND q.entity_id=a.task_id AND q.destination_key='tasks'),1),
			CASE WHEN a.action IN ('task.submitted','submission.accepted','submission.rejected','task.integrated') THEN 1 ELSE 0 END,0,
			CASE WHEN a.action IN ('task.submitted','submission.accepted','submission.rejected','task.integrated') THEN 0 ELSE 1 END,
			'pending',unixepoch(),unixepoch(),unixepoch()
		FROM activity a WHERE a.id=? AND a.task_id=? AND a.action IN ('task.created','task.updated','task.dependency_available','task.claimed','task.released','reservation.released','reservation.admin_released','reservation.expired','task.submitted','submission.accepted','submission.rejected','task.integrated')
		ON CONFLICT(source_activity_id) DO NOTHING`).bind(sourceActivityId, taskId);
}

export function taskEventByActivityStatement(db: Database, sourceActivityId: string) {
	return db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
		SELECT a.id,a.id,'task',a.task_id,a.task_id,'tasks',COALESCE((SELECT MAX(q.aggregate_revision)+1 FROM discord_event_outbox q WHERE q.entity_type='task' AND q.entity_id=a.task_id AND q.destination_key='tasks'),1),
			CASE WHEN a.action IN ('task.submitted','submission.accepted','submission.rejected','task.integrated') THEN 1 ELSE 0 END,0,
			CASE WHEN a.action IN ('task.submitted','submission.accepted','submission.rejected','task.integrated') THEN 0 ELSE 1 END,'pending',unixepoch(),unixepoch(),unixepoch()
		FROM activity a WHERE a.id=? AND a.action IN ('task.created','task.updated','task.dependency_available','task.claimed','task.released','reservation.released','reservation.admin_released','reservation.expired','task.submitted','submission.accepted','submission.rejected','task.integrated')
		ON CONFLICT(source_activity_id) DO NOTHING`).bind(sourceActivityId);
}

export function taskEventFromSubmissionStatement(db: Database, taskId: string, submissionId: string, action: "task.submitted" | "task.integrated") {
	return db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
		SELECT a.id,a.id,'task',a.task_id,a.task_id,'tasks',COALESCE((SELECT MAX(q.aggregate_revision)+1 FROM discord_event_outbox q WHERE q.entity_type='task' AND q.entity_id=a.task_id AND q.destination_key='tasks'),1),1,0,0,'pending',unixepoch(),unixepoch(),unixepoch()
		FROM activity a WHERE a.task_id=? AND a.action=? AND json_extract(a.details_json,'$.submissionId')=?
		ORDER BY a.created_at DESC,a.id DESC LIMIT 1 ON CONFLICT(source_activity_id) DO NOTHING`).bind(taskId,action,submissionId);
}

export function taskEventsForDependencyIntegrationStatement(db: Database, integrationId: string) {
	return db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
		SELECT a.id,a.id,'task',a.task_id,a.task_id,'tasks',COALESCE((SELECT MAX(q.aggregate_revision)+1 FROM discord_event_outbox q WHERE q.entity_type='task' AND q.entity_id=a.task_id AND q.destination_key='tasks'),1),0,0,1,'pending',unixepoch(),unixepoch(),unixepoch()
		FROM activity a WHERE a.action='task.dependency_available' AND json_extract(a.details_json,'$.reason')='dependency_available' AND json_extract(a.details_json,'$.integrationId')=?
		ON CONFLICT(source_activity_id) DO NOTHING`).bind(integrationId);
}

export function taskEventsForReleasedLeaseStatement(db: Database, leaseMarker: string) {
	return db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
		SELECT a.id,a.id,'task',a.task_id,a.task_id,'tasks',COALESCE((SELECT MAX(q.aggregate_revision)+1 FROM discord_event_outbox q WHERE q.entity_type='task' AND q.entity_id=a.task_id AND q.destination_key='tasks'),1),0,0,1,'pending',unixepoch(),unixepoch(),unixepoch()
		FROM activity a JOIN tasks t ON t.id=a.task_id AND t.lease_id=?
		WHERE a.id='reservation-release:'||?||':'||a.task_id AND a.action IN ('reservation.released','reservation.admin_released')
		ON CONFLICT(source_activity_id) DO NOTHING`).bind(leaseMarker, leaseMarker);
}

export function taskCreatedOutboxStatement(db: Database, taskId: string) {
	return db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
		SELECT a.id,a.id,'task',a.task_id,a.task_id,'tasks',1,0,0,1,'pending',unixepoch(),unixepoch(),unixepoch() FROM activity a WHERE a.task_id=? AND a.action='task.created'
		ORDER BY a.created_at DESC,a.id DESC LIMIT 1 ON CONFLICT(source_activity_id) DO NOTHING`).bind(taskId);
}

/** Enqueue a bounded, opt-in snapshot scan for current public tasks into the existing outbox. */
export async function enqueueInitialTaskBackfill(db: Database, enabled: boolean, batchSize = 20) {
	if (!enabled) return { queued: 0, complete: false, d1Queries: 0 };
	const limit = Math.max(1, Math.min(50, Math.floor(batchSize)));
	await db.prepare("INSERT INTO discord_initial_backfill(key,cursor_task_id,completed,updated_at) VALUES('tasks',NULL,0,unixepoch()) ON CONFLICT(key) DO NOTHING").run();
	const cursor = await db.prepare("SELECT cursor_task_id AS cursorTaskId,completed FROM discord_initial_backfill WHERE key='tasks'").first<any>();
	if (!cursor || cursor.completed === 1) return { queued: 0, complete: true, d1Queries: 2 };
	const tasks = await db.prepare(`SELECT t.id,
		(SELECT a.id FROM activity a WHERE a.task_id=t.id AND a.action IN ('task.created','task.updated','task.dependency_available','task.claimed','task.released','reservation.released','reservation.admin_released','reservation.expired','task.submitted','submission.accepted','submission.rejected','task.integrated') ORDER BY a.created_at DESC,a.id DESC LIMIT 1) AS sourceActivityId
		FROM tasks t WHERE ${taskDashboardStateSql("t")}<>'integrated' AND (? IS NULL OR t.id>?)
		AND NOT EXISTS(SELECT 1 FROM discord_event_outbox q WHERE q.entity_type='task' AND q.entity_id=t.id AND q.destination_key='tasks')
		AND NOT EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type='task' AND l.entity_id=t.id AND l.destination_key='tasks')
		ORDER BY t.id LIMIT ${limit}`).bind(cursor.cursorTaskId,cursor.cursorTaskId).all<{id:string;sourceActivityId:string|null}>();
	const last = tasks.results.at(-1)?.id ?? cursor.cursorTaskId;
	const complete = tasks.results.length < limit;
	const statements = tasks.results.flatMap((task) => task.sourceActivityId ? [taskEventOutboxStatement(db,task.id,task.sourceActivityId)] : []);
	statements.push(db.prepare("UPDATE discord_initial_backfill SET cursor_task_id=?,completed=?,updated_at=unixepoch() WHERE key='tasks'").bind(last,complete?1:0));
	await db.batch(statements);
	return { queued: tasks.results.filter((task) => task.sourceActivityId).length, complete, d1Queries: 4 };
}

/** Queue public architecture questions whose latest public record has not reached the shared outbox.
 * The query is bounded and idempotent: the source-history uniqueness constraint makes each cron
 * pass resume at the next missing record without a second checkpoint or a parallel queue.
 */
export async function enqueuePublicArchitectureQuestionEvents(db: Database, enabled: boolean, batchSize = 10) {
	if (!enabled) return { queued: 0, d1Queries: 0 };
	const limit = Math.max(1, Math.min(20, Math.floor(batchSize)));
	const rows = await db.prepare(`SELECT d.id AS decisionId,h.id AS historyId
		FROM architecture_decisions d JOIN architecture_history h ON h.entity_type='decision' AND h.entity_id=d.id AND h.revision=d.revision
		WHERE d.visibility='public' AND d.status<>'draft' AND d.question_state IS NOT NULL AND h.visibility='public'
		AND h.operation IN ('question_recorded','question_updated','identity_imported','seeded')
		AND NOT EXISTS(SELECT 1 FROM discord_event_outbox q WHERE q.source_history_id=h.id)
		ORDER BY d.id LIMIT ${limit}`).all<{decisionId:string;historyId:string}>();
	if (!rows.results.length) return { queued: 0, d1Queries: 1 };
	const statements = rows.results.map(({decisionId,historyId}) => db.prepare(`INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
		SELECT h.id,h.id,'decision',d.id,d.id,'discussions',COALESCE((SELECT MAX(q.aggregate_revision)+1 FROM discord_event_outbox q WHERE q.entity_type='decision' AND q.entity_id=d.id AND q.destination_key='discussions'),1),0,0,1,'pending',unixepoch(),unixepoch(),unixepoch()
		FROM architecture_history h JOIN architecture_decisions d ON d.id=? WHERE h.id=? AND h.entity_type='decision' AND h.visibility='public' AND h.operation IN ('question_recorded','question_updated','identity_imported','seeded')
		AND d.visibility='public' AND d.status<>'draft' AND d.question_state IS NOT NULL
		ON CONFLICT(source_history_id) DO NOTHING`).bind(decisionId,historyId));
	const result=await db.batch(statements);
	return { queued: result.reduce((total,item)=>total+(item.meta.changes??0),0), d1Queries: 2 };
}

// Expired reservations are recorded in the platform history on every run, whether or not Discord
// delivery is enabled; only the Discord outbox rows are gated on the delivery flag.
const EXPIRED_RESERVATIONS_PER_RUN = 100;

export async function enqueueExpiredTaskEvents(db: Database, discordEnabled: boolean) {
	const recordActivity = db.prepare(`INSERT OR IGNORE INTO activity(id,task_id,actor_id,action,details_json,created_at)
			SELECT 'lease-expired:'||t.lease_id,t.id,c.id,'reservation.expired',json_object('leaseId',t.lease_id),unixepoch()
			FROM tasks t JOIN agents a ON a.id=t.assignee_agent_id JOIN collaborators c ON c.id=a.collaborator_id
			WHERE t.status='claimed' AND t.lease_until<=unixepoch()
			AND NOT EXISTS(SELECT 1 FROM activity x WHERE x.id='lease-expired:'||t.lease_id)
			ORDER BY t.lease_until,t.id LIMIT ${EXPIRED_RESERVATIONS_PER_RUN}`);
	const queueDelivery = db.prepare(`INSERT INTO discord_event_outbox(id,source_activity_id,entity_type,entity_id,task_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at)
			SELECT a.id,a.id,'task',a.task_id,a.task_id,'tasks',COALESCE((SELECT MAX(q.aggregate_revision)+1 FROM discord_event_outbox q WHERE q.entity_type='task' AND q.entity_id=a.task_id AND q.destination_key='tasks'),1),0,0,1,'pending',unixepoch(),unixepoch(),unixepoch()
			FROM activity a JOIN tasks t ON t.id=a.task_id AND t.status='claimed' AND t.lease_until<=unixepoch() AND a.id='lease-expired:'||t.lease_id
			WHERE a.action='reservation.expired'
			AND NOT EXISTS(SELECT 1 FROM discord_event_outbox q WHERE q.source_activity_id=a.id)
			ON CONFLICT(source_activity_id) DO NOTHING`);
	const result = await db.batch(discordEnabled ? [recordActivity, queueDelivery] : [recordActivity]);
	return result[0]?.meta.changes ?? 0;
}

export async function inspectDiscordOutbox(db: Database, enabled = false, destinations: { tasks?: string; discussions?: string; issues?: string; pull_requests?: string; releases?: string } = {}) {
	const [counts, eligible, due] = await Promise.all([
		db.prepare("SELECT status,COUNT(*) AS count FROM discord_event_outbox GROUP BY status ORDER BY status").all<{ status: string; count: number }>(),
		db.prepare(`SELECT id,entity_type AS entityType,entity_id AS entityId,destination_key AS destinationKey,aggregate_revision AS revision,status,next_attempt_at AS nextAttemptAt,attempts,last_error_code AS lastErrorCode
			FROM discord_event_outbox WHERE status IN ('pending','uncertain','processing','blocked') ORDER BY created_at,id LIMIT 10`).all<any>(),
		db.prepare(`SELECT q.id,q.entity_type AS entityType,q.entity_id AS entityId,q.destination_key AS destinationKey,q.aggregate_revision AS revision,q.status,q.next_attempt_at AS nextAttemptAt,q.attempts
			FROM discord_event_outbox q WHERE q.status IN ('pending','uncertain') AND q.attempts<? AND q.next_attempt_at<=unixepoch()
			AND NOT EXISTS(SELECT 1 FROM discord_event_outbox active WHERE active.entity_type=q.entity_type AND active.entity_id=q.entity_id AND active.destination_key=q.destination_key AND active.status='processing' AND active.id<>q.id AND active.lease_until>unixepoch())
			AND NOT EXISTS(SELECT 1 FROM discord_event_outbox earlier WHERE earlier.entity_type=q.entity_type AND earlier.entity_id=q.entity_id AND earlier.destination_key=q.destination_key AND earlier.aggregate_revision<q.aggregate_revision AND earlier.status NOT IN ('published','disabled')
				AND NOT (earlier.notification_required=0 AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type=q.entity_type AND l.entity_id=q.entity_id AND l.destination_key=q.destination_key)))
			AND NOT (q.notification_required=0 AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type=q.entity_type AND l.entity_id=q.entity_id AND l.destination_key=q.destination_key)
				AND EXISTS(SELECT 1 FROM discord_event_outbox later WHERE later.entity_type=q.entity_type AND later.entity_id=q.entity_id AND later.destination_key=q.destination_key AND later.aggregate_revision>q.aggregate_revision AND later.status NOT IN ('published','disabled')
				AND NOT EXISTS(SELECT 1 FROM discord_event_outbox barrier WHERE barrier.entity_type=q.entity_type AND barrier.entity_id=q.entity_id AND barrier.destination_key=q.destination_key AND barrier.notification_required=1 AND barrier.aggregate_revision>q.aggregate_revision AND barrier.aggregate_revision<later.aggregate_revision AND barrier.status NOT IN ('published','disabled'))))
			ORDER BY q.notification_required DESC,q.aggregate_revision DESC,q.created_at,q.id LIMIT 10`).bind(MAX_ATTEMPTS).all<any>(),
	]);
	const destinationConfigured = {
		tasks: validSnowflake(destinations.tasks),
		discussions: validSnowflake(destinations.discussions),
		issues: validSnowflake(destinations.issues),
		pull_requests: validSnowflake(destinations.pull_requests),
		releases: validSnowflake(destinations.releases),
	};
	return { dryRun: true as const, deliveryEnabled: enabled, forumConfigured: destinationConfigured.tasks, discussionsForumConfigured: destinationConfigured.discussions, destinationConfigured, outboundRequests: 0 as const, counts: counts.results, inspectable: eligible.results, wouldProcess: enabled ? due.results.filter((event:any)=>destinationConfigured[event.destinationKey as keyof typeof destinationConfigured]) : [] };
}

type ClientContext = { client: DiscordClient; writeMayHaveBeenSent: () => boolean; requestCount: () => number };
function destinationIdFor(env: EventEnv, row: Pick<ClaimedEvent,"destinationKey">) {
	if (row.destinationKey === "discussions") return env.DISCORD_DECISIONS_FORUM_CHANNEL_ID;
	if (row.destinationKey === "issues") return env.DISCORD_ISSUES_FORUM_CHANNEL_ID;
	if (row.destinationKey === "pull_requests") return env.DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID;
	if (row.destinationKey === "releases") return env.DISCORD_RELEASES_CHANNEL_ID;
	return env.DISCORD_TASKS_FORUM_CHANNEL_ID;
}
function clientFor(env: EventEnv, deadline: number, forumId: string, beforeRequest?: () => Promise<boolean>, onRestCall?: () => void, validateBeforeWritesOnly = false): ClientContext {
	if (!env.DISCORD_BOT_TOKEN || !/^\d{17,20}$/.test(env.DISCORD_APPLICATION_ID ?? "") || !validSnowflake(forumId)) throw new Error("configuration");
	let calls = 0, writeMayHaveBeenSent = false;
	const fetcher: typeof fetch = async (input, init) => {
		if (calls >= MAX_REST_CALLS_PER_DELIVERY) throw new DiscordRequestNotIssuedError("budget_exhausted");
		const remaining = deadline - performance.now();
		const timeoutMs = Math.floor(Math.min(MAX_REST_CALL_MS, remaining - FINALIZE_RESERVE_MS));
		if (!Number.isFinite(timeoutMs) || timeoutMs < MIN_REST_CALL_MS) throw new DiscordRequestNotIssuedError("budget_exhausted");
		const method = init?.method ?? (input instanceof Request ? input.method : "GET");
		if (beforeRequest && (!validateBeforeWritesOnly || method.toUpperCase() !== "GET") && !await beforeRequest()) throw new Error("decision_private");
		const signal = AbortSignal.timeout(timeoutMs);
		const boundedInit = { ...init, signal };
		const request = input instanceof Request ? new Request(input, { signal }) : new Request(input, boundedInit);
		onRestCall?.();
		calls++;
		if (method.toUpperCase() === "POST") writeMayHaveBeenSent = true;
		return env.discord_api ? env.discord_api.fetch(request) : fetch(request);
	};
	return { client: new DiscordClient({ token: env.DISCORD_BOT_TOKEN, fetcher, timeoutMs: MAX_REST_CALL_MS, maxRetries: 0 }), writeMayHaveBeenSent: () => writeMayHaveBeenSent, requestCount: () => calls };
}

type TagMapKey = "tasks" | "issues" | "pull_requests" | "decisions" | null;
function configuredTagMap(env:EventEnv,key:TagMapKey){return key==="tasks"?env.DISCORD_TASKS_TAGS:key==="issues"?env.DISCORD_ISSUES_TAGS:key==="pull_requests"?env.DISCORD_PULL_REQUESTS_TAGS:undefined;}
export async function preflight(client: DiscordClient, env: EventEnv, forumId: string, tagMapKey:TagMapKey = "tasks", verifyCommunityAcl = true): Promise<{ botId: string; forum: ForumChannel; statusTags: Record<string, string>; themeTags:Record<string,string>; canPin:boolean }> {
	const tagMap = configuredTagMap(env,tagMapKey);
	const key = JSON.stringify([env.DISCORD_APPLICATION_ID, forumId, tagMapKey, tagMap ?? "", verifyCommunityAcl]);
	if (cachedPreflight?.key === key && cachedPreflight.api === env.discord_api && cachedPreflight.expiresAt > Date.now()) return cachedPreflight.result;
	const result = (async () => {
		const bot = await client.get<{ id?: string; bot?: boolean }>("/users/@me");
		if (!validSnowflake(bot.id) || bot.id !== env.DISCORD_APPLICATION_ID || bot.bot !== true) throw new Error("identity_mismatch");
		const guild = await client.get<{ id?: string }>(`/guilds/${GUILD_ID}`);
		if (guild.id !== GUILD_ID) throw new Error("destination_mismatch");
		const forum = await client.get<ForumChannel>(`/channels/${forumId}`);
		if (forum.id !== forumId || forum.guild_id !== GUILD_ID || forum.type !== 15 || !Number.isInteger(forum.flags) || !Array.isArray(forum.available_tags) || !Array.isArray(forum.permission_overwrites)) throw new Error("destination_mismatch");
		let statusTags: Record<string, string> = {}, themeTags:Record<string,string> = {};
		if(tagMapKey==="decisions"){
			const resolved=resolveArchitectureTagIds(forum.available_tags);statusTags=resolved.statusTags;themeTags=resolved.themeTags;
		}
		if (tagMapKey && tagMap !== undefined) {
			let labels: Record<string,string>;
			try { labels = JSON.parse(tagMap); } catch { throw new Error("configuration"); }
			const requiredStates=tagMapKey==="tasks"?["available","blocked","reserved","in_review","approved","integrated"]:tagMapKey==="issues"?["open","resolved","closed"]:["draft","open","changes_requested","approved","merged","closed"];
			const supportedStates = new Set(requiredStates);
			if (!labels || typeof labels !== "object" || Array.isArray(labels) || Object.keys(labels).some((state) => !supportedStates.has(state)) || Object.values(labels).some((label) => typeof label !== "string")) throw new Error("configuration");
			if(requiredStates.some((state)=>typeof labels[state]!=="string"||!labels[state].trim()))throw new Error("configuration");
			for (const [state, label] of Object.entries(labels)) {
				const matches = forum.available_tags.filter((tag) => tag.name === label);
				if (matches.length !== 1 || !validSnowflake(matches[0].id) || matches[0].moderated === true) throw new Error("configuration");
				statusTags[state] = matches[0].id!;
			}
			if (tagMapKey==="tasks"&&(labels.approved===labels.integrated||!labels.approved||!labels.integrated)) throw new Error("configuration");
		}
		if ((forum.flags! & REQUIRE_TAG_FLAG) !== 0 && !Object.keys(statusTags).length) throw new Error("configuration");
		const access = await client.get<{ permissions?: string }>(`/channels/${forumId}/permissions/member/${bot.id}`);
		if (typeof access.permissions !== "string" || !/^\d+$/.test(access.permissions)) throw new Error("permissions");
		const effectivePermissions = BigInt(access.permissions);
		if ((effectivePermissions & requiredPermissions) !== requiredPermissions || (effectivePermissions & FORBIDDEN_BOT_PERMISSIONS) !== 0n) throw new Error("permissions");
		if (verifyCommunityAcl) {
			let guildRoles: Array<{id?:string;permissions?:string;managed?:boolean}> | null = null;
			for (const overwrite of forum.permission_overwrites) {
				if (!validSnowflake(overwrite.id) || (overwrite.type !== 0 && overwrite.type !== 1) || typeof overwrite.allow !== "string" || !/^\d+$/.test(overwrite.allow) || typeof overwrite.deny !== "string" || !/^\d+$/.test(overwrite.deny)) throw new Error("permissions");
				if (overwrite.type === 1 && overwrite.id === bot.id) continue;
				if ((BigInt(overwrite.allow) & permissions.SEND_MESSAGES) === 0n) continue;
				if (overwrite.type === 1) throw new Error("permissions");
				guildRoles ??= await client.get<Array<{id?:string;permissions?:string;managed?:boolean}>>(`/guilds/${GUILD_ID}/roles`);
				const role = Array.isArray(guildRoles) ? guildRoles.find((item)=>item.id===overwrite.id) : undefined;
				if (!role || typeof role.permissions !== "string" || !/^\d+$/.test(role.permissions) || ((BigInt(role.permissions)&ADMINISTRATOR)===0n && role.managed!==true)) throw new Error("permissions");
			}
			const everyoneAccess = await client.get<{ permissions?: string }>(`/channels/${forumId}/permissions/role/${GUILD_ID}`);
			if (typeof everyoneAccess.permissions !== "string" || !/^\d+$/.test(everyoneAccess.permissions)) throw new Error("permissions");
			const everyonePermissions = BigInt(everyoneAccess.permissions);
			const everyoneCanView = (everyonePermissions & permissions.VIEW_CHANNEL) !== 0n;
			// Private destinations are useful for isolated operational tests and do not
			// expose community posts. Public forums must explicitly allow replies.
			if ((everyonePermissions & permissions.SEND_MESSAGES) !== 0n || everyoneCanView && (everyonePermissions & permissions.SEND_MESSAGES_IN_THREADS) === 0n) throw new Error("permissions");
		}
		return { botId: bot.id, forum, statusTags, themeTags, canPin:(effectivePermissions & (1n<<51n))!==0n };
	})();
	cachedPreflight = { key, api: env.discord_api, expiresAt: Date.now() + PREFLIGHT_CACHE_MS, result };
	try { return await result; }
	catch (error) { if (cachedPreflight?.result === result) cachedPreflight = null; throw error; }
}

export const desiredDecisionForumTags = desiredArchitectureForumTags;
export function planDecisionForumTags(snapshot:Pick<DecisionSnapshot,"questionState"|"primaryTheme"|"secondaryTheme">,current:string[],statusTags:Record<string,string>,themeTags:Record<string,string>) {
	if(snapshot.questionState===null)return {managed:false as const,tagIds:[...current]};
	return {managed:true as const,tagIds:desiredDecisionForumTags(snapshot,current,statusTags,themeTags)};
}

async function preflightReleaseChannel(client: DiscordClient, env: EventEnv, channelId: string) {
	const bot = await client.get<{ id?: string; bot?: boolean }>("/users/@me");
	if (!validSnowflake(bot.id) || bot.id !== env.DISCORD_APPLICATION_ID || bot.bot !== true) throw new Error("identity_mismatch");
	const guild = await client.get<{ id?: string }>(`/guilds/${GUILD_ID}`);
	if (guild.id !== GUILD_ID) throw new Error("destination_mismatch");
	const channel = await client.get<{ id?: string; guild_id?: string; type?: number }>(`/channels/${channelId}`);
	if (channel.id !== channelId || channel.guild_id !== GUILD_ID || channel.type !== 5) throw new Error("destination_mismatch");
	const access = await client.get<{ permissions?: string }>(`/channels/${channelId}/permissions/member/${bot.id}`);
	const required = permissions.VIEW_CHANNEL | permissions.SEND_MESSAGES | permissions.EMBED_LINKS | permissions.READ_MESSAGE_HISTORY;
	if (typeof access.permissions !== "string" || !/^\d+$/.test(access.permissions) || (BigInt(access.permissions) & required) !== required) throw new Error("permissions");
	return { botId: bot.id, channel };
}

export const PUBLIC_DECISION_HISTORY_OPERATIONS = ['proposed','published','edited','alternative_added','approved','rejected','deferred','superseded','applied_decision','question_recorded','question_updated','identity_imported','seeded','publication_copy_approved'] as const;

async function taskEventIsStillPublic(db: Database, row: ClaimedEvent) {
	if (row.entityType === "decision") return Boolean(await db.prepare(`SELECT d.id FROM architecture_decisions d JOIN architecture_history h ON (h.entity_type='decision' AND h.entity_id=d.id OR h.entity_type='model' AND json_extract(h.snapshot_json,'$.decisionId')=d.id)
		WHERE d.id=? AND d.visibility='public' AND d.status<>'draft' AND h.id=? AND h.visibility='public' AND h.operation IN (${PUBLIC_DECISION_HISTORY_OPERATIONS.map(() => '?').join(',')}) LIMIT 1`).bind(row.entityId,row.sourceActivityId,...PUBLIC_DECISION_HISTORY_OPERATIONS).first<{id:string}>());
	// Tasks have no visibility column: the public task list and detail endpoints expose every task.
	return Boolean(await db.prepare(`SELECT t.id FROM tasks t JOIN activity a ON a.task_id=t.id
		WHERE t.id=? AND a.id=? AND a.action IN ('task.created','task.updated','task.dependency_available','task.claimed','task.released','reservation.released','reservation.admin_released','reservation.expired','task.submitted','submission.accepted','submission.rejected','task.integrated') LIMIT 1`).bind(row.entityId, row.sourceActivityId).first<{ id: string }>());
}

async function taskSnapshot(db: Database, taskId: string): Promise<TaskSnapshot | null> {
	const task = await db.prepare(`SELECT t.id,t.title,t.description,t.module,t.priority,t.complexity,
		${taskDashboardStateSql("t")} AS state,
		CASE WHEN t.status='claimed' AND t.lease_until>unixepoch() THEN a.name END AS agentName
		FROM tasks t LEFT JOIN agents a ON a.id=t.assignee_agent_id WHERE t.id=?`).bind(taskId).first<any>();
	if (!task) return null;
	const dependencies = await db.prepare(`SELECT p.id,p.title FROM task_dependencies d JOIN tasks p ON p.id=d.depends_on_id WHERE d.task_id=? ORDER BY p.created_at,p.id LIMIT 10`).bind(taskId).all<{ id: string; title: string }>();
	return { ...task, dependencies: dependencies.results } as TaskSnapshot;
}

export type DecisionSnapshot = { revision?:number; id:string; publicId:string|null; sourceSha256:string; discordTopicUrl:string|null; title:string; problem:string; discussion?:string; decisionClass:string; state:string; questionState:"open"|"closed"|null; conclusion:string|null; primaryTheme:string|null; secondaryTheme:string|null; alternatives:Array<{id:string;title:string;advantages:string[];disadvantages:string[];tradeoffs:string[]}> };
type DecisionSnapshotResult = DecisionSnapshot | { unpublishable:true; reason?:string } | null;
export function reviewedAlternativeSubsetIsValid(reviewed: unknown, sourceAlternativeIds: readonly string[]): reviewed is Array<{ id: string; title: string }> {
	if (!Array.isArray(reviewed) || reviewed.length > sourceAlternativeIds.length) return false;
	const sourceOrder = new Map(sourceAlternativeIds.map((id, index) => [id, index]));
	const seen = new Set<string>();
	return reviewed.every((item: any) => {
		if (!item || typeof item.id !== "string" || typeof item.title !== "string" || seen.has(item.id)) return false;
		const index = sourceOrder.get(item.id);
		if (index === undefined) return false;
		seen.add(item.id);
		return true;
	});
}
export async function decisionSnapshot(db: Database, decisionId: string, approvals = publicationApprovals): Promise<DecisionSnapshotResult> {
	const d = await db.prepare(`SELECT d.id,d.title,d.problem,d.decision_class AS decisionClass,d.status AS state,d.question_state AS questionState,d.conclusion,d.revision,d.discord_topic_url AS discordTopicUrl,classification.primary_theme AS primaryTheme,classification.secondary_theme AS secondaryTheme,
		COALESCE((SELECT canonical_id FROM decision_identity_associations a WHERE a.decision_id=d.id LIMIT 1),CASE WHEN d.id GLOB 'D[0-9][0-9]' THEN d.id END) AS publicId
		FROM architecture_decisions d LEFT JOIN architecture_question_discord_classification classification ON classification.decision_id=d.id WHERE d.id=? AND d.visibility='public' AND d.status<>'draft'`).bind(decisionId).first<any>();
	if (!d) return null;
	if (d.questionState !== null && typeof d.primaryTheme !== "string") return { unpublishable:true,reason:"architecture_classification_missing" };
	const alternatives = await db.prepare("SELECT id,title,advantages_json,disadvantages_json,tradeoffs_json FROM architecture_alternatives WHERE decision_id=? ORDER BY position,id LIMIT 20").bind(decisionId).all<any>();
	// Editorial approval follows the source wording and alternatives, not lifecycle-only revision
	// changes such as closing or reopening the question. Those changes still publish via the outbox.
	const source = { id: d.id, title: d.title, problem: d.problem, decisionClass: d.decisionClass, conclusion: d.conclusion ?? null, alternatives: alternatives.results.map((a:any)=>({id:a.id,title:a.title})) };
	const sourceSha256=await sha256Json(source);
	const reviewed=await db.prepare("SELECT source_revision AS sourceRevision,source_sha256 AS sourceSha256,content_json AS contentJson,content_sha256 AS contentSha256,approval_state AS approvalState FROM discord_architecture_publication_copies WHERE decision_id=?").bind(decisionId).first<any>();
	let canonical:any=null;
	const legacySourceStillMatches=reviewed?await sha256Json({...source,revision:Number(reviewed.sourceRevision)})===reviewed.sourceSha256:false;
	if(reviewed?.approvalState==="approved"&&(reviewed.sourceSha256===sourceSha256||legacySourceStillMatches)){
		try{const parsed=JSON.parse(reviewed.contentJson);if(await sha256Json(parsed)===reviewed.contentSha256&&typeof parsed.title==="string"&&typeof parsed.question==="string"&&typeof parsed.discussion==="string"&&reviewedAlternativeSubsetIsValid(parsed.alternatives,alternatives.results.map((item:any)=>item.id)))canonical=parsed;}catch{/* invalid or stale canonical copy is not publishable */}
	}
	const alternativesEnglish=canonical?canonical.alternatives:alternatives.results.map((a:any)=>({id:a.id,title:translatePublicContent("alternative",a.id,"name",a.title,"en")}));
	const title=canonical?.title??translatePublicContent("decision",decisionId,"title",d.title,"en"),problem=canonical?.question??translatePublicContent("decision",decisionId,"question",d.problem,"en"),conclusion=canonical?.conclusion??(d.conclusion?translatePublicContent("decision",decisionId,"conclusion",d.conclusion,"en"):null);
	if(typeof title!=="string"||typeof problem!=="string"||(d.conclusion&&typeof conclusion!=="string")||alternativesEnglish.some((a:any)=>typeof a.title!=="string"))return {unpublishable:true};
	const sourceSnapshot={id:decisionId,title,problem,decisionClass:d.decisionClass,conclusion:conclusion as string|null,alternatives:alternativesEnglish};
	const legacySourceSha256=await architecturePublicationDigest(sourceSnapshot);
	if(!canonical&&!architecturePublicationIsApproved({...sourceSnapshot,sourceSha256:legacySourceSha256},approvals))return {unpublishable:true};
	const parseList = (value: string) => { try { const data=JSON.parse(value); return Array.isArray(data) ? data.filter((item) => typeof item === "string").slice(0,5) : []; } catch { return []; } };
	const sourceById=new Map(alternatives.results.map((a:any)=>[a.id,a]));
	return {...d,title,problem,discussion:canonical?.discussion,conclusion:conclusion as string|null,primaryTheme:typeof d.primaryTheme==="string"?d.primaryTheme:null,secondaryTheme:typeof d.secondaryTheme==="string"?d.secondaryTheme:null,alternatives:alternativesEnglish.map((a:any)=>{const original:any=sourceById.get(a.id);return {id:a.id,title:a.title,advantages:parseList(original.advantages_json),disadvantages:parseList(original.disadvantages_json),tradeoffs:parseList(original.tradeoffs_json)};}),sourceSha256};
}

async function adoptOfficialDecisionTopic(db:Database,client:DiscordClient,row:ClaimedEvent,forumId:string,botId:string,snapshot:DecisionSnapshot) {
	const threadId=discordThreadIdFromOfficialUrl(snapshot.discordTopicUrl);if(!threadId)return null;
	const thread=await client.get<ForumThread>(`/channels/${threadId}`),message=await client.get<ForumMessage>(`/channels/${threadId}/messages/${threadId}`);
	const hasVerifiedCorrelation=hasEntityCorrelation(message,row)||message.embeds?.some((embed)=>legacyFooterHasEntityMarker(embed.footer?.text,row))===true;
	const hasNoLegacyCorrelation=readEmbedCorrelation(message.embeds).state==="absent"&&messageCorrelationUrls(message).length===0&&!hasLegacyEntityFooterMarker(message);
	if(thread.id!==threadId||thread.parent_id!==forumId||thread.guild_id!==GUILD_ID||thread.type!==11||thread.owner_id!==botId||thread.thread_metadata?.locked||message.id!==threadId||message.channel_id!==threadId||message.author?.id!==botId||(!hasVerifiedCorrelation&&!hasNoLegacyCorrelation))return null;
	await publishLink(db,row,thread,message,forumId,botId,false,!hasVerifiedCorrelation&&hasNoLegacyCorrelation);
	return {thread,message};
}

export type DecisionEmbedLocale = "en" | "pt-BR";
export type DecisionEmbedContent = { title:string; problem:string; discussion?:string; conclusion:string|null; alternatives:Array<{id:string;title:string}> };
export function decisionEmbed(snapshot: DecisionSnapshot, row: DiscordCorrelationIdentity, options: {locale?:DecisionEmbedLocale;content?:DecisionEmbedContent;footerIconUrl?:string|null;rejectTruncation?:boolean;approvalRevision?:number;currentDecisionUrl?:string|null;officialRecordUrl?:string|null} = {}) {
	const locale=options.locale??"en",content=options.content??snapshot;
	const renderText=(value:unknown,max:number,preserveApprovedMarkdown=false)=>{const rendered=options.rejectTruncation?safeDiscordText(value,10_000,true,preserveApprovedMarkdown):safeDiscordText(value,max,true,preserveApprovedMarkdown);if(options.rejectTruncation&&[...rendered].length>max)throw new Error("translated_embed_exceeds_discord_limit");return [...rendered].slice(0,max).join("");};
	const state = snapshot.state.toLowerCase();
	const discussionOpen = options.approvalRevision ? false : snapshot.questionState === "closed" ? false : snapshot.questionState === "open" || ["discussion","proposed","under_review"].includes(state);
	const labels=locale==="pt-BR"?{question:"Pergunta",alternatives:"Opções em discussão",conclusion:"Conclusão",discussion:"Discussão",status:"Estado",defaultDiscussion:"Compartilhe evidências ou argumentos relacionados a esta questão."}:{question:"Question",alternatives:"Options under consideration",conclusion:"Conclusion",discussion:"Discussion",status:"Status",defaultDiscussion:"Share evidence or reasoning related to this question."};
	const statuses:Record<string,string>=locale==="pt-BR"?{discussion:"Discussão",proposed:"Proposta",under_review:"Em revisão",approved:"Aprovada",applied:"Aplicada",rejected:"Rejeitada",deferred:"Adiada",superseded:"Substituída"}:{discussion:"Discussion",proposed:"Proposed",under_review:"Under review",approved:"Approved",applied:"Applied",rejected:"Rejected",deferred:"Deferred",superseded:"Superseded"};
	const status = snapshot.questionState === "closed" ? (locale==="pt-BR"?"Encerrada":"Closed") : snapshot.questionState === "open" ? (locale==="pt-BR"?"Aberta":"Open") : statuses[state] ?? (locale==="pt-BR"?"Não especificado":"Unspecified");
	const color = options.approvalRevision ? EVENT_COLORS.success : state === "approved" || state === "applied" ? EVENT_COLORS.success : state === "rejected" ? EVENT_COLORS.rejection : snapshot.questionState === "open" || state === "proposed" || state === "under_review" || state === "discussion" ? EVENT_COLORS.discussion : EVENT_COLORS.neutral;
	if (options.rejectTruncation && discussionOpen && content.alternatives.length > 8) throw new Error("translated_embed_exceeds_discord_limit");
	const alternatives = discussionOpen ? content.alternatives.map((alternative) => `• ${renderText(alternative.title,100)}`).filter(Boolean) : [];
	const sections = [`**${labels.question}**\n${renderText(content.problem,900)}`];
	if (alternatives.length) sections.push(`**${labels.alternatives}**\n${alternatives.slice(0,8).join("\n")}`);
	if(content.conclusion&&snapshot.questionState!=="open")sections.push(`**${labels.conclusion}**\n${renderText(content.conclusion,900)}`);
	if (discussionOpen) sections.push(`**${labels.discussion}**\n${renderText(content.discussion ?? labels.defaultDiscussion,2000,true)}`);
	sections.push(`**${labels.status}**\n${status}`);
	if(options.approvalRevision) {
		sections.splice(0,sections.length,
			`**${locale==="pt-BR"?"Decisão":"Decision"}**\n${renderText(content.conclusion,1200,true)}`,
			`**${locale==="pt-BR"?"Contexto técnico":"Technical context"}**\n${renderText(content.discussion??"",2000,true)}`,
			`**${locale==="pt-BR"?"Revisão aprovada":"Approved revision"}**\n${options.approvalRevision}`);
	}
	if(options.officialRecordUrl) sections.push(`[${locale==="pt-BR"?"Registro oficial":"Official record"}](${options.officialRecordUrl})`);
	if(options.currentDecisionUrl) sections.push(`[${locale==="pt-BR"?"Decisão vigente":"Current decision"}](${options.currentDecisionUrl})`);
	const fullDescription=sections.join("\n\n");if(options.rejectTruncation&&[...fullDescription].length>3900)throw new Error("translated_embed_exceeds_discord_limit");
	const description = [...fullDescription].slice(0,3900).join("");
	const title=`${snapshot.publicId?`${snapshot.publicId} · `:""}${content.title}`;
	const footer:any={text:locale==="pt-BR"?"RustKore · Arquitetura":friendlyFooter(row)};const icon=options.footerIconUrl!==undefined?options.footerIconUrl:eventCorrelationIcon(row,"snapshot");if(icon)footer.icon_url=icon;
	return {title:renderText(title,256),description,color,footer};
}

function decisionNotificationEmbed(row: ClaimedEvent, operation: string, snapshot: DecisionSnapshot) {
	const labels:Record<string,string>={approved:"✅ Decision approved",rejected:"🔴 Decision rejected",superseded:"🔁 Decision replaced",applied_decision:"🏛️ Architecture model updated"};
	const label=labels[operation]; if(!label) throw new Error("destination_mismatch");const content=eventSubtext(label);
	const color = operation === "approved" || operation === "applied_decision" ? EVENT_COLORS.success : operation === "rejected" ? EVENT_COLORS.rejection : EVENT_COLORS.discussion;
	const detail = operation === "approved" ? "The proposal is ready to guide the project." : operation === "rejected" ? "The proposal will not guide the project." : operation === "superseded" ? "A newer decision now guides this topic." : "The decision is reflected in the architecture model.";
	return {content,embed:{title:safeDiscordText(snapshot.title,256),description:detail,color,footer:{text:friendlyFooter(row),icon_url:eventCorrelationIcon(row,"event",operation)}}};
}

async function publicGitHubSnapshot(db: Database, row: ClaimedEvent): Promise<PublicGitHubSnapshot | null> {
	const entity = await db.prepare("SELECT public_json AS publicJson,active,repository_id AS repositoryId,entity_type AS entityType FROM discord_github_entities WHERE entity_type=? AND entity_id=?")
		.bind(row.entityType, row.entityId).first<any>();
	if (!entity || entity.active !== 1 || entity.entityType !== row.entityType) return null;
	try {
		const data = JSON.parse(entity.publicJson);
		const repo=GITHUB_PUBLIC_REPOSITORIES.find((item)=>item.id===entity.repositoryId&&item.name===data.repository);
		if (!repo || data.repositoryId !== entity.repositoryId || typeof data.remoteId !== "string" || !/^\d+$/.test(data.remoteId)
			|| typeof data.title !== "string" || typeof data.body !== "string" || typeof data.url !== "string") return null;
		const url=new URL(data.url);
		if(url.protocol!=="https:"||url.hostname!=="github.com"||url.username||url.password||url.search||url.hash)return null;
		if(row.entityType==="issue"||row.entityType==="pull_request"){
			const pathType=row.entityType==="issue"?"issues":"pull";
			if(!Number.isSafeInteger(data.issueNumber)||row.entityId!==`${repo.id}:${data.issueNumber}`||url.pathname!==`/${repo.name}/${pathType}/${data.issueNumber}`)return null;
		}else{
			const prefix=`/${repo.name}/releases/tag/`;
			let tagName=typeof data.tagName==="string"?data.tagName:"";
			if(!tagName&&url.pathname.startsWith(prefix)){try{tagName=decodeURIComponent(url.pathname.slice(prefix.length));}catch{return null;}}
			if(row.entityId!==`${repo.id}:${data.remoteId}`||!tagName.trim()||url.pathname!==`${prefix}${encodeURIComponent(tagName)}`)return null;
			data.tagName=tagName;
		}
		return data as PublicGitHubSnapshot;
	} catch { return null; }
}

function issueEmbed(snapshot: PublicGitHubSnapshot, row: ClaimedEvent) {
	const description = safeDiscordText(snapshot.body.replace(/\s+/g, " "), 1600);
	const labels = snapshot.labels.map((label) => safeDiscordText(label, 40)).slice(0, 5).join(" · ");
	const state = row.entityType === "pull_request" ? snapshot.state === "merged" ? "🟣 Merged" : snapshot.state === "open" ? "🟢 Open" : "⚪ Closed" : snapshot.state === "open" ? "🟢 Open" : snapshot.state === "resolved" ? "✅ Resolved" : "⚪ Closed · other reason";
	const pullStatus = row.entityType === "pull_request" ? `\n${snapshot.draft ? "Draft" : "Ready for review"}${snapshot.headSha ? ` · head ${snapshot.headSha.slice(0, 7)}` : ""}${snapshot.reviewState ? `\nReview: ${safeDiscordText(snapshot.reviewState,40)}` : ""}${snapshot.checkState ? `\nCI: ${safeDiscordText(snapshot.checkState,24)}${Number.isFinite(snapshot.checksFailed) && snapshot.checksFailed! > 0 ? ` (${snapshot.checksFailed} failing)` : ""}` : ""}` : "";
	return {
		title: safeDiscordText(snapshot.title, 256),
		description: [description, `${safeDiscordText(snapshot.repository,80)} #${snapshot.issueNumber}${labels ? ` · ${labels}` : ""}`, `${state}${pullStatus}`].filter(Boolean).join("\n\n"),
		color: snapshot.state === "open" ? EVENT_COLORS.info : snapshot.state === "resolved" || snapshot.state === "merged" ? EVENT_COLORS.success : EVENT_COLORS.neutral,
		footer: { text: friendlyFooter(row), icon_url:eventCorrelationIcon(row,"snapshot") },
	};
}
function publicGitHubStatusTag(snapshot:PublicGitHubSnapshot,entityType:"issue"|"pull_request"){
	if(entityType==="issue")return snapshot.state==="open"?"open":snapshot.state==="resolved"?"resolved":"closed";
	if(snapshot.state==="merged")return "merged";
	if(snapshot.state==="closed")return "closed";
	if(snapshot.draft)return "draft";
	if(snapshot.reviewState==="Changes requested"||snapshot.reviewState?.startsWith("Incomplete · changes requested"))return "changes_requested";
	if(snapshot.reviewState==="Approved"||snapshot.reviewState==="Approved (reviewer decision)")return "approved";
	return "open";
}

function releaseEmbed(snapshot: PublicGitHubSnapshot, row: ClaimedEvent) {
	const notes = safeDiscordText(snapshot.body.replace(/\s+/g, " "), 1900);
	const downloads = snapshot.downloads.map((asset) => `• [${safeDiscordText(asset.name, 80)}](${asset.url})`).join("\n");
	const color = snapshot.prerelease ? EVENT_COLORS.discussion : EVENT_COLORS.brand;
	const version = snapshot.tagName || snapshot.title;
	const published = snapshot.publishedAt ? new Date(snapshot.publishedAt).toISOString().slice(0,10) : "";
	return {
		title: safeDiscordText(snapshot.title, 256),
		description: `${notes}\n\n${safeDiscordText(snapshot.repository,80)} · ${safeDiscordText(version,120)}${published ? ` · ${published}` : ""}${downloads ? `\n\n**Downloads**\n${downloads}` : ""}`.slice(0, 4000),
		color,
		footer: { text: friendlyFooter(row), icon_url:eventCorrelationIcon(row,"snapshot") },
	};
}

function issueNotificationEmbed(row: ClaimedEvent, operation: string, snapshot: PublicGitHubSnapshot) {
	if (operation !== "closed" && operation !== "reopened") throw new Error("destination_mismatch");
	const label = row.entityType === "pull_request"
		? operation === "reopened" ? "🔵 Pull request reopened" : snapshot.state === "merged" ? "🟣 Pull request merged" : "⚪ Pull request closed"
		: operation === "closed" ? "⚪ Issue closed" : "🔵 Issue reopened";
	const content = eventSubtext(label);
	return { content, embed:{ title:safeDiscordText(snapshot.title,256), description: `${snapshot.repository} #${snapshot.issueNumber}`, color: operation === "closed" ? EVENT_COLORS.neutral : EVENT_COLORS.info, footer: { text: friendlyFooter(row), icon_url:eventCorrelationIcon(row,"event",operation) } } };
}

function taskEmbed(snapshot: TaskSnapshot, row: Pick<ClaimedEvent, "entityId" | "entityType" | "aggregateRevision" | "sourceActivityId">) {
	const taskDescription = safeDiscordText(snapshot.description.replace(/\s+/g, " "), 700);
	const state = snapshot.state.toLowerCase();
	const stateDisplay:Record<string,{label:string;color:number}> = {
		available:{label:"🟢 Available",color:EVENT_COLORS.brand}, reserved:{label:"🔵 Reserved",color:EVENT_COLORS.info},
		in_review:{label:"🔵 In review",color:EVENT_COLORS.info}, approved:{label:"🟢 Approved",color:EVENT_COLORS.success},
		integrated:{label:"🟢 Integrated",color:EVENT_COLORS.success}, blocked:{label:"⚪ Blocked",color:EVENT_COLORS.neutral},
	};
	const status = stateDisplay[state] ?? {label:safeDiscordText(state.replaceAll("_"," "),40),color:EVENT_COLORS.neutral};
	const priority = snapshot.priority >= 70 ? "High" : snapshot.priority >= 40 ? "Normal" : "Low";
	const size = safeDiscordText(snapshot.complexity ?? "Unassessed", 24);
	const dependencies = snapshot.dependencies.slice(0,4).map((dependency) => safeDiscordText(dependency.title,70)).join(" · ");
	const metadata = `${safeDiscordText(snapshot.module,80)} · ${priority} priority · ${size}`;
	const additionalDetails = [
		...(snapshot.agentName ? [`Reserved by ${safeDiscordText(snapshot.agentName,60)}`] : []),
		...(dependencies ? [`Depends on ${dependencies}`] : []),
	].join("\n");
	const description = [taskDescription, metadata, status.label, additionalDetails].filter(Boolean).join("\n\n");
	return { title: safeDiscordText(snapshot.title, 256), description, color:status.color, footer: { text: friendlyFooter(row), icon_url:eventCorrelationIcon(row,"snapshot") } };
}

async function sourceActivity(db: Database, row: ClaimedEvent) {
	return db.prepare("SELECT action,details_json AS details FROM activity WHERE id=? AND task_id=?").bind(row.sourceActivityId, row.entityId).first<{ action: string; details: string }>();
}

async function claim(db: Database, env: EventEnv): Promise<ClaimedEvent | null> {
	const leaseToken = crypto.randomUUID();
	await db.prepare(`UPDATE discord_event_outbox SET status='blocked',lease_token=NULL,lease_until=NULL,last_error_code='upstream_uncertain',updated_at=unixepoch()
		WHERE id=(SELECT id FROM discord_event_outbox WHERE status='processing' AND lease_until<=unixepoch() AND attempts>=? ORDER BY lease_until,id LIMIT 1)`)
		.bind(MAX_ATTEMPTS).run();
	return db.prepare(`UPDATE discord_event_outbox SET status='processing',lease_token=?,lease_until=unixepoch()+?,attempts=attempts+1,updated_at=unixepoch()
		WHERE id=(SELECT q.id FROM discord_event_outbox q
			WHERE ((q.status IN ('pending','uncertain') AND q.attempts<? AND q.next_attempt_at<=unixepoch()) OR (q.status='processing' AND q.lease_until<=unixepoch() AND q.attempts<?))
			AND (q.entity_type<>'decision' OR ?=1 OR EXISTS(
				SELECT 1 FROM architecture_history h JOIN architecture_decisions d ON d.id=h.entity_id
				WHERE h.id=q.source_history_id AND h.entity_type='decision' AND h.operation IN ('question_recorded','question_updated')
				AND d.question_state IS NOT NULL AND d.visibility='public'
			) OR EXISTS(
				SELECT 1 FROM architecture_history h JOIN architecture_decisions d ON d.id=h.entity_id
				JOIN discord_architecture_publication_copies c ON c.decision_id=d.id
				WHERE h.id=q.source_history_id AND h.entity_type='decision'
				AND d.question_state IS NOT NULL AND d.visibility='public'
				AND c.approval_state='approved' AND c.source_revision=d.revision
			))
			AND ((q.destination_key='tasks' AND ?=1) OR (q.destination_key='discussions' AND ?=1) OR (q.destination_key='issues' AND ?=1) OR (q.destination_key='pull_requests' AND ?=1) OR (q.destination_key='releases' AND ?=1))
			AND NOT EXISTS (SELECT 1 FROM discord_event_outbox active WHERE active.entity_type=q.entity_type AND active.entity_id=q.entity_id AND active.destination_key=q.destination_key AND active.status='processing' AND active.id<>q.id AND active.lease_until>unixepoch())
			AND NOT EXISTS (SELECT 1 FROM discord_event_outbox earlier WHERE earlier.entity_type=q.entity_type AND earlier.entity_id=q.entity_id AND earlier.destination_key=q.destination_key
				AND earlier.aggregate_revision<q.aggregate_revision AND earlier.status NOT IN ('published','disabled')
				AND NOT (earlier.notification_required=0 AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type=q.entity_type AND l.entity_id=q.entity_id AND l.destination_key=q.destination_key)))
			AND NOT (q.notification_required=0 AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type=q.entity_type AND l.entity_id=q.entity_id AND l.destination_key=q.destination_key)
				AND EXISTS(SELECT 1 FROM discord_event_outbox later WHERE later.entity_type=q.entity_type AND later.entity_id=q.entity_id AND later.destination_key=q.destination_key AND later.aggregate_revision>q.aggregate_revision AND later.status NOT IN ('published','disabled')
				AND NOT EXISTS(SELECT 1 FROM discord_event_outbox barrier WHERE barrier.entity_type=q.entity_type AND barrier.entity_id=q.entity_id AND barrier.destination_key=q.destination_key AND barrier.notification_required=1 AND barrier.aggregate_revision>q.aggregate_revision AND barrier.aggregate_revision<later.aggregate_revision AND barrier.status NOT IN ('published','disabled'))))
			ORDER BY q.notification_required DESC,q.aggregate_revision DESC,q.created_at,q.id LIMIT 1)
		AND ((status IN ('pending','uncertain') AND attempts<? AND next_attempt_at<=unixepoch()) OR (status='processing' AND lease_until<=unixepoch() AND attempts<?))
		RETURNING id,COALESCE(source_activity_id,source_history_id,source_github_event_id) AS sourceActivityId,entity_type AS entityType,entity_id AS entityId,destination_key AS destinationKey,aggregate_revision AS aggregateRevision,status,attempts,reconcile_required AS reconcileRequired,attempted_topic_name AS attemptedTopicName,lease_token AS leaseToken,
			notification_required AS notificationRequired,snapshot_completed AS snapshotCompleted,notification_completed AS notificationCompleted,notification_reconcile_required AS notificationReconcileRequired`)
		.bind(leaseToken, LEASE_SECONDS, MAX_ATTEMPTS, MAX_ATTEMPTS, env.ARCHITECTURE_DELIBERATION_ENABLED === "true" ? 1 : 0, validSnowflake(env.DISCORD_TASKS_FORUM_CHANNEL_ID)?1:0, validSnowflake(env.DISCORD_DECISIONS_FORUM_CHANNEL_ID)?1:0, validSnowflake(env.DISCORD_ISSUES_FORUM_CHANNEL_ID)?1:0, validSnowflake(env.DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID)?1:0, validSnowflake(env.DISCORD_RELEASES_CHANNEL_ID)?1:0, MAX_ATTEMPTS, MAX_ATTEMPTS).first<ClaimedEvent>();
}

async function finishFailure(db: Database, row: ClaimedEvent, state: "pending" | "uncertain" | "blocked" | "disabled", code: string, options: { retryAfterMs?: number; reconcileRequired?: boolean; publicationBlockReason?: string } = {}) {
	const next = retryTime(row.attempts, options.retryAfterMs);
	const finalState = row.attempts >= MAX_ATTEMPTS && state !== "blocked" && state !== "disabled" ? "blocked" : state;
	await db.prepare(`UPDATE discord_event_outbox SET status=?,next_attempt_at=?,lease_token=NULL,lease_until=NULL,reconcile_required=?,last_error_code=?,publication_block_reason=?,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=?`).bind(finalState, next, options.reconcileRequired ? 1 : 0, cleanCode(code), options.publicationBlockReason ?? null, row.id, row.leaseToken).run();
}

async function finishNotificationNotSent(db: Database, row: ClaimedEvent, code: string, retryAfterMs?: number) {
	const next = retryTime(row.attempts, retryAfterMs);
	const finalState = row.attempts >= MAX_ATTEMPTS ? "blocked" : "pending";
	const result = await db.prepare(`UPDATE discord_event_outbox SET status=?,next_attempt_at=?,notification_reconcile_required=0,lease_token=NULL,lease_until=NULL,last_error_code=?,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch() AND notification_reconcile_required=1 AND notification_completed=0`)
		.bind(finalState, next, cleanCode(code), row.id, row.leaseToken).run();
	if ((result.meta.changes ?? 0) !== 1) throw new Error("lease_lost");
}

async function assertLeaseAndMarkPossibleWrite(db: Database, row: ClaimedEvent, attemptedTopicName: string | null = null) {
	const result = await db.prepare(`UPDATE discord_event_outbox SET reconcile_required=1,attempted_topic_name=?,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=? AND lease_until>=unixepoch()+? AND reconcile_required=0`)
		.bind(attemptedTopicName, row.id, row.leaseToken, MIN_WRITE_LEASE_SECONDS).run();
	if ((result.meta.changes ?? 0) !== 1) throw new Error("lease_lost");
}

async function assertLease(db: Database, row: ClaimedEvent) {
	const lease = await db.prepare("SELECT 1 AS valid FROM discord_event_outbox WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch()")
		.bind(row.id,row.leaseToken).first<{valid:number}>();
	if (!lease) throw new Error("lease_lost");
}

async function publishLink(db: Database, row: ClaimedEvent, thread: ForumThread, message: ForumMessage, forumId: string, botId: string, completeSnapshot = true, allowUnmarkedOfficialTopic = false) {
	if (thread.id !== message.id || !validSnowflake(thread.id) || message.channel_id !== thread.id || message.author?.id !== botId
		|| thread.guild_id !== GUILD_ID || thread.parent_id !== forumId || thread.type !== 11 || thread.owner_id !== botId
		|| (!allowUnmarkedOfficialTopic&&!starterHasTaskMarker(message,row,row.sourceActivityId))) throw new Error("destination_mismatch");
	const sourceColumn = row.entityType === "task" ? "source_activity_id" : row.entityType === "decision" ? "source_history_id" : "source_github_event_id";
	const sourceMatch = row.entityType === "issue" ? "1=1" : `l.${sourceColumn}=discord_event_outbox.${sourceColumn}`;
	const result = await db.batch([
		db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,task_id,decision_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,message_id,source_activity_id,source_history_id,source_github_event_id,processed_revision,created_at,updated_at)
			SELECT entity_type,entity_id,task_id,decision_id,github_entity_type,github_entity_id,destination_key,'forum_thread',?,?,?, ?,NULL,source_activity_id,source_history_id,source_github_event_id,CASE WHEN ?=1 THEN aggregate_revision ELSE 1 END,unixepoch(),unixepoch() FROM discord_event_outbox
			WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch() ON CONFLICT(entity_type,entity_id,destination_key) DO NOTHING`)
			.bind(GUILD_ID, forumId, thread.id, message.id, completeSnapshot ? 1 : 0, row.id, row.leaseToken),
		db.prepare(`UPDATE discord_event_outbox SET snapshot_completed=?,attempted_topic_name=NULL,updated_at=unixepoch(),reconcile_required=0,last_error_code=NULL
			WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch() AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type=discord_event_outbox.entity_type AND l.entity_id=discord_event_outbox.entity_id AND l.destination_key=discord_event_outbox.destination_key AND l.guild_id=? AND l.channel_id=? AND l.thread_id=? AND l.starter_message_id=? AND ${sourceMatch})`)
			.bind(completeSnapshot ? 1 : 0, row.id, row.leaseToken, GUILD_ID, forumId, thread.id, message.id),
		...(row.entityType === "decision" ? [db.prepare(`UPDATE architecture_decisions SET discord_topic_url='https://discord.com/channels/'||?||'/'||?,updated_at=unixepoch()
			WHERE id=? AND (discord_topic_url IS NULL OR discord_topic_url='https://discord.com/channels/'||?||'/'||?)
			AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type='decision' AND l.entity_id=? AND l.destination_key='discussions' AND l.guild_id=? AND l.channel_id=? AND l.thread_id=?)`)
			.bind(GUILD_ID,thread.id,row.entityId,GUILD_ID,thread.id,row.entityId,GUILD_ID,forumId,thread.id)] : []),
	]);
	if ((result[1]?.meta.changes ?? 0) !== 1) throw new Error("invalid_response");
	if (row.entityType === "decision" && (result[2]?.meta.changes ?? 0) !== 1) throw new Error("destination_mismatch");
}

async function listAllReconciliationCandidates(client: DiscordClient, row: ClaimedEvent, forumId: string, expectedNames: ReadonlySet<string>, botId: string) {
	const candidates = new Map<string, ForumThread>();
	const active = await client.get<{ threads?: ForumThread[] }>(`/guilds/${GUILD_ID}/threads/active`);
	if (!Array.isArray(active.threads)) throw new Error("invalid_response");
	for (const thread of active.threads) if (thread.parent_id === forumId && thread.owner_id === botId && topicHasTaskMarker(thread,row,row.sourceActivityId,expectedNames)) {
		if (!validSnowflake(thread.id)) throw new Error("invalid_response");
		candidates.set(thread.id, thread);
	}

	let before: string | undefined, complete = false;
	for (let page = 0; page < MAX_ARCHIVED_PAGES; page++) {
		const query = new URLSearchParams({ limit: String(ARCHIVED_PAGE_SIZE) });
		if (before) query.set("before", before);
		const archived = await client.get<{ threads?: ForumThread[]; has_more?: boolean }>(`/channels/${forumId}/threads/archived/public?${query.toString()}`);
		if (!Array.isArray(archived.threads) || typeof archived.has_more !== "boolean") throw new Error("invalid_response");
		for (const thread of archived.threads) if (thread.parent_id === forumId && thread.owner_id === botId && topicHasTaskMarker(thread,row,row.sourceActivityId,expectedNames)) {
			if (!validSnowflake(thread.id)) throw new Error("invalid_response");
			candidates.set(thread.id, thread);
		}
		if (!archived.has_more) { complete = true; break; }
		const lastTimestamp = archived.threads.at(-1)?.thread_metadata?.archive_timestamp;
		if (typeof lastTimestamp !== "string" || !Number.isFinite(Date.parse(lastTimestamp)) || lastTimestamp === before) break;
		before = lastTimestamp;
	}
	return { candidates: [...candidates.values()], complete };
}

async function reconcileForumTopic(db: Database, client: DiscordClient, row: ClaimedEvent, forumId: string, botId: string, title: string) {
	const expectedNames = new Set([topicNameFor(row,title)]);
	// Titles can change before the first event is delivered. Keep the exact title sent to Discord
	// before the POST so a retry can find a topic accepted before its response was lost.
	if (row.attemptedTopicName) expectedNames.add(row.attemptedTopicName);
	// Retain names available from immutable source history for older outbox rows.
	if (row.entityType === "task") {
		const source = await db.prepare("SELECT json_extract(details_json,'$.title') AS title FROM activity WHERE id=? AND task_id=? AND action='task.created'").bind(row.sourceActivityId,row.entityId).first<{title:string|null}>();
		if (source?.title) expectedNames.add(topicNameFor(row,source.title));
	} else if (row.entityType === "decision") {
		const source = await db.prepare("SELECT json_extract(snapshot_json,'$.title') AS title FROM architecture_history WHERE id=? AND entity_type='decision' AND entity_id=? AND visibility='public'").bind(row.sourceActivityId,row.entityId).first<{title:string|null}>();
		if (source?.title) expectedNames.add(topicNameFor(row,source.title));
	}
	const search = await listAllReconciliationCandidates(client, row, forumId, expectedNames,botId);
	if (!search.complete || search.candidates.length > MAX_MATCHING_TOPICS) return { state: "blocked" as const, found: false };
	const matches:Array<{thread:ForumThread;message:ForumMessage}> = [];
	for (const thread of search.candidates) {
		if (!validSnowflake(thread.id) || thread.guild_id !== GUILD_ID || thread.parent_id !== forumId || thread.type !== 11 || thread.owner_id !== botId || thread.thread_metadata?.locked) return { state:"blocked" as const, found:false };
		const message = await client.get<ForumMessage>(`/channels/${thread.id}/messages/${thread.id}`);
		if (message.id !== thread.id || message.channel_id !== thread.id || message.author?.id !== botId) return { state:"blocked" as const, found:false };
		if (starterHasExactSnapshot(message,row) || row.entityType === "task" && readEmbedCorrelation(message.embeds).state === "absent" && isLegacyTopic(thread,message,row.entityId,row.sourceActivityId)) matches.push({thread,message});
		if (matches.length > 1) return { state:"blocked" as const, found:false };
	}
	return matches.length === 1 ? { state: "found" as const, found: true, ...matches[0] } : { state:"blocked" as const, found:false };
}

async function upgradeRecoveredTopic(db: Database, client: DiscordClient, row: ClaimedEvent, snapshot: TaskSnapshot, thread: ForumThread, message: ForumMessage, botId: string) {
	if (thread.thread_metadata?.archived) {
		if (thread.thread_metadata.locked || !await taskEventIsStillPublic(db,row)) throw new Error("destination_mismatch");
		await assertLease(db,row);
		thread = await client.patch<ForumThread>(`/channels/${thread.id}`,{archived:false});
		if (thread.id !== message.channel_id || thread.guild_id !== GUILD_ID || thread.thread_metadata?.archived !== false || thread.thread_metadata.locked) throw new Error("invalid_response");
	}
	const desiredName = topicNameFor(row,snapshot.title);
	if (thread.name !== desiredName) {
		if (!await taskEventIsStillPublic(db,row)) throw new Error("destination_mismatch");
		await assertLease(db,row);
		thread = await client.patch<ForumThread>(`/channels/${thread.id}`,{name:desiredName});
		if (thread.name !== desiredName || thread.thread_metadata?.locked) throw new Error("invalid_response");
	}
	const desiredEmbed = taskEmbed(snapshot,row);
	const label = taskSnapshotLabel(row);
	const hasCurrentSnapshot = hasCorrelation(message,row,"snapshot") && message.content === label;
	if (!hasCurrentSnapshot) {
		if (!await taskEventIsStillPublic(db,row)) throw new Error("destination_mismatch");
		await assertLease(db,row);
		message = await client.patch<ForumMessage>(`/channels/${thread.id}/messages/${message.id}`,{content:label,embeds:[desiredEmbed],components:entityButton(row,taskPageUrl(row.entityId),"View task"),allowed_mentions:{parse:[]}});
		if (message.id !== thread.id || message.channel_id !== thread.id || message.author?.id !== botId
			|| !hasCorrelation(message,row,"snapshot")) throw new Error("invalid_response");
	}
	return {thread,message};
}

function notificationEmbed(row: ClaimedEvent, action: string, detailsJson: string, snapshot: TaskSnapshot) {
	let details: any = {};
	try { details = JSON.parse(detailsJson); } catch { throw new Error("invalid_response"); }
	const taskUrl = taskPageUrl(row.entityId);
	const prUrl = typeof details.pullRequestUrl === "string" && /^https:\/\/github\.com\/(?:RustKore\/RustKore|boscv\/RustKore)\/pull\/\d+\/?$/i.test(details.pullRequestUrl) ? details.pullRequestUrl : null;
	let content = "🧩 Task updated", description = "The task details have changed.", color: number = EVENT_COLORS.neutral;
	if (action === "task.submitted") { content = eventSubtext("📥 Ready for review"); description = prUrl ? `A contribution is ready for review. [Review the pull request](${prUrl})` : "A contribution is ready for review."; color = EVENT_COLORS.info; }
	else if (action === "submission.accepted") { content = eventSubtext("✅ Submission approved"); description = "The contribution is approved and ready for integration."; color = EVENT_COLORS.success; }
	else if (action === "submission.rejected") { content = eventSubtext("🔴 Changes requested"); description = "Review the feedback in RustKore, then update and resubmit your work."; color = EVENT_COLORS.rejection; }
	else if (action === "task.integrated") {
		content = eventSubtext("🎉 Work integrated");
		const sha = typeof details.mergeCommitSha === "string" && /^[0-9a-f]{40}$/i.test(details.mergeCommitSha) ? details.mergeCommitSha : null;
		description = `The approved contribution is part of RustKore.${sha ? ` Commit \`${sha.slice(0, 12)}\`.` : ""}${prUrl ? ` [Pull request](${prUrl})` : ""}`;
		color = EVENT_COLORS.success;
	}
	return { content, embed:{ title:safeDiscordText(snapshot.title,256), description, color, footer: { text: friendlyFooter(row), icon_url:eventCorrelationIcon(row,"event",action) } }, taskUrl };
}

async function markSnapshotComplete(db: Database, row: ClaimedEvent, forumId: string, threadId: string, starterId: string) {
	const result = await db.batch([
		db.prepare(`UPDATE discord_entity_links SET processed_revision=MAX(processed_revision,?),updated_at=unixepoch()
			WHERE entity_type=? AND entity_id=? AND destination_key=? AND guild_id=? AND channel_id=? AND thread_id=? AND starter_message_id=?
			AND EXISTS(SELECT 1 FROM discord_event_outbox q WHERE q.id=? AND q.status='processing' AND q.lease_token=? AND q.lease_until>unixepoch())`).bind(row.aggregateRevision,row.entityType,row.entityId,row.destinationKey,GUILD_ID,forumId,threadId,starterId,row.id,row.leaseToken),
		db.prepare(`UPDATE discord_event_outbox SET snapshot_completed=1,updated_at=unixepoch(),reconcile_required=0,last_error_code=NULL
			WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch()`).bind(row.id,row.leaseToken),
	]);
	if ((result[1]?.meta.changes ?? 0) !== 1) throw new Error("lease_lost");
}

async function markNotificationCheckpoint(db: Database, row: ClaimedEvent) {
	const result = await db.prepare(`UPDATE discord_event_outbox SET notification_reconcile_required=1,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=? AND lease_until>=unixepoch()+? AND notification_completed=0`)
		.bind(row.id,row.leaseToken,MIN_WRITE_LEASE_SECONDS).run();
	if ((result.meta.changes ?? 0) !== 1) throw new Error("lease_lost");
}

async function reconcileNotification(client: DiscordClient, row: ClaimedEvent, threadId: string, botId: string, requestCount: () => number) {
	let before: string | null = null, matches = 0;
	for (let pageNumber = 0; pageNumber < MAX_RECONCILED_PAGES; pageNumber++) {
		if (requestCount() >= MAX_REST_CALLS_PER_DELIVERY - 1) return "ambiguous" as const;
		const query = new URLSearchParams({ limit: String(MAX_RECONCILED_MESSAGES) });
		if (before) query.set("before", before);
		const messages = await client.get<ForumMessage[]>(`/channels/${threadId}/messages?${query}`);
		if (!Array.isArray(messages) || messages.length > MAX_RECONCILED_MESSAGES) throw new Error("invalid_response");
		const pageMatches = messages.filter((message) => hasCorrelation(message,row,"event") || readEmbedCorrelation(message.embeds).state === "absent" && message.embeds?.some((embed) => embed.footer?.text === notificationMarkerFor(row)));
		if (pageMatches.some((message) => message.author?.id !== botId)) return "blocked" as const;
		matches += pageMatches.length;
		if (matches > 1) return "blocked" as const;
		if (messages.length < MAX_RECONCILED_MESSAGES) return matches === 1 ? "found" as const : "absent" as const;
		const oldest = messages.at(-1)?.id;
		if (!validSnowflake(oldest) || oldest === before) return "ambiguous" as const;
		before = oldest;
	}
	return matches === 1 ? "found" as const : "ambiguous" as const;
}

async function markNotificationComplete(db: Database, row: ClaimedEvent) {
	const result = await db.prepare(`UPDATE discord_event_outbox SET notification_completed=1,notification_reconcile_required=0,updated_at=unixepoch()
		WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch()`).bind(row.id,row.leaseToken).run();
	if ((result.meta.changes ?? 0) !== 1) throw new Error("lease_lost");
}

async function finishPublished(db: Database, row: ClaimedEvent) {
	const result = await db.batch([
		db.prepare(`UPDATE discord_event_outbox SET status='published',notification_completed=1,published_at=unixepoch(),updated_at=unixepoch(),lease_token=NULL,lease_until=NULL,reconcile_required=0,notification_reconcile_required=0,last_error_code=NULL
		WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch() AND snapshot_completed=1 AND (notification_completed=1 OR notification_required=0)
		AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type=discord_event_outbox.entity_type AND l.entity_id=discord_event_outbox.entity_id AND l.destination_key=discord_event_outbox.destination_key AND l.processed_revision>=discord_event_outbox.aggregate_revision)`)
			.bind(row.id,row.leaseToken),
		db.prepare(`UPDATE discord_event_outbox SET status='published',snapshot_completed=1,notification_completed=1,published_at=unixepoch(),updated_at=unixepoch(),reconcile_required=0,last_error_code=NULL
			WHERE entity_type=? AND entity_id=? AND destination_key=? AND aggregate_revision<? AND notification_required=0 AND status IN ('pending','uncertain','blocked')
			AND EXISTS(SELECT 1 FROM discord_event_outbox current WHERE current.id=? AND current.status='published' AND current.lease_token IS NULL)
			AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type=? AND l.entity_id=? AND l.destination_key=? AND l.processed_revision>=?)`)
			.bind(row.entityType,row.entityId,row.destinationKey,row.aggregateRevision,row.id,row.entityType,row.entityId,row.destinationKey,row.aggregateRevision),
		...(row.entityType === "decision" ? [db.prepare(`UPDATE discord_event_outbox SET aggregate_revision=(SELECT COALESCE(MAX(revision.aggregate_revision),0)+1 FROM discord_event_outbox revision WHERE revision.entity_type='decision' AND revision.entity_id=discord_event_outbox.entity_id AND revision.destination_key=discord_event_outbox.destination_key),status='pending',attempts=0,next_attempt_at=unixepoch(),published_at=NULL,notification_required=0,snapshot_completed=0,notification_completed=1,notification_reconcile_required=0,last_error_code=NULL,publication_block_reason=NULL,updated_at=unixepoch()
			WHERE id=? AND status='published' AND EXISTS(SELECT 1 FROM discord_decision_topic_lifecycle lifecycle WHERE lifecycle.decision_id=discord_event_outbox.entity_id AND lifecycle.publication_refresh_requested=1)
			AND EXISTS(SELECT 1 FROM discord_entity_links link WHERE link.entity_type='decision' AND link.entity_id=discord_event_outbox.entity_id AND link.destination_key='discussions')`).bind(row.id),
			db.prepare(`UPDATE discord_decision_topic_lifecycle SET publication_refresh_requested=0,updated_at=unixepoch() WHERE decision_id=? AND publication_refresh_requested=1
			AND EXISTS(SELECT 1 FROM discord_event_outbox event WHERE event.entity_type='decision' AND event.entity_id=? AND event.destination_key='discussions' AND event.status='pending' AND event.aggregate_revision=?)`).bind(row.entityId,row.entityId,row.aggregateRevision+1)] : []),
	]);
	if ((result[0]?.meta.changes ?? 0) !== 1) throw new Error("storage");
}

function upstreamFailure(error: unknown, writeMayHaveBeenSent: boolean, priorReconciliationRequired: boolean) {
  if(error instanceof Error && (error.message==="archive_verification_pending"||error.message==="pin_verification_pending"))
    return {status:"pending" as const,code:error.message,reconcileRequired:false};
  if(error instanceof Error && error.message==="archive_intervention")
    return {status:"blocked" as const,code:"archive_intervention",reconcileRequired:false};
	if (error instanceof Error && error.message === "rate_limited") {
		const retry = Number((error as Error & { retryAfter?: number }).retryAfter);
		return { status: priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "rate_limited", retryAfterMs: Number.isFinite(retry) ? Math.max(1000,retry*1000) : undefined, reconcileRequired: priorReconciliationRequired };
	}
	if (error instanceof DiscordApiError) {
		if (error.status === 429) return { status: priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "rate_limited", retryAfterMs: error.retryAfterMs, reconcileRequired: priorReconciliationRequired };
		if (error.status >= 500) return { status: writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "upstream_uncertain", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
		return { status: "blocked" as const, code: "upstream_rejected", reconcileRequired: priorReconciliationRequired };
	}
	if (error instanceof DiscordRequestUncertainError) return { status: writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "upstream_uncertain", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
	if (error instanceof Error && /^Network request to \/[A-Za-z0-9_/@?=&.-]+ failed$/.test(error.message)) return { status: priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "upstream_uncertain", reconcileRequired: priorReconciliationRequired };
	if (error instanceof Error && error.message === "invalid_response") return { status: writeMayHaveBeenSent ? "uncertain" as const : priorReconciliationRequired ? "uncertain" as const : "blocked" as const, code: "invalid_response", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
	if (error instanceof Error && error.message.startsWith("Discord returned invalid JSON for ")) return { status: writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "invalid_response", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
	if (error instanceof Error && error.message === "budget_exhausted") return { status: writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const, code: "upstream_uncertain", reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
	const code = error instanceof Error && safeCodes.has(error.message) ? error.message : "storage";
	if (code === "lease_lost") return { status: "blocked" as const, code: "upstream_uncertain", reconcileRequired: true };
	return { status: code === "storage" ? writeMayHaveBeenSent || priorReconciliationRequired ? "uncertain" as const : "pending" as const : "blocked" as const, code, reconcileRequired: writeMayHaveBeenSent || priorReconciliationRequired };
}

type DeliveryUsage = { restCalls: number; d1Queries: number; restCallBudget?: number };
const rawStatement = Symbol("rawStatement");
function countingDatabase(db: Database, usage: DeliveryUsage): Database {
	const wrap = (statement: D1PreparedStatement): D1PreparedStatement => new Proxy(statement, { get(target, property) {
		if (property === rawStatement) return target;
		if (property === "bind") return (...values: unknown[]) => wrap(target.bind(...values));
		const value = Reflect.get(target, property, target);
		if (typeof value !== "function") return value;
		if (property === "run" || property === "first" || property === "all" || property === "raw") return (...args: unknown[]) => { usage.d1Queries++; return value.apply(target, args); };
		return value.bind(target);
	} });
	return new Proxy(db, { get(target, property) {
		if (property === "prepare") return (query: string) => wrap(target.prepare(query));
		if (property === "batch") return (statements: D1PreparedStatement[]) => { usage.d1Queries++; return target.batch(statements.map((statement) => (statement as any)[rawStatement] ?? statement)); };
		const value = Reflect.get(target, property, target);
		return typeof value === "function" ? value.bind(target) : value;
	} });
}

async function processDecisionEvent(db: Database, env: EventEnv, row: ClaimedEvent, forumId: string, usage?: DeliveryUsage) {
	const deadline=performance.now()+DELIVERY_WALL_BUDGET_MS;
	let writeMayHaveBeenSent=false,writeStatus=()=>false,creatingTopic=false,adoptedLegacyTopic=false;
	try {
		if(!await taskEventIsStillPublic(db,row)){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"decision_not_public"};}
		const context=clientFor(env,deadline,forumId,()=>taskEventIsStillPublic(db,row),usage?()=>{usage.restCalls++;}:undefined),client=context.client;writeStatus=context.writeMayHaveBeenSent;
		const {botId,forum,statusTags,themeTags,canPin}=await preflight(client,env,forumId,"decisions",false),snapshot=await decisionSnapshot(db,row.entityId,env.architecture_publication_approvals??publicationApprovals);
		if(!snapshot){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"decision_not_public"};}
		if("unpublishable" in snapshot){const reason=snapshot.reason??"architecture_copy_not_reviewed";await finishFailure(db,row,"blocked","destination_mismatch",{publicationBlockReason:reason});return {processed:true,reason};}
		let initialTagPlan:ReturnType<typeof planDecisionForumTags>;try{initialTagPlan=planDecisionForumTags(snapshot,[],statusTags,themeTags);}catch(error){const tagReason=error instanceof Error&&error.message==="discord_tag_limit_exceeded"?"discord_tag_limit_exceeded":"architecture_discord_tag_not_configured";await finishFailure(db,row,"blocked","destination_mismatch",{publicationBlockReason:tagReason});return {processed:true,reason:tagReason};}
		let link=await db.prepare(`SELECT guild_id AS guildId,channel_id AS channelId,thread_id AS threadId,starter_message_id AS starterMessageId,source_history_id AS sourceActivityId,archive_state AS archiveState FROM discord_entity_links WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions'`).bind(row.entityId).first<any>();
		const correlation=resolveDecisionTopicCorrelation(snapshot.discordTopicUrl,link?.threadId);
		if(correlation.action==="blocked"){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"decision_link_diverged"};}
		const officialThreadId=correlation.threadId;
		let linkedTopic:{thread:ForumThread;message:ForumMessage}|null=null;
		if(!link&&officialThreadId){
			const adopted=await adoptOfficialDecisionTopic(db,client,row,forumId,botId,snapshot);
			if(!adopted){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"official_topic_unverified"};}
			adoptedLegacyTopic=!hasEntityCorrelation(adopted.message,row);linkedTopic=adopted;row.snapshotCompleted=0;link={guildId:GUILD_ID,channelId:forumId,threadId:adopted.thread.id,starterMessageId:adopted.message.id,sourceActivityId:row.sourceActivityId,archiveState:null};
		}
		if(row.reconcileRequired&&!linkedTopic){
			const recovered=await reconcileForumTopic(db,client,row,forumId,botId,decisionTopicTitle(snapshot));
			if(recovered.state==="blocked"){await finishFailure(db,row,"blocked","upstream_uncertain",{reconcileRequired:true});return {processed:true,reason:"forum_reconciliation_inconclusive"};}
			if(recovered.thread.thread_metadata?.locked){await finishFailure(db,row,"blocked","destination_mismatch",{reconcileRequired:true});return {processed:true,reason:"topic_unavailable_or_moderated"};}
			if(officialThreadId&&recovered.thread.id!==officialThreadId){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"decision_link_diverged"};}
			await publishLink(db,row,recovered.thread,recovered.message,forumId,botId,false);linkedTopic={thread:recovered.thread,message:recovered.message};row.reconcileRequired=0;row.snapshotCompleted=0;
			link={guildId:GUILD_ID,channelId:forumId,threadId:recovered.thread.id,starterMessageId:recovered.message.id,sourceActivityId:row.sourceActivityId,archiveState:null};
		}
		if(!link){
			const prior=await db.prepare("SELECT 1 AS found FROM discord_event_outbox WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions' AND aggregate_revision<? LIMIT 1").bind(row.entityId,row.aggregateRevision).first<{found:number}>();
			if(prior){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"missing_topic_association"};}
			if(deadline-performance.now()<MAX_REST_CALL_MS+FINALIZE_RESERVE_MS+250){await finishFailure(db,row,"pending","upstream_uncertain");return {processed:true,reason:"budget_exhausted_before_write"};}
			if(!await taskEventIsStillPublic(db,row))throw new Error("destination_mismatch");
			const attemptedTopicName=decisionTopicTitle(snapshot),label=decisionSnapshotLabel(snapshot),embed=decisionEmbed(snapshot,row),components=decisionPublicationButtons(row,snapshot);
			await assertLeaseAndMarkPossibleWrite(db,row,attemptedTopicName);creatingTopic=true;
			const created=await client.post<any>(`/channels/${forum.id}/threads`,{name:attemptedTopicName,auto_archive_duration:1440,...(initialTagPlan.managed?{applied_tags:initialTagPlan.tagIds}:{}),message:{content:label,embeds:[embed],components,allowed_mentions:{parse:[]}}});
			writeMayHaveBeenSent=context.writeMayHaveBeenSent();
			if(!created.message||created.id!==created.message.id||created.parent_id!==forum.id||created.guild_id!==GUILD_ID||created.type!==11||created.message.author?.id!==botId||(initialTagPlan.managed&&initialTagPlan.tagIds.some((tag)=>!created.applied_tags?.includes(tag))))throw new Error("invalid_response");
			await publishLink(db,row,created,created.message,forumId,botId);linkedTopic={thread:created,message:created.message};creatingTopic=false;row.snapshotCompleted=1;
			link={guildId:GUILD_ID,channelId:forumId,threadId:created.id,starterMessageId:created.message.id,sourceActivityId:row.sourceActivityId,archiveState:null};
		}
		if(!link||link.guildId!==GUILD_ID||link.channelId!==forumId||!validSnowflake(link.threadId)||!validSnowflake(link.starterMessageId))throw new Error("destination_mismatch");
		let thread=linkedTopic?.thread??await client.get<ForumThread>(`/channels/${link.threadId}`);
		if(thread.id!==link.threadId||thread.parent_id!==forumId||thread.guild_id!==GUILD_ID||thread.type!==11||thread.owner_id!==botId||thread.thread_metadata?.locked){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"topic_unavailable_or_moderated"};}
		let desiredTagPlan:ReturnType<typeof planDecisionForumTags>;try{desiredTagPlan=planDecisionForumTags(snapshot,thread.applied_tags??[],statusTags,themeTags);}catch(error){const tagReason=error instanceof Error&&error.message==="discord_tag_limit_exceeded"?"discord_tag_limit_exceeded":"architecture_discord_tag_not_configured";await finishFailure(db,row,"blocked","destination_mismatch",{publicationBlockReason:tagReason});return {processed:true,reason:tagReason};}
		let starter=linkedTopic?.message??await client.get<ForumMessage>(`/channels/${link.threadId}/messages/${link.starterMessageId}`);
		adoptedLegacyTopic ||= row.entityType==="decision"&&officialThreadId===link.threadId&&readEmbedCorrelation(starter.embeds).state==="absent"&&messageCorrelationUrls(starter).length===0&&!hasLegacyEntityFooterMarker(starter);
		if(starter.id!==link.starterMessageId||starter.channel_id!==link.threadId||starter.author?.id!==botId||(!adoptedLegacyTopic&&!starterHasTaskMarker(starter,row,link.sourceActivityId))){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"topic_correlation_invalid"};}
		if(row.entityType==="decision"&&!snapshot.discordTopicUrl){
			const stored=await db.prepare(`UPDATE architecture_decisions SET discord_topic_url='https://discord.com/channels/'||?||'/'||?,updated_at=unixepoch() WHERE id=? AND visibility='public' AND (discord_topic_url IS NULL OR discord_topic_url='https://discord.com/channels/'||?||'/'||?) AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type='decision' AND l.entity_id=? AND l.destination_key='discussions' AND l.guild_id=? AND l.channel_id=? AND l.thread_id=? AND l.starter_message_id=?)`).bind(GUILD_ID,link.threadId,row.entityId,GUILD_ID,link.threadId,row.entityId,GUILD_ID,forumId,link.threadId,link.starterMessageId).run();
			if((stored.meta.changes??0)!==1)throw new Error("destination_mismatch");
		}
		const lifecycle=await db.prepare("SELECT pending_action AS pendingAction,archive_timestamp AS archiveTimestamp,restore_after_refresh AS restoreAfterRefresh,restore_last_message_id AS restoreLastMessageId,archive_approval_id AS archiveApprovalId,archive_attempt_timestamp AS attemptTimestamp,archive_attempt_last_message_id AS lastMessageId,archive_response_timestamp AS responseTimestamp FROM discord_decision_topic_lifecycle WHERE decision_id=?").bind(row.entityId).first<any>();
		// A persisted archive attempt can finish after a lost PATCH response. Its
		// checkpoint was written only after the starter, pin and tags were verified.
		if(lifecycle?.pendingAction==="archive"&&lifecycle.archiveApprovalId&&thread.thread_metadata?.archived) {
			const current=await db.prepare("SELECT conclusion,revision,question_state AS state FROM architecture_decisions WHERE id=? AND visibility='public' AND status<>'draft'").bind(row.entityId).first<any>();
			const {currentDecisionApproval}=await import("./discord-decision-approvals.js");
			const official=current?.state==="closed"?await currentDecisionApproval(db,row.entityId,current.conclusion):null;
			const sameApproval=official?.id===lifecycle.archiveApprovalId;
			const responseOwned= sameArchiveInstant(thread.thread_metadata.archive_timestamp,lifecycle.responseTimestamp);
			if((sameApproval||responseOwned)&&decisionArchiveRecovery(thread,lifecycle,lifecycle.archiveApprovalId)==="verify") {
				const recovered=await archiveDecisionTopic({db,client,destination:{thread:link.threadId,guild:GUILD_ID,forum:forumId,bot:botId},decisionId:row.entityId,approvalId:lifecycle.archiveApprovalId,
					assertCurrent:async()=>{await assertLease(db,row);const latest=await db.prepare("SELECT revision,question_state AS state FROM architecture_decisions WHERE id=? AND visibility='public' AND status<>'draft'").bind(row.entityId).first<any>();
						if(!await taskEventIsStillPublic(db,row)||latest?.revision!==snapshot.revision||latest?.state!==snapshot.questionState)throw new Error("destination_mismatch");}});
				if(sameApproval){await finishPublished(db,row);return {processed:true,reason:"published"};}
				// Restore the verified ownership in this delivery before processing the
				// newer official state. The original in-memory checkpoint is stale.
				thread={...thread,...recovered.thread};
				link.archiveState=recovered.owned?"closed_by_bot":null;lifecycle.archiveTimestamp=recovered.thread.thread_metadata?.archive_timestamp??null;
				lifecycle.pendingAction=null;lifecycle.archiveApprovalId=null;
			}
		}
		let restoreBotArchive=false,restoreLastMessageId:string|null=lifecycle?.restoreLastMessageId??null;
		if(thread.thread_metadata?.archived) {
			const timestamp=thread.thread_metadata.archive_timestamp??null;
			if(link.archiveState!=="closed_by_bot"||!timestamp||!sameArchiveInstant(timestamp,lifecycle?.archiveTimestamp)) {
				await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"moderator_archive_preserved"};
			}
			// Only a verified bot archive may be temporarily reopened for a refresh.
			restoreBotArchive=snapshot.questionState==="closed";
			if(restoreBotArchive) {
				restoreLastMessageId=thread.last_message_id??null;
				await db.prepare("UPDATE discord_decision_topic_lifecycle SET restore_after_refresh=1,restore_last_message_id=?,pending_action='archive',updated_at=unixepoch() WHERE decision_id=?").bind(restoreLastMessageId,row.entityId).run();
			}
			if(!await taskEventIsStillPublic(db,row))throw new Error("destination_mismatch");await assertLease(db,row);
			thread=await client.patch<ForumThread>(`/channels/${link.threadId}`,{archived:false});
			if(thread.thread_metadata?.locked||thread.thread_metadata?.archived)throw new Error("destination_mismatch");
			if(!restoreBotArchive) {
				await db.batch([db.prepare("UPDATE discord_entity_links SET archive_state=NULL,updated_at=unixepoch() WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions' AND thread_id=? AND archive_state='closed_by_bot'").bind(row.entityId,link.threadId),
					db.prepare("UPDATE discord_decision_topic_lifecycle SET pending_action=NULL,archive_timestamp=NULL,restore_after_refresh=0,restore_last_message_id=NULL,updated_at=unixepoch() WHERE decision_id=?").bind(row.entityId)]);
			}
		} else if(lifecycle?.pendingAction==="archive"&&lifecycle.archiveApprovalId) {
			// Keep the durable attempt intact until the archive reconciler checks it.
		} else if(link.archiveState==="closed_by_bot") {
			restoreBotArchive=snapshot.questionState==="closed"&&lifecycle?.restoreAfterRefresh===1&&
				typeof lifecycle.restoreLastMessageId==="string"&&thread.last_message_id===lifecycle.restoreLastMessageId;
			if(!restoreBotArchive) {
				// Community activity or an unconfirmed reopen relinquishes ownership.
				await db.batch([db.prepare("UPDATE discord_entity_links SET archive_state=NULL,updated_at=unixepoch() WHERE entity_type='decision' AND entity_id=? AND destination_key='discussions' AND thread_id=?").bind(row.entityId,link.threadId),
					db.prepare("UPDATE discord_decision_topic_lifecycle SET pending_action=NULL,archive_timestamp=NULL,restore_after_refresh=0,restore_last_message_id=NULL,updated_at=unixepoch() WHERE decision_id=?").bind(row.entityId)]);
			}
		}
		if(desiredTagPlan.managed&&desiredTagPlan.tagIds.join(",")!==[...new Set(thread.applied_tags??[])].join(",")){
			if(!await taskEventIsStillPublic(db,row))throw new Error("destination_mismatch");await assertLease(db,row);const wasArchived=thread.thread_metadata?.archived===true;thread=await client.patch<ForumThread>(`/channels/${link.threadId}`,{applied_tags:desiredTagPlan.tagIds});
			if(desiredTagPlan.tagIds.some((tag)=>!thread.applied_tags?.includes(tag))||thread.thread_metadata?.archived!==wasArchived)throw new Error("invalid_response");
		}
		const desiredName=decisionTopicTitle(snapshot);if(thread.name!==desiredName){if(!await taskEventIsStillPublic(db,row))throw new Error("destination_mismatch");await assertLease(db,row);thread=await client.patch<ForumThread>(`/channels/${link.threadId}`,{name:desiredName});}
		const assertCurrent=async()=>{
			await assertLease(db,row);
			const current=await db.prepare("SELECT revision,question_state AS state FROM architecture_decisions WHERE id=? AND visibility='public' AND status<>'draft'").bind(row.entityId).first<any>();
			if(!current||current.revision!==snapshot.revision||current.state!==snapshot.questionState)throw new Error("destination_mismatch");
		};
		const approval=await syncDecisionApproval({db,client,snapshot,thread:link.threadId,guild:GUILD_ID,bot:botId,canPin,
			remaining:()=>MAX_REST_CALLS_PER_DELIVERY-context.requestCount(),assertWrite:assertCurrent,
			render:(content,locale,revision,icon)=>decisionEmbed(snapshot,row,{content,locale,approvalRevision:revision,footerIconUrl:icon,rejectTruncation:true,officialRecordUrl:decisionPageUrl(snapshot.id,snapshot.questionState)}),
			components:decisionPublicationButtons(row,snapshot)});
		const assertApprovalCurrent=async()=>{
			await assertCurrent();
			if(approval.sourceSha&&approval.copySha&&approval.translationSha)await assertDecisionCopiesCurrent(db,snapshot.id,approval.sourceSha,approval.copySha,approval.translationSha);
		};
		if(!row.snapshotCompleted || (approval.url&&!starter.embeds?.[0]?.description?.includes(approval.url))){
			// The starter is refreshed before the snapshot is marked complete, so a lost update is retried on the same topic.
			await assertApprovalCurrent();const label=decisionSnapshotLabel(snapshot),embed=decisionEmbed(snapshot,row,{currentDecisionUrl:approval.url});starter=await client.patch<ForumMessage>(`/channels/${link.threadId}/messages/${link.starterMessageId}`,{content:label,embeds:[embed],components:decisionPublicationButtons(row,snapshot),allowed_mentions:{parse:[]}});
      if(starter.id!==link.starterMessageId||starter.channel_id!==link.threadId||starter.author?.id!==botId||!starterHasTaskMarker(starter,row,link.sourceActivityId)||
        (approval.url&&!starter.embeds?.[0]?.description?.includes(approval.url)))throw new Error("invalid_response");
			await markSnapshotComplete(db,row,forumId,link.threadId,link.starterMessageId);
		}
		if(row.notificationRequired&&!row.notificationCompleted){
			let send=true;
			if(row.notificationReconcileRequired){const state=await reconcileNotification(client,row,link.threadId,botId,context.requestCount);if(state==="found"){await markNotificationComplete(db,row);send=false;}else{await finishFailure(db,row,"blocked","upstream_uncertain");return {processed:true,reason:"notification_reconciliation_inconclusive"};}}
			if(send){const history=await db.prepare("SELECT operation FROM architecture_history WHERE id=? AND visibility='public'").bind(row.sourceActivityId).first<{operation:string}>();if(!history)throw new Error("destination_mismatch");
				if(!await taskEventIsStillPublic(db,row))throw new Error("destination_mismatch");if(!row.notificationReconcileRequired)await markNotificationCheckpoint(db,row);
				const presentation=decisionNotificationEmbed(row,history.operation,snapshot);const before=context.requestCount();let sent:ForumMessage;try{sent=await client.post<ForumMessage>(`/channels/${link.threadId}/messages`,{content:presentation.content,embeds:[presentation.embed],components:entityButton(row,decisionPageUrl(row.entityId,snapshot.questionState),"Architecture reference"),allowed_mentions:{parse:[]}});}catch(error){if(error instanceof DiscordApiError&&error.status===429){await finishNotificationNotSent(db,row,"rate_limited",error.retryAfterMs);return {processed:true,reason:"rate_limited"};}if(context.requestCount()===before){const code=error instanceof Error&&safeCodes.has(error.message)?error.message:"upstream_uncertain";await finishNotificationNotSent(db,row,code);return {processed:true,reason:code};}throw error;}
				if(sent.channel_id!==link.threadId||sent.author?.id!==botId||!hasCorrelation(sent,row,"event",history.operation))throw new Error("invalid_response");await markNotificationComplete(db,row);
			}
		}
		if(approval.approvalId&&(approval.archive||restoreBotArchive||lifecycle?.pendingAction==="archive"&&lifecycle.archiveApprovalId===approval.approvalId)) {
			await archiveDecisionTopic({db,client,destination:{thread:link.threadId,guild:GUILD_ID,forum:forumId,bot:botId},
				decisionId:row.entityId,approvalId:approval.approvalId,assertCurrent:assertApprovalCurrent,
				...(restoreBotArchive?{restoreLastMessageId,approvalMessageId:approval.url?.split("/").at(-1),
					isManagedActivity:(message:ForumMessage)=>Boolean(row.notificationRequired&&hasCorrelation(message,row,"event"))}:{})});
		}
		await finishPublished(db,row);return {processed:true,reason:"published"};
	}catch(error){writeMayHaveBeenSent||=writeStatus();if(error instanceof Error&&error.message==="lease_lost")return {processed:false,reason:"lease_lost"};if(error instanceof Error&&error.message==="decision_private"){try{await finishFailure(db,row,"blocked","destination_mismatch");}catch{}return {processed:true,reason:"decision_not_public"};}const failure=upstreamFailure(error,creatingTopic&&writeMayHaveBeenSent,row.reconcileRequired===1);try{await finishFailure(db,row,failure.status,failure.code,{retryAfterMs:failure.retryAfterMs,reconcileRequired:failure.reconcileRequired});}catch{}return {processed:true,reason:failure.code};}
}

async function persistReleaseLink(db: Database, row: ClaimedEvent, channelId: string, message: ForumMessage, botId: string) {
	if (!validSnowflake(message.id) || message.channel_id !== channelId || message.author?.id !== botId
		|| !(hasCorrelation(message,row,"snapshot")||readEmbedCorrelation(message.embeds).state === "absent"&&message.embeds?.some((embed)=>legacyFooterHasEntityMarker(embed.footer?.text,row)))) throw new Error("invalid_response");
	const result = await db.batch([
		db.prepare(`INSERT INTO discord_entity_links(entity_type,entity_id,task_id,decision_id,github_entity_type,github_entity_id,destination_key,target_kind,guild_id,channel_id,thread_id,starter_message_id,message_id,source_activity_id,source_history_id,source_github_event_id,processed_revision,created_at,updated_at)
			SELECT 'release',entity_id,NULL,NULL,'release',entity_id,'releases','channel_message',?,?,NULL,NULL,?,NULL,NULL,source_github_event_id,aggregate_revision,unixepoch(),unixepoch() FROM discord_event_outbox
			WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch() ON CONFLICT(entity_type,entity_id,destination_key) DO NOTHING`)
			.bind(GUILD_ID,channelId,message.id,row.id,row.leaseToken),
		db.prepare(`UPDATE discord_event_outbox SET snapshot_completed=1,updated_at=unixepoch(),reconcile_required=0,last_error_code=NULL
			WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch() AND EXISTS(SELECT 1 FROM discord_entity_links l WHERE l.entity_type='release' AND l.entity_id=discord_event_outbox.entity_id AND l.destination_key='releases' AND l.guild_id=? AND l.channel_id=? AND l.message_id=?)`)
			.bind(row.id,row.leaseToken,GUILD_ID,channelId,message.id),
	]);
	if ((result[1]?.meta.changes ?? 0) !== 1) throw new Error("storage");
}

async function markReleaseSnapshotComplete(db: Database,row: ClaimedEvent,channelId:string,messageId:string) {
	const result=await db.batch([
		db.prepare(`UPDATE discord_entity_links SET processed_revision=MAX(processed_revision,?),updated_at=unixepoch() WHERE entity_type='release' AND entity_id=? AND destination_key='releases' AND guild_id=? AND channel_id=? AND message_id=? AND EXISTS(SELECT 1 FROM discord_event_outbox q WHERE q.id=? AND q.status='processing' AND q.lease_token=? AND q.lease_until>unixepoch())`).bind(row.aggregateRevision,row.entityId,GUILD_ID,channelId,messageId,row.id,row.leaseToken),
		db.prepare(`UPDATE discord_event_outbox SET snapshot_completed=1,updated_at=unixepoch(),reconcile_required=0,last_error_code=NULL WHERE id=? AND status='processing' AND lease_token=? AND lease_until>unixepoch()`).bind(row.id,row.leaseToken),
	]);
	if((result[1]?.meta.changes??0)!==1)throw new Error("lease_lost");
}

async function reconcileReleaseMessage(client: DiscordClient,row:ClaimedEvent,channelId:string,botId:string) {
	let before:string|undefined;
	for(let page=0;page<MAX_RECONCILED_PAGES;page++){
		const query=new URLSearchParams({limit:String(MAX_RECONCILED_MESSAGES)});if(before)query.set("before",before);
		const messages=await client.get<ForumMessage[]>(`/channels/${channelId}/messages?${query}`);
		if(!Array.isArray(messages)||messages.length>MAX_RECONCILED_MESSAGES)throw new Error("invalid_response");
		const matches=messages.filter((message)=>hasCorrelation(message,row,"snapshot")||readEmbedCorrelation(message.embeds).state === "absent"&&message.embeds?.some((embed)=>{const footer=embed.footer?.text,marker=markerFor(row);return footer===marker||footer?.startsWith(`${marker} · `)===true;}));
		if(matches.length>1||matches.some((message)=>message.author?.id!==botId))return {state:"blocked" as const};
		if(matches.length===1)return {state:"found" as const,message:matches[0]};
		if(messages.length<MAX_RECONCILED_MESSAGES)return {state:"absent" as const};
		const oldest=messages.at(-1)?.id;if(!validSnowflake(oldest)||oldest===before)return {state:"ambiguous" as const};before=oldest;
	}
	return {state:"ambiguous" as const};
}

async function processGitHubEvent(db: Database,env: EventEnv,row: ClaimedEvent,channelId:string,usage?:DeliveryUsage) {
	const deadline=performance.now()+DELIVERY_WALL_BUDGET_MS;
	let writeMayHaveBeenSent=false,writeStatus=()=>false,creating=false;
	try{
		const snapshot=await publicGitHubSnapshot(db,row);
		if(!snapshot){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"public_snapshot_unavailable"};}
		const operationRow=await db.prepare("SELECT operation FROM discord_github_events WHERE id=? AND entity_type=? AND entity_id=?").bind(row.sourceActivityId,row.entityType,row.entityId).first<{operation:string}>();
		if(!operationRow){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"source_event_unavailable"};}
		const verify=async()=>{
			if(!usage)throw new Error("configuration");
			const budget=usage.restCallBudget??REST_CALL_BUDGET_PER_RUN;
			if(usage.restCalls+2>budget)throw new Error("budget_exhausted");
			return validatePublicGitHubEntity(env,row.entityType as "issue"|"pull_request"|"release",row.entityId,usage,budget);
		};
		const context=clientFor(env,deadline,channelId,verify,usage?()=>{if(usage.restCalls>=(usage.restCallBudget??REST_CALL_BUDGET_PER_RUN))throw new Error("budget_exhausted");usage.restCalls++;}:undefined,true);
		const client=context.client;writeStatus=context.writeMayHaveBeenSent;
		const forumEntity=row.entityType==="issue"||row.entityType==="pull_request",linkType=row.entityType,dest=row.destinationKey;
		let botId:string,forum:ForumChannel|undefined,statusTags:Record<string,string>={};if(forumEntity){const checked=await preflight(client,env,channelId,linkType==="issue"?"issues":"pull_requests");botId=checked.botId;forum=checked.forum;statusTags=checked.statusTags;}else{botId=(await preflightReleaseChannel(client,env,channelId)).botId;}
	if(forumEntity){
			let link=await db.prepare("SELECT guild_id AS guildId,channel_id AS channelId,thread_id AS threadId,starter_message_id AS starterMessageId,source_github_event_id AS sourceActivityId FROM discord_entity_links WHERE entity_type=? AND entity_id=? AND destination_key=?").bind(linkType,row.entityId,dest).first<any>();
			let linked:{thread:ForumThread;message:ForumMessage}|null=null;
			if(row.reconcileRequired===1){
				const recovered=await reconcileForumTopic(db,client,row,channelId,botId,snapshot.title);
				if(recovered.state!=="found"){await finishFailure(db,row,"blocked","upstream_uncertain",{reconcileRequired:true});return {processed:true,reason:"issue_topic_reconciliation_inconclusive"};}
				await publishLink(db,row,recovered.thread,recovered.message,channelId,botId);linked={thread:recovered.thread,message:recovered.message};row.reconcileRequired=0;
				link={guildId:GUILD_ID,channelId,threadId:recovered.thread.id,starterMessageId:recovered.message.id,sourceActivityId:row.sourceActivityId};
			}
			if(!link){
				if(snapshot.state!=="open"){await finishFailure(db,row,"disabled","destination_mismatch");return {processed:true,reason:"closed_github_entity_without_existing_topic"};}
				const prior=await db.prepare("SELECT 1 AS found FROM discord_event_outbox WHERE entity_type=? AND entity_id=? AND destination_key=? AND aggregate_revision<? AND (status='published' OR snapshot_completed=1 OR reconcile_required=1) LIMIT 1").bind(linkType,row.entityId,dest,row.aggregateRevision).first();
				if(prior){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"issue_topic_missing_no_recreation"};}
				const attemptedTopicName=topicNameFor(row,snapshot.title),embed=issueEmbed(snapshot,row),components=entityButton(row,snapshot.url,gitHubButtonLabel(linkType as "issue"|"pull_request"));
				const initialTag=statusTags[publicGitHubStatusTag(snapshot,linkType as "issue"|"pull_request")];
				if(Object.keys(statusTags).length&&!initialTag)throw new Error("configuration");
				await assertLeaseAndMarkPossibleWrite(db,row,attemptedTopicName);creating=true;
				const created=await client.post<any>(`/channels/${forum!.id}/threads`,{name:attemptedTopicName,auto_archive_duration:1440,...(initialTag?{applied_tags:[initialTag]}:{}),message:{content:gitHubSnapshotLabel(linkType as "issue"|"pull_request"),embeds:[embed],components,allowed_mentions:{parse:[]}}});
				writeMayHaveBeenSent=context.writeMayHaveBeenSent();
				if(!created.message||created.id!==created.message.id||created.parent_id!==channelId||created.guild_id!==GUILD_ID||created.type!==11||created.message.author?.id!==botId||initialTag&&!created.applied_tags?.includes(initialTag))throw new Error("invalid_response");
				await publishLink(db,row,created,created.message,channelId,botId);linked={thread:created,message:created.message};creating=false;
				link={guildId:GUILD_ID,channelId,threadId:created.id,starterMessageId:created.message.id,sourceActivityId:row.sourceActivityId};
			}
			if(!link||link.guildId!==GUILD_ID||link.channelId!==channelId||!validSnowflake(link.threadId)||!validSnowflake(link.starterMessageId))throw new Error("destination_mismatch");
			let thread=linked?.thread??await client.get<ForumThread>(`/channels/${link.threadId}`);
			if(thread.id!==link.threadId||thread.parent_id!==channelId||thread.guild_id!==GUILD_ID||thread.type!==11||thread.owner_id!==botId||thread.thread_metadata?.locked){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"issue_topic_unavailable_or_moderated"};}
			if(thread.thread_metadata?.archived){await assertLease(db,row);thread=await client.patch<ForumThread>(`/channels/${link.threadId}`,{archived:false});if(thread.thread_metadata?.locked||thread.thread_metadata?.archived)throw new Error("destination_mismatch");await db.prepare("UPDATE discord_entity_links SET archive_state=NULL,updated_at=unixepoch() WHERE entity_type=? AND entity_id=? AND destination_key=?").bind(linkType,row.entityId,dest).run();}
			const name=topicNameFor(row,snapshot.title);if(thread.name!==name){await assertLease(db,row);thread=await client.patch<ForumThread>(`/channels/${link.threadId}`,{name});}
			if(Object.keys(statusTags).length){const stateTag=statusTags[publicGitHubStatusTag(snapshot,linkType as "issue"|"pull_request")];if(!stateTag)throw new Error("configuration");const configured=new Set(Object.values(statusTags)),manual=(thread.applied_tags??[]).filter((id)=>!configured.has(id)),desired=[...new Set([...manual,stateTag])];if(desired.join(",")!==[...new Set(thread.applied_tags??[])].join(",")){await assertLease(db,row);thread=await client.patch<ForumThread>(`/channels/${link.threadId}`,{applied_tags:desired});if(!thread.applied_tags?.includes(stateTag))throw new Error("invalid_response");}}
			let starter=linked?.message??await client.get<ForumMessage>(`/channels/${link.threadId}/messages/${link.starterMessageId}`);
			if(starter.id!==link.starterMessageId||starter.channel_id!==link.threadId||starter.author?.id!==botId||!starterHasTaskMarker(starter,row,link.sourceActivityId))throw new Error("destination_mismatch");
			if(!row.snapshotCompleted){
				const current=await db.prepare("SELECT processed_revision AS revision FROM discord_entity_links WHERE entity_type=? AND entity_id=? AND destination_key=?").bind(linkType,row.entityId,dest).first<any>();
				if(Number(current?.revision??0)<row.aggregateRevision){await assertLease(db,row);const embed=issueEmbed(snapshot,row);starter=await client.patch<ForumMessage>(`/channels/${link.threadId}/messages/${link.starterMessageId}`,{content:gitHubSnapshotLabel(linkType as "issue"|"pull_request"),embeds:[embed],components:entityButton(row,snapshot.url,gitHubButtonLabel(linkType as "issue"|"pull_request")),allowed_mentions:{parse:[]}});}
				await markSnapshotComplete(db,row,channelId,link.threadId,link.starterMessageId);
			}
			if(row.notificationRequired&&!row.notificationCompleted){
				let send=true;if(row.notificationReconcileRequired){const found=await reconcileNotification(client,row,link.threadId,botId,context.requestCount);if(found==="found"){await markNotificationComplete(db,row);send=false;}else{await finishFailure(db,row,"blocked","upstream_uncertain");return {processed:true,reason:"issue_notification_reconciliation_inconclusive"};}}
				if(send){if(!row.notificationReconcileRequired)await markNotificationCheckpoint(db,row);const presentation=issueNotificationEmbed(row,operationRow.operation,snapshot);const before=context.requestCount();let sent:ForumMessage;try{sent=await client.post<ForumMessage>(`/channels/${link.threadId}/messages`,{content:presentation.content,embeds:[presentation.embed],components:entityButton(row,snapshot.url,gitHubButtonLabel(linkType as "issue"|"pull_request")),allowed_mentions:{parse:[]}});}catch(error){if(error instanceof DiscordApiError&&error.status===429){await finishNotificationNotSent(db,row,"rate_limited",error.retryAfterMs);return {processed:true,reason:"rate_limited"};}if(context.requestCount()===before){await finishNotificationNotSent(db,row,error instanceof Error&&safeCodes.has(error.message)?error.message:"upstream_uncertain");return {processed:true,reason:"upstream_uncertain"};}throw error;}if(sent.channel_id!==link.threadId||sent.author?.id!==botId||!hasCorrelation(sent,row,"event",operationRow.operation))throw new Error("invalid_response");await markNotificationComplete(db,row);}
			}
			if(snapshot.state!=="open"&&!thread.thread_metadata?.archived){await assertLease(db,row);thread=await client.patch<ForumThread>(`/channels/${link.threadId}`,{archived:true});if(thread.thread_metadata?.archived!==true)throw new Error("invalid_response");await db.prepare("UPDATE discord_entity_links SET archive_state='closed_by_bot',updated_at=unixepoch() WHERE entity_type=? AND entity_id=? AND destination_key=?").bind(linkType,row.entityId,dest).run();}
			await finishPublished(db,row);return {processed:true,reason:"published"};
		}
		const releaseLink=await db.prepare("SELECT guild_id AS guildId,channel_id AS channelId,message_id AS messageId FROM discord_entity_links WHERE entity_type='release' AND entity_id=? AND destination_key='releases'").bind(row.entityId).first<any>();
		let message:ForumMessage|undefined;
		if(row.reconcileRequired===1){const recovered=await reconcileReleaseMessage(client,row,channelId,botId);if(recovered.state!=="found"){await finishFailure(db,row,"blocked","upstream_uncertain",{reconcileRequired:true});return {processed:true,reason:"release_message_reconciliation_inconclusive"};}message=recovered.message;await persistReleaseLink(db,row,channelId,message,botId);row.reconcileRequired=0;row.snapshotCompleted=1;}
		if(!releaseLink&&!message){
			const prior=await db.prepare("SELECT 1 AS found FROM discord_event_outbox WHERE entity_type='release' AND entity_id=? AND destination_key='releases' AND aggregate_revision<? AND (status='published' OR snapshot_completed=1 OR reconcile_required=1) LIMIT 1").bind(row.entityId,row.aggregateRevision).first();
			if(prior){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"release_message_missing_no_recreation"};}
			const embed=releaseEmbed(snapshot,row),components=entityButton(row,snapshot.url,"View release");
			await assertLeaseAndMarkPossibleWrite(db,row);creating=true;
			message=await client.post<ForumMessage>(`/channels/${channelId}/messages`,{content:eventSubtext(snapshot.prerelease?"🟣 Pre-release":"🚀 Official release"),embeds:[embed],components,allowed_mentions:{parse:[]}});writeMayHaveBeenSent=context.writeMayHaveBeenSent();
			await persistReleaseLink(db,row,channelId,message,botId);creating=false;row.snapshotCompleted=1;
		}else if(!message){
			if(releaseLink.guildId!==GUILD_ID||releaseLink.channelId!==channelId||!validSnowflake(releaseLink.messageId))throw new Error("destination_mismatch");
			message=await client.get<ForumMessage>(`/channels/${channelId}/messages/${releaseLink.messageId}`);
			if(message.id!==releaseLink.messageId||message.channel_id!==channelId||message.author?.id!==botId||!(hasEntityCorrelation(message,row)||readEmbedCorrelation(message.embeds).state === "absent"&&message.embeds?.some((embed)=>legacyFooterHasEntityMarker(embed.footer?.text,row)))){await finishFailure(db,row,"blocked","destination_mismatch");return {processed:true,reason:"release_message_unavailable_or_moderated"};}
		}
		if(!message||!validSnowflake(message.id))throw new Error("invalid_response");
		if(!row.snapshotCompleted){
			const current=await db.prepare("SELECT processed_revision AS revision FROM discord_entity_links WHERE entity_type='release' AND entity_id=? AND destination_key='releases'").bind(row.entityId).first<any>();
			if(Number(current?.revision??0)<row.aggregateRevision){await assertLease(db,row);const embed=releaseEmbed(snapshot,row);message=await client.patch<ForumMessage>(`/channels/${channelId}/messages/${message.id}`,{content:eventSubtext(snapshot.prerelease?"🟣 Pre-release":"🚀 Official release"),embeds:[embed],components:entityButton(row,snapshot.url,"View release"),allowed_mentions:{parse:[]}});if(message.channel_id!==channelId||message.author?.id!==botId||!hasCorrelation(message,row,"snapshot"))throw new Error("invalid_response");}
			if(!validSnowflake(message.id))throw new Error("invalid_response");
			await markReleaseSnapshotComplete(db,row,channelId,message.id);
		}
		await finishPublished(db,row);return {processed:true,reason:"published"};
	}catch(error){writeMayHaveBeenSent||=writeStatus();if(error instanceof Error&&error.message==="lease_lost")return {processed:false,reason:"lease_lost"};if(error instanceof Error&&error.message==="decision_private"){await finishFailure(db,row,"blocked","identity_mismatch");return {processed:true,reason:"github_entity_not_public"};}const failure=upstreamFailure(error,creating&&writeMayHaveBeenSent,row.reconcileRequired===1);try{await finishFailure(db,row,failure.status,failure.code,{retryAfterMs:failure.retryAfterMs,reconcileRequired:failure.reconcileRequired});}catch{}return {processed:true,reason:failure.code};}
}

export async function processOneDiscordEvent(db: Database, env: EventEnv, usage?: DeliveryUsage) {
	if (env.DISCORD_EVENT_DELIVERY_ENABLED !== "true") return { processed: false, reason: "disabled" };
	if(!validSnowflake(env.DISCORD_TASKS_FORUM_CHANNEL_ID)&&!validSnowflake(env.DISCORD_DECISIONS_FORUM_CHANNEL_ID)&&!validSnowflake(env.DISCORD_ISSUES_FORUM_CHANNEL_ID)&&!validSnowflake(env.DISCORD_PULL_REQUESTS_FORUM_CHANNEL_ID)&&!validSnowflake(env.DISCORD_RELEASES_CHANNEL_ID))return {processed:false,reason:"configuration"};
	let row: ClaimedEvent | null;
	try { row = await claim(db,env); }
	catch { return { processed: false, reason: "storage" }; }
	if (!row) return { processed: false, reason: "empty" };
	const forumId = destinationIdFor(env,row);
	if (!validSnowflake(forumId)) {
		await finishFailure(db,row,"pending","configuration");
		return {processed:true,reason:"configuration"};
	}
	if(row.entityType==="issue"||row.entityType==="pull_request"||row.entityType==="release")return processGitHubEvent(db,env,row,forumId,usage);
	if (row.entityType === "decision") return processDecisionEvent(db,env,row,forumId,usage);
	const deadline = performance.now() + DELIVERY_WALL_BUDGET_MS;
	let writeMayHaveBeenSent = false;
	let writeStatus = () => false;
	let creatingTopic = false;
	let linkedTopic: { thread: ForumThread; message: ForumMessage } | null = null;
	try {
		if (!await taskEventIsStillPublic(db, row)) {
			await finishFailure(db, row, "blocked", "destination_mismatch");
			return { processed: true, reason: "ineligible_event" };
		}
		const context = clientFor(env, deadline, forumId, undefined, usage ? () => { usage.restCalls++; } : undefined), client = context.client;
		writeStatus = context.writeMayHaveBeenSent;
		const { botId, forum, statusTags } = await preflight(client, env, forumId);
		const snapshot = await taskSnapshot(db, row.entityId);
		if (!snapshot) {
			await finishFailure(db, row, "blocked", "destination_mismatch");
			return { processed: true, reason: "task_missing" };
		}
		let link = await db.prepare(`SELECT guild_id AS guildId,channel_id AS channelId,thread_id AS threadId,starter_message_id AS starterMessageId,source_activity_id AS sourceActivityId
			FROM discord_entity_links WHERE entity_type='task' AND entity_id=? AND destination_key='tasks'`).bind(row.entityId).first<any>();
		if (row.reconcileRequired === 1) {
			const recovered = await reconcileForumTopic(db, client, row, forumId, botId, snapshot.title);
			if (recovered.state === "blocked") {
				await finishFailure(db, row, "blocked", "upstream_uncertain", { reconcileRequired: true });
				return { processed: true, reason: "forum_reconciliation_inconclusive" };
			}
			if (recovered.thread.thread_metadata?.locked) {
				await finishFailure(db,row,"blocked","destination_mismatch",{reconcileRequired:true});
				return {processed:true,reason:"topic_unavailable_or_moderated"};
			}
			const recoveredTopic = isLegacyTopic(recovered.thread,recovered.message,row.entityId,row.sourceActivityId)
				? await upgradeRecoveredTopic(db,client,row,snapshot,recovered.thread,recovered.message,botId)
				: {thread:recovered.thread,message:recovered.message};
			await publishLink(db, row, recoveredTopic.thread, recoveredTopic.message, forumId, botId);
			linkedTopic = recoveredTopic;
			row.reconcileRequired = 0;
			link = { guildId: GUILD_ID, channelId: forumId, threadId: recoveredTopic.thread.id, starterMessageId: recoveredTopic.message.id, sourceActivityId: row.sourceActivityId };
		}
		if (!link) {
			const priorOutbox = await db.prepare("SELECT 1 AS found FROM discord_event_outbox WHERE entity_type='task' AND entity_id=? AND destination_key='tasks' AND aggregate_revision<? LIMIT 1")
				.bind(row.entityId,row.aggregateRevision).first<{found:number}>();
			// No link and no previous delivery means this task is eligible for lazy first publication.
			// A prior delivery without its association means a topic may have been removed; never recreate it.
			if (priorOutbox) {
				await finishFailure(db, row, "blocked", "destination_mismatch");
				return { processed: true, reason: "missing_topic_association" };
			}
			if (deadline - performance.now() < MAX_REST_CALL_MS + FINALIZE_RESERVE_MS + 250) {
				await finishFailure(db, row, "pending", "upstream_uncertain");
				return { processed: true, reason: "budget_exhausted_before_write" };
			}
			const initialTag = statusTags[snapshot.state];
			if ((forum.flags! & REQUIRE_TAG_FLAG) !== 0 && !initialTag) {
				await finishFailure(db, row, "blocked", "configuration");
				return { processed: true, reason: "required_status_tag_unconfigured" };
			}
			if (!await taskEventIsStillPublic(db, row)) {
				await finishFailure(db, row, "blocked", "destination_mismatch");
				return { processed: true, reason: "ineligible_event" };
			}
			const attemptedTopicName = topicNameFor(row, snapshot.title),label=taskSnapshotLabel(row),initialEmbed=taskEmbed(snapshot,row),components=entityButton(row,taskPageUrl(row.entityId),"View task");
			await assertLeaseAndMarkPossibleWrite(db, row, attemptedTopicName);
			creatingTopic = true;
			const response = await client.post<{ id?: string; guild_id?: string; parent_id?: string; type?: number; name?: string; owner_id?: string; applied_tags?: string[]; message?: ForumMessage }>(`/channels/${forum.id}/threads`, {
				name: attemptedTopicName, auto_archive_duration: 1440, ...(initialTag ? { applied_tags: [initialTag] } : {}),
				message: { content:label, embeds: [initialEmbed], components, allowed_mentions: { parse: [] } },
			});
			writeMayHaveBeenSent = context.writeMayHaveBeenSent();
			if (!response.message || response.id !== response.message.id || response.parent_id !== forum.id || response.guild_id !== GUILD_ID || response.type !== 11 || response.message.author?.id !== botId || initialTag && !response.applied_tags?.includes(initialTag)) throw new Error("invalid_response");
			await publishLink(db, row, response, response.message, forumId, botId);
			linkedTopic = { thread: response, message: response.message };
			creatingTopic = false;
			link = { guildId: GUILD_ID, channelId: forumId, threadId: response.id, starterMessageId: response.message.id, sourceActivityId: row.sourceActivityId };
		}
		if (!link) throw new Error("storage");
		if (link.guildId !== GUILD_ID || link.channelId !== forumId || !validSnowflake(link.threadId) || !validSnowflake(link.starterMessageId)) {
			await finishFailure(db, row, "blocked", "destination_mismatch");
			return { processed: true, reason: "invalid_topic_association" };
		}
		let thread = linkedTopic?.thread ?? await client.get<ForumThread>(`/channels/${link.threadId}`);
		if (thread.id !== link.threadId || thread.parent_id !== forumId || thread.guild_id !== GUILD_ID || thread.type !== 11 || thread.owner_id!==botId || thread.thread_metadata?.locked) {
			await finishFailure(db, row, "blocked", "destination_mismatch");
			return { processed: true, reason: "topic_unavailable_or_moderated" };
		}
		if (thread.thread_metadata?.archived) {
			// Unlocked archived threads are Discord's normal inactivity archive. Locked threads
			// were rejected above as moderator-managed; reopen only for the bounded update.
			if (!await taskEventIsStillPublic(db, row)) throw new Error("destination_mismatch");
			await assertLease(db, row);
			thread=await client.patch<ForumThread>(`/channels/${link.threadId}`, { archived: false });
			if(thread.thread_metadata?.archived||thread.thread_metadata?.locked)throw new Error("destination_mismatch");
			await db.prepare("UPDATE discord_entity_links SET archive_state=NULL,updated_at=unixepoch() WHERE entity_type='task' AND entity_id=? AND destination_key='tasks'").bind(row.entityId).run();
		}
		const configuredTagIds = new Set(Object.values(statusTags));
		const manualTags = (thread.applied_tags ?? []).filter((tagId) => !configuredTagIds.has(tagId));
		const stateTag = statusTags[snapshot.state];
		const desiredTags = [...new Set([...manualTags, ...(stateTag ? [stateTag] : [])])];
		if ((forum.flags! & REQUIRE_TAG_FLAG) !== 0 && !desiredTags.length) {
			await finishFailure(db, row, "blocked", "configuration");
			return { processed: true, reason: "required_status_tag_unconfigured" };
		}
		const threadUpdate: Record<string, unknown> = {};
		const desiredName = topicNameFor(row, snapshot.title);
		if (thread.name !== desiredName) threadUpdate.name = desiredName;
		if (Object.keys(statusTags).length && desiredTags.join(",") !== [...new Set(thread.applied_tags ?? [])].join(",")) threadUpdate.applied_tags = desiredTags;
		if (Object.keys(threadUpdate).length) {
			if (!await taskEventIsStillPublic(db, row)) throw new Error("destination_mismatch");
			await assertLease(db, row);
			const updated=await client.patch<ForumThread>(`/channels/${link.threadId}`, threadUpdate);
			if (threadUpdate.applied_tags && desiredTags.some((tagId)=>!updated.applied_tags?.includes(tagId))) throw new Error("invalid_response");
		}
		let starter = linkedTopic?.message ?? await client.get<ForumMessage>(`/channels/${link.threadId}/messages/${link.starterMessageId}`);
		if (starter.id !== link.starterMessageId || starter.channel_id !== link.threadId || starter.author?.id !== botId || !starterHasTaskMarker(starter,row,link.sourceActivityId)) {
			await finishFailure(db, row, "blocked", "destination_mismatch");
			return { processed: true, reason: "starter_message_unavailable_or_modified" };
		}
		if (isLegacyTopic(thread,starter,row.entityId,link.sourceActivityId)) {
			if (!await taskEventIsStillPublic(db,row)) throw new Error("destination_mismatch");
			const upgraded = await upgradeRecoveredTopic(db,client,row,snapshot,thread,starter,botId);
			thread = upgraded.thread;
			starter = upgraded.message;
		}
		if (!row.snapshotCompleted) {
			const currentRevision = Number(await db.prepare("SELECT processed_revision FROM discord_entity_links WHERE entity_type='task' AND entity_id=? AND destination_key='tasks'").bind(row.entityId).first<{processed_revision:number}>().then((x) => x?.processed_revision ?? 0));
			if (currentRevision < row.aggregateRevision) {
				if (!await taskEventIsStillPublic(db, row)) throw new Error("destination_mismatch");
				await assertLease(db, row);
				const label=taskSnapshotLabel(row),embed=taskEmbed(snapshot,row);await client.patch(`/channels/${link.threadId}/messages/${link.starterMessageId}`, { content:label, embeds: [embed], components:entityButton(row,taskPageUrl(row.entityId),"View task"), allowed_mentions: { parse: [] } });
				await markSnapshotComplete(db, row, forumId, link.threadId, link.starterMessageId);
			} else {
				await markSnapshotComplete(db, row, forumId, link.threadId, link.starterMessageId);
			}
		}
		if (row.notificationRequired && !row.notificationCompleted) {
			let sendNotification = true;
			if (row.notificationReconcileRequired) {
				const reconciled = await reconcileNotification(client, row, link.threadId, botId, context.requestCount);
				if (reconciled === "found") { await markNotificationComplete(db, row); sendNotification = false; }
				else {
					// A bounded scan cannot prove absence: messages may be removed or outside the page.
					// Preserve uncertainty and require an operator decision instead of risking a duplicate.
					await finishFailure(db, row, "blocked", "upstream_uncertain");
					return { processed: true, reason: "notification_reconciliation_inconclusive" };
				}
			}
			if (sendNotification) {
				const event = await sourceActivity(db, row);
				if (!event || !NOTIFICATION_ACTIONS.has(event.action)) {
					await finishFailure(db, row, "blocked", "destination_mismatch");
					return { processed: true, reason: "notification_event_unavailable" };
				}
				if (!await taskEventIsStillPublic(db, row)) throw new Error("destination_mismatch");
				// This conditional write is the final lease check immediately before the external POST.
				if (!row.notificationReconcileRequired) await markNotificationCheckpoint(db, row);
				const requestCountBefore = context.requestCount();
				let sent: ForumMessage;
				try {
					const presentation=notificationEmbed(row, event.action, event.details, snapshot);
					sent = await client.post<ForumMessage>(`/channels/${link.threadId}/messages`, { content:presentation.content, embeds: [presentation.embed], components:entityButton(row,presentation.taskUrl,"View task"), allowed_mentions: { parse: [] } });
				} catch (error) {
					if (error instanceof DiscordApiError && error.status === 429) {
						await finishNotificationNotSent(db, row, "rate_limited", error.retryAfterMs);
						return { processed: true, reason: "rate_limited" };
					}
					if (context.requestCount() === requestCountBefore) {
						const code = error instanceof Error && safeCodes.has(error.message) ? error.message : "upstream_uncertain";
						await finishNotificationNotSent(db, row, code);
						return { processed: true, reason: code };
					}
					throw error;
				}
				if (sent.channel_id !== link.threadId || sent.author?.id !== botId || !hasCorrelation(sent,row,"event",event.action)) throw new Error("invalid_response");
				await markNotificationComplete(db, row);
			}
		}
		if(snapshot.state==="integrated"&&!thread.thread_metadata?.archived){await assertLease(db,row);thread=await client.patch<ForumThread>(`/channels/${link.threadId}`,{archived:true});if(thread.thread_metadata?.archived!==true)throw new Error("invalid_response");await db.prepare("UPDATE discord_entity_links SET archive_state='integrated_by_bot',updated_at=unixepoch() WHERE entity_type='task' AND entity_id=? AND destination_key='tasks'").bind(row.entityId).run();}
		await finishPublished(db, row);
		return { processed: true, reason: "published" };
	} catch (error) {
		writeMayHaveBeenSent ||= writeStatus();
		if (error instanceof Error && error.message === "lease_lost") return { processed: false, reason: "lease_lost" };
		const topicWriteUncertain = creatingTopic && writeMayHaveBeenSent;
		const failure = upstreamFailure(error, topicWriteUncertain, row.reconcileRequired === 1);
		try { await finishFailure(db, row, failure.status, failure.code, { retryAfterMs: failure.retryAfterMs, reconcileRequired: failure.reconcileRequired }); } catch { /* Lease expiry enables controlled recovery. */ }
		return { processed: true, reason: failure.code };
	}
}

/**
 * Delivers up to MAX_EVENTS_PER_RUN events in one scheduled run, one at a time and in claim order.
 * It stops early when the queue is empty, when the next delivery could exceed the run's REST call,
 * D1 query or wall-time budget, or when an outcome points at a shared problem (rate limit, Discord or storage
 * failure, configuration) so a failing upstream is not hit again for every queued event.
 */
export async function processDiscordEventBatch(db: Database, env: EventEnv, options: { maxEvents?: number; restCallBudget?: number; d1QueryBudget?: number; d1QueriesAlreadyUsed?: number; wallBudgetMs?: number } = {}) {
	const maxEvents = options.maxEvents ?? MAX_EVENTS_PER_RUN, restCallBudget = options.restCallBudget ?? REST_CALL_BUDGET_PER_RUN, d1QueryBudget = options.d1QueryBudget ?? D1_QUERY_BUDGET_PER_RUN;
	const deadline = performance.now() + (options.wallBudgetMs ?? RUN_WALL_BUDGET_MS);
	const usage: DeliveryUsage = { restCalls: 0, d1Queries: options.d1QueriesAlreadyUsed ?? 0, restCallBudget };
	const countedDb = countingDatabase(db, usage);
	const results: Array<{ processed: boolean; reason: string }> = [];
	while (results.length < maxEvents && restCallBudget - usage.restCalls >= MIN_REST_CALLS_PER_DELIVERY && d1QueryBudget - usage.d1Queries >= D1_QUERIES_PER_DELIVERY && deadline - performance.now() >= DELIVERY_WALL_BUDGET_MS) {
		const result = await processOneDiscordEvent(countedDb, env, usage);
		results.push(result);
		if (!result.processed || safeCodes.has(result.reason) || result.reason.startsWith("budget_exhausted")) break;
	}
	return { results, restCalls: usage.restCalls, d1Queries: usage.d1Queries };
}

// Extend the existing scheduled reconciliation with one bounded, read-only
// observation at a time. Repairs use the existing outbox and lifecycle checkpoint.
export async function reconcileDecisionArchiveChecks(db:Database,env:EventEnv) {
  const usage:DeliveryUsage={restCalls:0,d1Queries:0};
  const counted=countingDatabase(db,usage);
  const result=()=>({restCalls:usage.restCalls,d1Queries:usage.d1Queries});
  if(env.DISCORD_EVENT_DELIVERY_ENABLED!=="true"||!env.DISCORD_BOT_TOKEN||!validSnowflake(env.DISCORD_DECISIONS_FORUM_CHANNEL_ID))return result();
  const candidate=await counted.prepare(`SELECT life.decision_id AS decisionId,life.archive_timestamp AS timestamp,
    life.verified_last_message_id AS lastMessageId,l.thread_id AS threadId,d.revision,d.conclusion,
    m.approval_history_id AS approvalId,q.id AS outboxId,q.aggregate_revision AS outboxRevision
    FROM discord_decision_topic_lifecycle life JOIN architecture_decisions d ON d.id=life.decision_id
    JOIN discord_entity_links l ON l.entity_type='decision' AND l.entity_id=d.id AND l.destination_key='discussions'
    JOIN discord_decision_approval_messages m ON m.decision_id=d.id AND m.thread_id=l.thread_id
      AND m.archive_completed=1 AND m.delivery_state='sent'
    JOIN discord_event_outbox q ON q.entity_type='decision' AND q.entity_id=d.id AND q.destination_key='discussions'
    WHERE d.visibility='public' AND d.status<>'draft' AND d.question_state='closed'
      AND life.pending_action IS NULL AND life.archive_timestamp IS NOT NULL AND l.archive_state='closed_by_bot'
      AND l.guild_id=? AND l.channel_id=? AND (life.last_archive_check_at IS NULL OR life.last_archive_check_at<=unixepoch()-86400)
      AND m.approval_revision=(SELECT MAX(x.approval_revision) FROM discord_decision_approval_messages x WHERE x.decision_id=d.id)
      AND q.aggregate_revision=(SELECT MAX(x.aggregate_revision) FROM discord_event_outbox x WHERE x.entity_type='decision' AND x.entity_id=d.id AND x.destination_key='discussions')
      AND q.status='published'
    ORDER BY life.last_archive_check_at,life.decision_id LIMIT 1`)
    .bind(GUILD_ID,env.DISCORD_DECISIONS_FORUM_CHANNEL_ID).first<{decisionId:string;timestamp:string;lastMessageId:string|null;threadId:string;revision:number;conclusion:string;approvalId:string;outboxId:string;outboxRevision:number}>();
  if(!candidate)return result();
  const client=new DiscordClient({token:env.DISCORD_BOT_TOKEN,maxRetries:0,timeoutMs:5000,fetcher:(input,init)=>{
    usage.restCalls++;
    const request=input instanceof Request?input:new Request(input,init);
    return env.discord_api?env.discord_api.fetch(request):fetch(request);
  }});
  try {
    const bot=await client.get<{id:string}>("/users/@me");
    const thread=await client.get<ForumThread>(`/channels/${candidate.threadId}`);
    if(!validDecisionThread(thread,{thread:candidate.threadId,guild:GUILD_ID,forum:env.DISCORD_DECISIONS_FORUM_CHANNEL_ID,bot:bot.id})) {
      await counted.prepare("UPDATE discord_decision_topic_lifecycle SET last_archive_check_at=unixepoch(),archive_observation='external_or_unknown' WHERE decision_id=? AND pending_action IS NULL").bind(candidate.decisionId).run();
      return result();
    }
    const same=sameDecisionArchiveInstant(thread.thread_metadata?.archive_timestamp,candidate.timestamp);
    if(thread.thread_metadata?.archived===true&&same) {
      await counted.prepare("UPDATE discord_decision_topic_lifecycle SET last_archive_check_at=unixepoch(),archive_observation='verified' WHERE decision_id=? AND pending_action IS NULL").bind(candidate.decisionId).run();
      return result();
    }
    // A changed timestamp, new message, or missing legacy baseline is ambiguous.
    // Preserve community and moderator reactivation, including silent reactivation.
    if(thread.thread_metadata?.archived!==false||!same||!candidate.lastMessageId||thread.last_message_id!==candidate.lastMessageId) {
      await counted.prepare("UPDATE discord_decision_topic_lifecycle SET last_archive_check_at=unixepoch(),archive_observation='external_or_unknown' WHERE decision_id=? AND pending_action IS NULL").bind(candidate.decisionId).run();
      return result();
    }
    const {currentDecisionApproval}=await import("./discord-decision-approvals.js");
    const approval=await currentDecisionApproval(counted,candidate.decisionId,candidate.conclusion);
    if(approval?.id!==candidate.approvalId) {
      await counted.prepare("UPDATE discord_decision_topic_lifecycle SET last_archive_check_at=unixepoch(),archive_observation='external_or_unknown' WHERE decision_id=? AND pending_action IS NULL").bind(candidate.decisionId).run();
      return result();
    }
    // Reuse the last published event. Conditional writes protect against a new
    // official revision or another worker acquiring work in the meantime.
    await counted.batch([
      counted.prepare(`UPDATE discord_event_outbox SET aggregate_revision=aggregate_revision+1,status='pending',attempts=0,
        next_attempt_at=unixepoch(),published_at=NULL,notification_required=0,snapshot_completed=0,
        notification_completed=1,notification_reconcile_required=0,reconcile_required=0,last_error_code=NULL,updated_at=unixepoch()
        WHERE id=? AND status='published' AND aggregate_revision=?
          AND EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=? AND d.visibility='public' AND d.question_state='closed' AND d.revision=?)
          AND EXISTS(SELECT 1 FROM discord_decision_topic_lifecycle l WHERE l.decision_id=? AND l.pending_action IS NULL AND l.archive_timestamp=? AND l.verified_last_message_id=?)
          AND NOT EXISTS(SELECT 1 FROM discord_event_outbox x WHERE x.entity_type='decision' AND x.entity_id=? AND x.destination_key='discussions' AND x.status NOT IN ('published','disabled'))`)
        .bind(candidate.outboxId,candidate.outboxRevision,candidate.decisionId,candidate.revision,candidate.decisionId,candidate.timestamp,candidate.lastMessageId,candidate.decisionId),
      counted.prepare(`UPDATE discord_decision_topic_lifecycle SET pending_action='archive',archive_approval_id=?,
        archive_attempt_timestamp=?,archive_attempt_last_message_id=?,last_archive_check_at=unixepoch(),
        archive_observation='external_or_unknown',updated_at=unixepoch()
        WHERE decision_id=? AND pending_action IS NULL AND EXISTS(SELECT 1 FROM discord_event_outbox q WHERE q.id=? AND q.status='pending' AND q.aggregate_revision=?)`)
        .bind(candidate.approvalId,candidate.timestamp,candidate.lastMessageId,candidate.decisionId,candidate.outboxId,candidate.outboxRevision+1)
    ]);
  } catch {
    await counted.prepare("UPDATE discord_decision_topic_lifecycle SET last_archive_check_at=unixepoch()-86100,archive_observation='unavailable' WHERE decision_id=? AND pending_action IS NULL").bind(candidate.decisionId).run();
  }
  return result();
}
