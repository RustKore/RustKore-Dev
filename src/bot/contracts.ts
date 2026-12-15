export type BotTransport = 'discord_http' | 'discord_gateway';
export type ActorKind = 'human' | 'bot' | 'webhook';
export type ContextRelationship = 'new_message' | 'reply_to_bot' | 'reply_to_project_message' | 'linked_project_artifact' | 'unknown';
export type PublicSourceKind = 'repository_file' | 'public_api' | 'roadmap' | 'architecture' | 'discord_correlation';

export type PublicCitation = {
	id: string;
	kind: PublicSourceKind;
	label: string;
	url: string;
	state?: 'implemented' | 'defined' | 'planned' | 'discussion' | 'unknown' | 'upstream_implemented' | 'upstream_unreviewed';
};

/** Created by a future transport adapter after channel, thread and reference authorization. */
export type AuthorizedContext = {
	visibility: 'public_project';
	serverId: string;
	channelId: string;
	conversationId: string;
	relationship: ContextRelationship;
	references: PublicCitation[];
};

export type RawBotRequest = {
	requestId: string;
	transport: BotTransport;
	serverId: string;
	channelId: string;
	actorId: string;
	actorKind: ActorKind;
	text: string;
	locale?: string;
	addressed: boolean;
};

export type BotRequest = Omit<RawBotRequest, 'text' | 'actorId'> & {
	text: string;
	context: AuthorizedContext;
	actorKey: string;
	requestKey: string;
};

export type RequestValidationError =
	| 'invalid_shape'
	| 'invalid_identifier'
	| 'invalid_transport'
	| 'invalid_actor'
	| 'unauthorized_context'
	| 'context_mismatch'
	| 'empty_text'
	| 'text_too_large'
	| 'invalid_locale';

export type RequestValidation = { ok: true; value: BotRequest } | { ok: false; error: RequestValidationError };

const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const SNOWFLAKE = /^\d{17,20}$/;
const LOCALE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const MAX_TEXT_BYTES = 6_000;
const MAX_REFERENCES = 12;
const RAW_KEYS = new Set(['requestId', 'transport', 'serverId', 'channelId', 'actorId', 'actorKind', 'text', 'locale', 'addressed']);
const PUBLIC_SOURCE_KINDS = new Set<PublicSourceKind>(['repository_file', 'public_api', 'roadmap', 'architecture', 'discord_correlation']);
const KNOWLEDGE_STATES = new Set([
	'implemented',
	'defined',
	'planned',
	'discussion',
	'unknown',
	'upstream_implemented',
	'upstream_unreviewed',
]);
const PUBLIC_HOSTS = new Set([
	'github.com',
	'raw.githubusercontent.com',
	'rustkore.dev',
	'docs.rs',
	'developers.cloudflare.com',
	'discord.com',
]);

function validPublicContext(context: AuthorizedContext): boolean {
	if (
		context.visibility !== 'public_project' ||
		!SNOWFLAKE.test(context.serverId) ||
		!SNOWFLAKE.test(context.channelId) ||
		!SNOWFLAKE.test(context.conversationId) ||
		!['new_message', 'reply_to_bot', 'reply_to_project_message', 'linked_project_artifact', 'unknown'].includes(context.relationship) ||
		!Array.isArray(context.references) ||
		context.references.length > MAX_REFERENCES
	)
		return false;
	return context.references.every((reference) => {
		if (
			!reference ||
			typeof reference.id !== 'string' ||
			!ID.test(reference.id) ||
			!PUBLIC_SOURCE_KINDS.has(reference.kind) ||
			typeof reference.label !== 'string' ||
			reference.label.length > 160 ||
			typeof reference.url !== 'string' ||
			reference.url.length > 2_000 ||
			(reference.state !== undefined && !KNOWLEDGE_STATES.has(reference.state))
		)
			return false;
		try {
			const url = new URL(reference.url);
			return url.protocol === 'https:' && PUBLIC_HOSTS.has(url.hostname) && !url.username && !url.password;
		} catch {
			return false;
		}
	});
}

export async function deriveLedgerKey(secret: string, purpose: 'request' | 'actor', value: string): Promise<string> {
	if (secret.length < 32 || !ID.test(value)) throw new TypeError('BOT ledger key material is unavailable');
	const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	const signature = new Uint8Array(
		await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`rustkore-bot-v1\0${purpose}\0${value}`)),
	);
	return [...signature].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Normalize untrusted transport input only after the adapter has produced a public, allowlisted context.
 * Raw message text and Discord identifiers are never written to the ledger or metrics.
 */
export async function normalizeRequest(
	input: unknown,
	context: AuthorizedContext | null,
	ledgerSecret: string,
): Promise<RequestValidation> {
	if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'invalid_shape' };
	const raw = input as Record<string, unknown>;
	if (Object.keys(raw).some((key) => !RAW_KEYS.has(key))) return { ok: false, error: 'invalid_shape' };
	if (
		typeof raw.requestId !== 'string' ||
		typeof raw.serverId !== 'string' ||
		typeof raw.channelId !== 'string' ||
		typeof raw.actorId !== 'string'
	)
		return { ok: false, error: 'invalid_identifier' };
	if (!SNOWFLAKE.test(raw.requestId) || !SNOWFLAKE.test(raw.serverId) || !SNOWFLAKE.test(raw.channelId) || !SNOWFLAKE.test(raw.actorId))
		return { ok: false, error: 'invalid_identifier' };
	if (raw.transport !== 'discord_http' && raw.transport !== 'discord_gateway') return { ok: false, error: 'invalid_transport' };
	if (raw.actorKind !== 'human' && raw.actorKind !== 'bot' && raw.actorKind !== 'webhook') return { ok: false, error: 'invalid_actor' };
	if (typeof raw.addressed !== 'boolean') return { ok: false, error: 'invalid_shape' };
	if (!context || !validPublicContext(context)) return { ok: false, error: 'unauthorized_context' };
	if (context.serverId !== raw.serverId || context.channelId !== raw.channelId || !SNOWFLAKE.test(context.conversationId))
		return { ok: false, error: 'context_mismatch' };
	if (raw.actorKind !== 'human') return { ok: false, error: 'invalid_actor' };
	if (typeof raw.text !== 'string' || !raw.text.trim()) return { ok: false, error: 'empty_text' };
	if (new TextEncoder().encode(raw.text).byteLength > MAX_TEXT_BYTES) return { ok: false, error: 'text_too_large' };
	if (raw.locale !== undefined && (typeof raw.locale !== 'string' || !LOCALE.test(raw.locale)))
		return { ok: false, error: 'invalid_locale' };
	let actorKey: string, requestKey: string;
	try {
		[actorKey, requestKey] = await Promise.all([
			deriveLedgerKey(ledgerSecret, 'actor', raw.actorId),
			deriveLedgerKey(ledgerSecret, 'request', raw.requestId),
		]);
	} catch {
		return { ok: false, error: 'invalid_identifier' };
	}
	return {
		ok: true,
		value: {
			requestId: raw.requestId,
			transport: raw.transport,
			serverId: raw.serverId,
			channelId: raw.channelId,
			actorKind: 'human',
			text: raw.text,
			locale: (raw.locale as string | undefined) ?? 'en',
			addressed: raw.addressed,
			context,
			actorKey,
			requestKey,
		},
	};
}
