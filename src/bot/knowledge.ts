import index from './knowledge-index.json';
import type { BotQueryResult } from './queries';

export type KnowledgeState = 'implemented' | 'defined' | 'planned' | 'discussion' | 'unknown';
export type KnowledgeEvidence = {
	id: string;
	information: string;
	source: {
		repository: 'rustkore' | 'rustkore_dev';
		path: string;
		title: string;
		section: string | null;
		symbol?: string;
		revision: string;
		url: string;
		type: 'documentation' | 'roadmap' | 'code';
	};
	state: KnowledgeState;
	relevance: number;
	freshness: { kind: 'pinned_revision'; observedAt: string; revision: string };
	limitations: string[];
	conflicts: string[];
	trustBoundary: 'untrusted_public_source';
	executionAuthorized: false;
};

export type KnowledgeRetrieval = {
	status: 'found' | 'no_results' | 'invalid_query';
	evidence: KnowledgeEvidence[];
	metrics: { candidates: number; elapsedMs: number; excerptChars: number; d1Operations: 0; subrequests: 0 };
};
export type KnowledgeResolution =
	| { status: 'deterministic'; deterministic: BotQueryResult; retrieval: null }
	| { status: 'invalid_query'; deterministic: BotQueryResult; retrieval: KnowledgeRetrieval }
	| {
			status: 'evidence_available' | 'no_evidence';
			deterministic: BotQueryResult;
			retrieval: KnowledgeRetrieval;
	  };

type IndexEntry = {
	id: string;
	repository: 'rustkore' | 'rustkore_dev';
	path: string;
	revision: string;
	title: string;
	section: string | null;
	symbol?: string;
	sourceType: 'documentation' | 'roadmap' | 'code';
	state: KnowledgeState;
	scope: string;
	terms: string[];
	text: string;
	url: string;
	observedAt: string;
};
const MAX_QUESTION_CHARS = index.limits.maxQuestionChars;
const MAX_RESULTS = index.limits.maxResults;
const MAX_PER_SOURCE = index.limits.maxPerSource;
const MAX_EXCERPT_CHARS = index.limits.maxExcerptChars;
const MAX_TOTAL_CHARS = index.limits.maxTotalExcerptChars;
const STOP_WORDS = new Set(
	'a an and are as at be been being by could did do does doing for from had has have how i in is it its may might must of on or should the their them these this those to was were what when where which who why will with would about already include includes included works working function functions tell explain describe please rust rustkore rustkore-dev dev project repository repositories projeto projetos repositorio repositorios como qual quais que quem onde quando porque para das dos da de do e em na no nos nas um uma sobre funciona funcionar sera sera devera deverá diferenca diferença entre esta estão são'.split(
		' ',
	),
);
const SYNONYMS: Record<string, string[]> = {
	worker: ['agent'],
	workers: ['agents'],
	agent: ['worker', 'reservation'],
	agents: ['workers', 'reservation'],
	reservation: ['lease'],
	reservations: ['reservation', 'lease'],
	reserva: ['reservation', 'lease'],
	reservas: ['reservation', 'lease'],
	heartbeat: ['lease', 'reservation'],
	heartbeats: ['heartbeat', 'lease', 'reservation'],
	navegacao: ['navigation', 'movement', 'pathfinding'],
	movimento: ['movement', 'pathfinding'],
	parametros: ['parameters', 'configuration'],
	configuracao: ['configuration', 'config'],
	pathfinding: ['navigation'],
	advance: ['movement', 'arrival'],
	advances: ['movement', 'arrival'],
	advancing: ['movement', 'arrival'],
	position: ['movement', 'arrival'],
	posicao: ['position', 'movement', 'arrival'],
	confirmed: ['arrival', 'movement'],
	confirmada: ['confirmed', 'arrival', 'movement'],
	confirmado: ['confirmed', 'arrival', 'movement'],
	confirmar: ['confirmation', 'arrival', 'movement'],
	confirmation: ['arrival', 'movement'],
	server: ['movement', 'arrival'],
	routes: ['route'],
	maps: ['map'],
	correlacao: ['correlation', 'rk1'],
	rk1: ['correlation'],
	correlation: ['rk1'],
	tarefa: ['task'],
	tarefas: ['tasks', 'task'],
	estado: ['state'],
	estados: ['state'],
};

function normalize(value: string): string {
	return value
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}._/-]+/gu, ' ')
		.trim();
}

function tokens(value: string): string[] {
	return [
		...new Set(
			normalize(value)
				.split(/\s+/)
				.filter((token) => token.length > 1 && !STOP_WORDS.has(token)),
		),
	];
}

function fieldTokens(value: string): Set<string> {
	return new Set(tokens(value.replace(/[._/-]+/g, ' ')));
}

