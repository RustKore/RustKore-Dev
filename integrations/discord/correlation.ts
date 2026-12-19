/** Durable Discord message correlation carried by the original footer.icon_url.
 * The public PNG is deliberately stable; only the fragment changes per message.
 */
export const DISCORD_CORRELATION_ICON = "https://rustkore.dev/brand/correlation/v1/rustkorefill-64.png";

export type Correlation = {
	kind: "publication" | "snapshot" | "event";
	entityType: "official" | "task" | "decision" | "issue" | "pull_request" | "release";
	entityId: string;
	revision: string;
	sourceId: string;
	event: string;
};
export type CorrelationRead = { state: "absent" } | { state: "invalid" } | { state: "valid"; value: Correlation };

const TYPES = new Set<Correlation["entityType"]>(["official", "task", "decision", "issue", "pull_request", "release"]);
const KINDS = new Set<Correlation["kind"]>(["publication", "snapshot", "event"]);
const ID = /^[A-Za-z0-9:_-]{1,160}$/;
const PUBLICATION_KEYS = new Set(["rules", "community_roles", "welcome", "introductions", "project_status", "announcements"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DECISION_ID = /^(?:(?:decision|question)-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|D[0-9]{2})$/i;
const UUID_COMPACT = /^[0-9a-f]{32}$/i;
const UUID_TOKEN = `(?:${UUID.source.slice(1,-1)}|${UUID_COMPACT.source.slice(1,-1)})`;
const SNOWFLAKE_PAIR = /^\d{17,20}:\d{17,20}$/;
const GITHUB_ENTITY_ID = /^\d{1,20}:\d{1,20}$/;
const EVENT_CODES: Record<Exclude<Correlation["entityType"], "official">, ReadonlySet<string>> = {
	task: new Set(["task_submitted", "submission_accepted", "submission_rejected", "task_integrated"]),
	decision: new Set(["approved", "rejected", "superseded", "applied_decision", "comment_posted"]),
	issue: new Set(["closed", "reopened"]),
	pull_request: new Set(),
	release: new Set(),
};

function validSourceId(entityType: Correlation["entityType"], sourceId: string): boolean {
	if (UUID.test(sourceId) || UUID_COMPACT.test(sourceId)) return true;
	return entityType === "task" && new RegExp(`^(?:lease-expired:${UUID_TOKEN}|reservation-release:released:${UUID_TOKEN}:${UUID_TOKEN}|task-dependency-updated:${UUID_TOKEN}:${UUID_TOKEN})$`, "i").test(sourceId);
}

function validIdentity(value: Correlation): boolean {
	if (value.kind === "publication") return value.entityType === "official" && PUBLICATION_KEYS.has(value.entityId)
		&& /^[a-f0-9]{64}$/.test(value.revision) && SNOWFLAKE_PAIR.test(value.sourceId) && value.event === "published";
	if (value.entityType === "official" || !validSourceId(value.entityType, value.sourceId)) return false;
	if (value.entityType === "task" || value.entityType === "decision") {
		if (value.entityType === "task" ? !UUID.test(value.entityId) : !DECISION_ID.test(value.entityId)) return false;
	} else if (!GITHUB_ENTITY_ID.test(value.entityId)) return false;
	if (!/^[1-9][0-9]{0,14}$/.test(value.revision)) return false;
	if (value.kind === "snapshot") return value.event === "snapshot";
	return EVENT_CODES[value.entityType].has(value.event);
}

function encode(value: string) { return encodeURIComponent(value).replaceAll(".", "%2E"); }
function decode(value: string): string | null {
	try { const decoded = decodeURIComponent(value); return encode(decoded) === value ? decoded : null; } catch { return null; }
}

export function formatCorrelation(value: Correlation): string {
	if (!KINDS.has(value.kind) || !TYPES.has(value.entityType) || !ID.test(value.entityId) || !ID.test(value.sourceId) || !/^[a-z][a-z0-9_-]{0,31}$/.test(value.event) || !validIdentity(value)) throw new Error("Invalid Discord correlation identity");
	return `rk1.${value.kind}.${value.entityType}.${encode(value.entityId)}.${value.revision}.${encode(value.sourceId)}.${value.event}`;
}

export function correlationIconUrl(value: Correlation): string {
	return `${DISCORD_CORRELATION_ICON}#${formatCorrelation(value)}`;
}

export function parseCorrelationIconUrl(raw: unknown): CorrelationRead {
	if (raw === undefined || raw === null || raw === "") return { state: "absent" };
	if (typeof raw !== "string" || raw.length > 2048) return { state: "invalid" };
	try {
		const url = new URL(raw);
		if (url.origin !== "https://rustkore.dev" || url.pathname !== "/brand/correlation/v1/rustkorefill-64.png" || url.search || url.username || url.password || !url.hash) return { state: "invalid" };
		const [version, kind, entityType, entityIdRaw, revision, sourceIdRaw, event, ...extra] = url.hash.slice(1).split(".");
		const entityId = decode(entityIdRaw ?? ""), sourceId = decode(sourceIdRaw ?? "");
		if (extra.length || version !== "rk1" || !KINDS.has(kind as Correlation["kind"]) || !TYPES.has(entityType as Correlation["entityType"]) || !entityId || !sourceId || !/^(?:[a-f0-9]{64}|[1-9][0-9]{0,14})$/.test(revision ?? "") || !/^[a-z][a-z0-9_-]{0,31}$/.test(event ?? "")) return { state: "invalid" };
		const value = { kind: kind as Correlation["kind"], entityType: entityType as Correlation["entityType"], entityId, revision: revision!, sourceId, event: event! };
		if (!ID.test(entityId) || !ID.test(sourceId) || !validIdentity(value)) return { state: "invalid" };
		return { state: "valid", value };
	} catch { return { state: "invalid" }; }
}

export function readEmbedCorrelation(embeds: Array<{ footer?: { icon_url?: unknown } }> | undefined): CorrelationRead {
	const values = (embeds ?? []).flatMap((embed) => embed.footer && Object.prototype.hasOwnProperty.call(embed.footer, "icon_url") ? [embed.footer.icon_url] : []);
	if (!values.length) return { state: "absent" };
	if (values.length !== 1) return { state: "invalid" };
	return parseCorrelationIconUrl(values[0]);
}
