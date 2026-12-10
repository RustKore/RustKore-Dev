/** Durable Discord message correlation carried by the original footer.icon_url.
 * The public PNG is deliberately stable; only the fragment changes per message.
 */
export const DISCORD_CORRELATION_ICON = "https://rustkore.dev/brand/correlation/v1/rustkorefill-64.png";

export type Correlation = {
	kind: "publication" | "snapshot" | "event";
	entityType: "official" | "task" | "decision" | "issue" | "release";
	entityId: string;
	revision: string;
	sourceId: string;
	event: string;
};
export type CorrelationRead = { state: "absent" } | { state: "invalid" } | { state: "valid"; value: Correlation };

const TYPES = new Set<Correlation["entityType"]>(["official", "task", "decision", "issue", "release"]);
const KINDS = new Set<Correlation["kind"]>(["publication", "snapshot", "event"]);
const ID = /^[A-Za-z0-9:_-]{1,160}$/;
const REVISION = /^(?:[a-f0-9]{64}|[1-9][0-9]{0,14})$/;

function encode(value: string) { return encodeURIComponent(value).replaceAll(".", "%2E"); }
function decode(value: string): string | null {
	try { const decoded = decodeURIComponent(value); return encode(decoded) === value ? decoded : null; } catch { return null; }
}

export function formatCorrelation(value: Correlation): string {
	if (!KINDS.has(value.kind) || !TYPES.has(value.entityType) || !ID.test(value.entityId) || !REVISION.test(value.revision) || !ID.test(value.sourceId) || !/^[a-z][a-z0-9_-]{0,31}$/.test(value.event)) throw new Error("Invalid Discord correlation identity");
	if (value.kind === "publication" && value.entityType !== "official" || value.kind !== "publication" && value.entityType === "official") throw new Error("Correlation kind and entity type disagree");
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
		if (extra.length || version !== "rk1" || !KINDS.has(kind as Correlation["kind"]) || !TYPES.has(entityType as Correlation["entityType"]) || !entityId || !sourceId || !REVISION.test(revision ?? "") || !/^[a-z][a-z0-9_-]{0,31}$/.test(event ?? "")) return { state: "invalid" };
		const value = { kind: kind as Correlation["kind"], entityType: entityType as Correlation["entityType"], entityId, revision: revision!, sourceId, event: event! };
		if (!ID.test(entityId) || !ID.test(sourceId) || value.kind === "publication" && value.entityType !== "official" || value.kind !== "publication" && value.entityType === "official") return { state: "invalid" };
		return { state: "valid", value };
	} catch { return { state: "invalid" }; }
}

export function readEmbedCorrelation(embeds: Array<{ footer?: { icon_url?: unknown } }> | undefined): CorrelationRead {
	const values = (embeds ?? []).flatMap((embed) => embed.footer && Object.prototype.hasOwnProperty.call(embed.footer, "icon_url") ? [embed.footer.icon_url] : []);
	if (!values.length) return { state: "absent" };
	if (values.length !== 1) return { state: "invalid" };
	return parseCorrelationIconUrl(values[0]);
}