function expandedTerms(question: string): Set<string> {
	const result = new Set(tokens(question.replace(/[._/-]+/g, ' ')));
	const normalizedQuery = normalize(question);
	if (
		/(difference|diferenc|compar|versus|\bvs\b)/.test(normalizedQuery) &&
		normalizedQuery.includes('rustkore') &&
		normalizedQuery.includes('dev')
	)
		result.add('comparison');
	for (const term of result) for (const synonym of SYNONYMS[term] ?? []) result.add(normalize(synonym));
	return result;
}

function score(entry: IndexEntry, terms: Set<string>, query: string): number {
	const title = fieldTokens(`${entry.title} ${entry.section ?? ''}`);
	const path = fieldTokens(entry.path);
	const symbols = fieldTokens(`${entry.symbol ?? ''} ${entry.terms.join(' ')}`);
	const searchable = fieldTokens(entry.text);
	let points = 0;
	for (const term of terms) {
		if (title.has(term)) points += 7;
		else if (symbols.has(term)) points += 5;
		else if (path.has(term)) points += 4;
		else if (searchable.has(term)) points += 1;
	}
	const normalizedQuery = normalize(query);
	if (
		/(difference|diferenc|compar|versus|\bvs\b)/.test(normalizedQuery) &&
		normalizedQuery.includes('rustkore') &&
		normalizedQuery.includes('dev') &&
		entry.repository === 'rustkore_dev' &&
		entry.path.toLowerCase().includes('readme')
	)
		points += 8;
	if (entry.sourceType === 'code' && /implement|implemented|como funciona|how .* work|how .* function/.test(normalizedQuery)) points += 1;
	if (entry.sourceType === 'roadmap' && /planned|planejad|dever|will|should/.test(normalizedQuery)) points += 1;
	return points;
}

function topicSupported(question: string, entry: IndexEntry): boolean {
	const query = normalize(question);
	const heading = fieldTokens(`${entry.title} ${entry.section ?? ''} ${entry.symbol ?? ''} ${entry.path}`);
	const source = fieldTokens(`${entry.terms.join(' ')} ${entry.text}`);
	if (/\b(macro|macros)\b/.test(query) && !source.has('macro')) return false;
	if (/\b(editor|editors)\b/.test(query) && !source.has('editor')) return false;
	if (/\b(rk1|correlation|correlacao)\b/.test(query) && !(heading.has('rk1') || heading.has('correlation'))) return false;
	if (/\bpathfinding\b/.test(query) && !heading.has('pathfinding')) return false;
	if (/\b(movement|movimento|advance|advances|advancing|position|arrival|confirmed|confirmation|server)\b/.test(query)) {
		if (!['movement', 'arrival', 'navigation'].some((term) => heading.has(term))) return false;
	}
	if (/\b(inter-map|routes?|routing|rotas|route)\b/.test(query) && !['route', 'routes', 'portal'].some((term) => heading.has(term)))
		return false;
	if (/\b(navigation|navegacao)\b/.test(query) && !['navigation', 'pathfinding', 'movement', 'route'].some((term) => heading.has(term))) {
		return false;
	}
	if (/\b(reservation|reservations|reserva|reservas|lease|leases|heartbeat|heartbeats)\b/.test(query)) {
		if (!['reservation', 'lease', 'heartbeat', 'task'].some((term) => source.has(term))) return false;
	}
	if (/\b(configuration|configuracao|config|parameter|parameters|parametros)\b/.test(query)) {
		if (!['configuration', 'config', 'parameter', 'parameters'].some((term) => heading.has(term))) return false;
	}
	return true;
}

function isNearDuplicate(candidate: string, existing: string[]): boolean {
	const normalized = normalize(candidate).replace(/\s+/g, ' ');
	const words = new Set(tokens(normalized));
	return existing.some((text) => {
		const otherNormalized = normalize(text).replace(/\s+/g, ' ');
		if (normalized === otherNormalized) return true;
		const other = new Set(tokens(otherNormalized));
		if (!words.size || !other.size) return false;
		let shared = 0;
		for (const word of words) if (other.has(word)) shared++;
		return shared / (words.size + other.size - shared) >= 0.92;
	});
}

function excerptFor(entry: IndexEntry, terms: Set<string>): string {
	const lines = entry.text.trim().split(/\r?\n/);
	if (entry.text.length <= MAX_EXCERPT_CHARS) return entry.text.trim();
	let center = 0;
	let best = 0;
	for (let i = 0; i < lines.length; i++) {
		const line = normalize(lines[i]);
		let hits = 0;
		for (const term of terms) if (line.includes(term)) hits += term.length >= 8 ? 3 : 1;
		if (hits > best) {
			best = hits;
			center = i;
		}
	}
	let start = center;
	let end = center + 1;
	let excerpt = lines[center] ?? '';
	if (excerpt.length > MAX_EXCERPT_CHARS) excerpt = excerpt.slice(0, MAX_EXCERPT_CHARS);
	while (excerpt.length < MAX_EXCERPT_CHARS) {
		const above = start > 0 ? lines[start - 1] : null;
		const below = end < lines.length ? lines[end] : null;
		if (above === null && below === null) break;
		const pickAbove = above !== null && (below === null || start >= center - (end - center - 1));
		const next = pickAbove ? above : below!;
		if (excerpt.length + next.length + 1 > MAX_EXCERPT_CHARS) {
			if (next.length > MAX_EXCERPT_CHARS) excerpt = next.slice(0, MAX_EXCERPT_CHARS);
			break;
		}
		if (pickAbove) {
			start--;
			excerpt = `${above}\n${excerpt}`;
		} else {
			end++;
			excerpt = `${excerpt}\n${below}`;
		}
	}
	return `${start > 0 ? '…\n' : ''}${excerpt}${end < lines.length ? '\n…' : ''}`;
}

export function retrieveKnowledge(question: string): KnowledgeRetrieval {
	const start = Date.now();
	if (typeof question !== 'string' || !question.trim() || question.length > MAX_QUESTION_CHARS) {
		return {
			status: 'invalid_query',
			evidence: [],
			metrics: { candidates: 0, elapsedMs: Date.now() - start, excerptChars: 0, d1Operations: 0, subrequests: 0 },
		};
	}
	const terms = expandedTerms(question);
	if (!terms.size)
		return {
			status: 'no_results',
			evidence: [],
			metrics: { candidates: 0, elapsedMs: Date.now() - start, excerptChars: 0, d1Operations: 0, subrequests: 0 },
		};
	const ranked = (index.entries as IndexEntry[])
		.map((entry) => ({ entry, points: score(entry, terms, question) }))
		.filter((item) => item.points >= 5 && topicSupported(question, item.entry))
		.sort((a, b) => b.points - a.points || a.entry.id.localeCompare(b.entry.id));
	const evidence: KnowledgeEvidence[] = [];
	const perSource = new Map<string, number>();
	const seen: string[] = [];
	let chars = 0;
	for (const { entry, points } of ranked) {
		const sourceKey = `${entry.repository}:${entry.path}`;
		if (evidence.length >= MAX_RESULTS || (perSource.get(sourceKey) ?? 0) >= MAX_PER_SOURCE) continue;
		const information = excerptFor(entry, terms);
		if (isNearDuplicate(information, seen) || chars + information.length > MAX_TOTAL_CHARS) continue;
		seen.push(information);
		chars += information.length;
		perSource.set(sourceKey, (perSource.get(sourceKey) ?? 0) + 1);
		evidence.push({
			id: entry.id,
			information,
			source: {
				repository: entry.repository,
				path: entry.path,
				title: entry.title,
				section: entry.section,
				...(entry.symbol ? { symbol: entry.symbol } : {}),
				revision: entry.revision,
				url: entry.url,
				type: entry.sourceType,
			},
			state: entry.state,
			relevance: Math.min(1, Math.round((points / 24) * 100) / 100),
			freshness: { kind: 'pinned_revision', observedAt: entry.observedAt, revision: entry.revision },
			limitations:
				entry.repository === 'rustkore' && entry.sourceType === 'roadmap'
					? [
							'Roadmap requirement; does not establish implementation.',
							'OpenKore references identify research sources, not RustKore behavior.',
						]
					: entry.repository === 'rustkore_dev' && entry.sourceType === 'code'
						? ['Integrated source-code evidence; does not independently prove production availability.']
						: ['Pinned public repository snapshot; check the cited revision for later changes.'],
			conflicts: [],
			trustBoundary: 'untrusted_public_source',
			executionAuthorized: false,
		});
	}
	return {
		status: evidence.length ? 'found' : 'no_results',
		evidence,
		metrics: { candidates: ranked.length, elapsedMs: Date.now() - start, excerptChars: chars, d1Operations: 0, subrequests: 0 },
	};
}

/** Runs retrieval only after deterministic BOT-M2 could not give a current, exact answer. */
export function retrieveAfterDeterministic(question: string, deterministic: BotQueryResult): KnowledgeResolution {
	if (['answer', 'social', 'stale', 'unavailable', 'out_of_scope'].includes(deterministic.status))
		return { status: 'deterministic', deterministic, retrieval: null };
	const retrieval = retrieveKnowledge(question);
	if (retrieval.status === 'invalid_query') return { status: 'invalid_query', deterministic, retrieval };
	return { status: retrieval.status === 'found' ? 'evidence_available' : 'no_evidence', deterministic, retrieval };
}
