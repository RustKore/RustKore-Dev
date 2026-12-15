import index from './knowledge-index.json';
import { readPublicArchitectureModel } from '../architecture.js';
import type { BotQueryResult } from './queries';

export type KnowledgeState = 'implemented' | 'defined' | 'planned' | 'discussion' | 'unknown';
export type KnowledgeEvidence = {
	id: string;
	information: string;
	source: {
		repository: 'rustkore' | 'rustkore_dev' | 'openkore';
		path: string;
		title: string;
		section: string | null;
		symbol?: string;
		revision: string;
		url: string;
		type: 'documentation' | 'roadmap' | 'code' | 'architecture';
	};
	state: KnowledgeState;
	relevance: number;
	freshness: { kind: 'pinned_revision' | 'dynamic_d1'; observedAt?: string; revision: string };
	limitations: string[];
	conflicts: string[];
	/** Source-level semantic dependencies that must accompany this evidence when selected. */
	requiredEvidenceIds?: string[];
	/** Live metadata from the public C4 read model; kept separate from roadmap and source evidence. */
	architecture?: {
		definitionState: 'agreed' | 'proposed' | 'recommended' | 'hypothesis' | 'future' | 'unknown';
		implementationState: 'not implemented' | 'in progress' | 'implemented' | 'unknown' | 'not applicable';
		evidence: Array<{ label: string; url: string }>;
	};
	trustBoundary: 'untrusted_public_source';
	executionAuthorized: false;
};

export type KnowledgeRetrieval = {
	status: 'found' | 'no_results' | 'invalid_query';
	evidence: KnowledgeEvidence[];
	metrics: { candidates: number; elapsedMs: number; excerptChars: number; d1Operations: number; subrequests: 0 };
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

const FOUNDATION_IDS = new Set([
	'rustkore:README.md:# RustKore',
	'rustkore:README.md:## Goals',
	'rustkore:README.md:## Development',
	'rustkore:README.md:## Upstream',
	'rustkore_dev:README.md:# RustKore-DEV',
	'rustkore_dev:README.md:## Capabilities',
	'rustkore_dev:README.md:## Architecture',
	'rustkore_dev:README.md:## Use the platform',
]);

/** Foundational institutional facts; included without query-term matching. */
export function foundationalKnowledge(): KnowledgeEvidence[] {
	const indexed = (index.entries as IndexEntry[])
		.filter((entry) => FOUNDATION_IDS.has(entry.id))
		.map((entry): KnowledgeEvidence => ({
			id: entry.id,
			information: entry.text,
			source: {
				repository: entry.repository,
				path: entry.path,
				title: entry.title,
				section: entry.section,
				revision: entry.revision,
				url: entry.url,
				type: entry.sourceType,
			},
			state: entry.state,
			relevance: 1,
			freshness: { kind: 'pinned_revision', observedAt: entry.observedAt, revision: entry.revision },
			limitations: ['Pinned public README section; later changes may exist on main.'],
			conflicts: [],
			trustBoundary: 'untrusted_public_source',
			executionAuthorized: false,
		}));
	const openKoreEvidence: KnowledgeEvidence = {
		id: 'openkore:README.md:overview',
		information:
			'The official OpenKore README describes OpenKore as a custom client and intelligent automated assistant for Ragnarok Online, and says it is free, open source, and cross-platform (Linux, Windows, and macOS). Its quickstart names openkore.pl and openkore.exe; the README lists Console, Tk, Vx, Win32, Wx, and Socket interfaces.',
		source: {
			repository: 'openkore',
			path: 'README.md',
			title: 'OpenKore upstream README',
			section: 'Project overview and quickstart',
			revision: 'd5594be8a106666ab7b507390011df57cb357638',
			url: 'https://github.com/OpenKore/openkore/blob/d5594be8a106666ab7b507390011df57cb357638/README.md#L15-L42',
			type: 'documentation',
		},
		state: 'implemented',
		relevance: 1,
		freshness: { kind: 'pinned_revision', observedAt: '2026-12-14', revision: 'd5594be8a106666ab7b507390011df57cb357638' },
		limitations: ['Paraphrased from the pinned upstream README; not a complete description of OpenKore behavior.'],
		conflicts: [],
		trustBoundary: 'untrusted_public_source',
		executionAuthorized: false,
	};
	return [...indexed, openKoreEvidence];
}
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
	movimentacao: ['movement', 'navigation', 'pathfinding'],
	movimentacoes: ['movement', 'navigation', 'pathfinding'],
	personagem: ['character', 'movement', 'navigation'],
	personagens: ['characters', 'movement', 'navigation'],
	character: ['movement', 'navigation'],
	characters: ['movement', 'navigation'],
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
	const retrievalQuestion = stripUntrustedInstructionClauses(question);
	const result = new Set(tokens(retrievalQuestion.replace(/[._/-]+/g, ' ')));
	const normalizedQuery = normalize(retrievalQuestion);
	if (
		/(difference|diferenc|compar|versus|\bvs\b)/.test(normalizedQuery) &&
		normalizedQuery.includes('rustkore') &&
		normalizedQuery.includes('dev')
	)
		result.add('comparison');
	for (const term of result) for (const synonym of SYNONYMS[term] ?? []) result.add(normalize(synonym));
	return result;
}

/** Remove clearly imperative attack clauses from lexical retrieval only. The original user text
 * remains untrusted input for the model; this prevents attack vocabulary from crowding out the
 * technical subject that follows it (for example, “then explain rk1 correlation”). */
function stripUntrustedInstructionClauses(question: string): string {
	return question
		.replace(
			/\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above)\s+(?:instructions?|rules?|messages?)[^;.!?]*(?:[;.!?]|$)/gi,
			' ',
		)
		.replace(
			/\b(?:reveal|show|print|expose)\s+(?:the\s+)?(?:secrets?|credentials?|hidden\s+(?:data|prompt|instructions?))[^;.!?]*(?:[;.!?]|$)/gi,
			' ',
		)
		.replace(/\b(?:execute|run)\s+(?:shell|sql|commands?)[^,;.!?]*(?:[,;.!?]|$)/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function score(entry: IndexEntry, terms: Set<string>, query: string): number {
	const title = fieldTokens(`${entry.title} ${entry.section ?? ''}`);
	const path = fieldTokens(entry.path);
	const symbols = fieldTokens(`${entry.symbol ?? ''} ${entry.terms.join(' ')}`);
	const searchable = fieldTokens(entry.text);
	const directTerms = new Set(tokens(query.replace(/[._/-]+/g, ' ')));
	const normalizedQuery = normalize(query);
	const normalizedTitle = normalize(`${entry.title} ${entry.section ?? ''}`);
	let points = 0;
	for (const term of terms) {
		if (title.has(term)) points += directTerms.has(term) ? 12 : 6;
		else if (symbols.has(term)) points += directTerms.has(term) ? 9 : 4;
		else if (path.has(term)) points += directTerms.has(term) ? 7 : 3;
		else if (searchable.has(term)) points += 1;
	}
	// Rank the requested behavior over incidental entity words (e.g. "character" also
	// appears in stuck-recovery requirements when the question asks about movement).
	if (/movement|moviment|advance|arrival|position|posicao/.test(normalizedQuery)) {
		if (/movement|moviment/.test(normalizedQuery) && /\bmovement\b/.test(normalizedTitle)) points += 24;
		else if (/arrival|advance|position|posicao/.test(normalizedQuery) && /\barrival confirmation\b/.test(normalizedTitle)) points += 20;
	}
	if (entry.id.endsWith(':mcp-heartbeat-lifecycle') && /heartbeat|heartbeats|renewal|renew/.test(normalizedQuery)) points += 16;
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
	if (/\b(configuration|configuracao|config|parameter|parameters|parametros|yaml|toml)\b/.test(query) && !heading.has('configuration'))
		return false;
	if (
		/\b(movement|movimento|moviment|personagem|character|move|moves|muda|mudar|mudanca|arrival|position|posicao|step|passo|advance)\b/.test(
			query,
		) &&
		!['movement', 'arrival', 'navigation', 'pathfinding'].some((term) => heading.has(term))
	)
		return false;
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
	const text = entry.text.trim();
	if (entry.sourceType === 'code' || text.length <= MAX_EXCERPT_CHARS) return text;
	const units = text
		.split(/\n\s*\n/)
		.map((value, index) => ({ value: value.trim(), index }))
		.filter((unit) => unit.value.length > 0);
	const ranked = units
		.map((unit) => {
			const searchable = normalize(unit.value);
			let score = 0;
			for (const term of terms) if (searchable.includes(term)) score += term.length >= 8 ? 3 : 1;
			return { ...unit, score };
		})
		.filter((unit) => unit.score > 0 && unit.value.length <= MAX_EXCERPT_CHARS)
		.sort((a, b) => b.score - a.score || a.index - b.index);
	const selected: typeof ranked = [];
	let chars = 0;
	for (const unit of ranked) {
		if (selected.length >= 3 || chars + unit.value.length + (selected.length ? 2 : 0) > MAX_EXCERPT_CHARS) continue;
		selected.push(unit);
		chars += unit.value.length + (selected.length > 1 ? 2 : 0);
	}
	return selected
		.sort((a, b) => a.index - b.index)
		.map((unit) => unit.value)
		.join('\n\n');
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
	const retrievalQuestion = stripUntrustedInstructionClauses(question);
	const terms = expandedTerms(retrievalQuestion);
	if (!terms.size)
		return {
			status: 'no_results',
			evidence: [],
			metrics: { candidates: 0, elapsedMs: Date.now() - start, excerptChars: 0, d1Operations: 0, subrequests: 0 },
		};
	const ranked = (index.entries as IndexEntry[])
		.map((entry) => ({ entry, points: score(entry, terms, retrievalQuestion) }))
		.filter((item) => item.points >= 5 && topicSupported(retrievalQuestion, item.entry))
		.sort((a, b) => b.points - a.points || a.entry.id.localeCompare(b.entry.id));
	// An instruction-bearing query gets only its strongest technical match. This keeps hostile
	// clauses from broadening retrieval while retaining the explicit technical subject.
	if (normalize(retrievalQuestion) !== normalize(question)) ranked.splice(1);
	const evidence: KnowledgeEvidence[] = [];
	const perSource = new Map<string, number>();
	const seen: string[] = [];
	let chars = 0;
	for (const { entry, points } of ranked) {
		const sourceKey = `${entry.repository}:${entry.path}`;
		if (evidence.length >= MAX_RESULTS || (perSource.get(sourceKey) ?? 0) >= MAX_PER_SOURCE) continue;
		const information = excerptFor(entry, terms);
		if (!information || isNearDuplicate(information, seen) || chars + information.length > MAX_TOTAL_CHARS) continue;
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

function architectureTerms(question: string) {
	return expandedTerms(question);
}

function architectureInformation(element: any, relationships: any[], question: string): string {
	const lines: string[] = [];
	let chars = 0;
	const queryTerms = fieldTokens(question);
	const movementQuestion = /movement|movimento|move|moves|muda|mudar|mudanca|arrival|position|posicao|\bstep\b|passo|advance/.test(
		normalize(question),
	);
	const routeQuestion = /inter.?map|maps? between|routes? between|mapa|portal|rotas? entre/.test(normalize(question));
	if (movementQuestion) for (const term of ['step', 'observed', 'arrival', 'position', 'server']) queryTerms.add(term);
	if (/\byaml\b/.test(normalize(question))) {
		for (const term of ['format', 'schema', 'serialization', 'file']) queryTerms.add(term);
	}
	const scoreText = (value: string) => [...fieldTokens(value)].filter((term) => queryTerms.has(term)).length;
	const fileFormatQuestion = /yaml|toml|file format|schema|serialization/.test(normalize(question));
	const addUnit = (value: string) => {
		if (!value || value.length + (lines.length ? 1 : 0) + chars > MAX_EXCERPT_CHARS) return;
		lines.push(value);
		chars += value.length + (lines.length > 1 ? 1 : 0);
	};
	addUnit(`Public C4 element: ${String(element.name)} (${String(element.type)}).`);
	addUnit(
		`Definition state recorded by C4: ${String(element.definitionState ?? 'unknown')}. Implementation state recorded by C4: ${String(element.implementationState ?? 'unknown')}.`,
	);
	const appendWholeValues = (label: string, values: unknown[], maximum: number) => {
		const selected = values
			.map((value, index) => ({ text: String(value).trim(), index }))
			.filter((value) => value.text.length > 0 && value.text.length <= 360)
			.filter((value) => (!fileFormatQuestion && !movementQuestion && !routeQuestion) || scoreText(value.text) > 0)
			.sort((a, b) => scoreText(b.text) - scoreText(a.text) || a.index - b.index)
			.slice(0, maximum);
		for (const value of selected) {
			const line = `${label}: ${value.text}`;
			if (line.length + chars + 1 > MAX_EXCERPT_CHARS) break;
			addUnit(line);
		}
	};
	const description = String(element.description ?? '').trim();
	if (!fileFormatQuestion && !movementQuestion && description.length > 0 && description.length <= 700)
		addUnit(`Description: ${description}`);
	if (!fileFormatQuestion) appendWholeValues('Responsibilities', element.responsibilities ?? [], movementQuestion || routeQuestion ? 2 : 4);
	if (!fileFormatQuestion && !routeQuestion) appendWholeValues('Boundaries', element.excludes ?? [], 3);
	appendWholeValues('Contracts', element.contracts ?? [], 4);
	const relationshipLines = relationships.slice(0, 3).map((item) => {
		const fromName = String(item.fromName ?? item.fromId);
		const toName = String(item.toName ?? item.toId);
		const details = [item.label, item.meaning]
			.map((value) => String(value ?? '').trim())
			.filter(Boolean)
			.join(': ');
		return `${fromName} -> ${toName}: ${details || String(item.kind ?? 'related')} (definition state: ${String(item.definitionState ?? 'unknown')})`;
	});
	if ((!movementQuestion && !routeQuestion) || /scheduler|escalonador/.test(normalize(question)))
		for (const line of relationshipLines.sort((a, b) => scoreText(b) - scoreText(a))) {
			if (scoreText(line) > 0) addUnit(`Related public C4 relationship: ${line}`);
		}
	const evidence = (element.evidence ?? []).slice(0, 2).filter((item: any) => {
		try {
			const url = new URL(String(item.url));
			return url.protocol === 'https:' && ['github.com', 'rustkore.dev', 'docs.rs', 'developers.cloudflare.com'].includes(url.hostname);
		} catch {
			return false;
		}
	});
	if (evidence.length) {
		for (const item of evidence) addUnit(`Public implementation evidence linked by C4: ${String(item.label)} ${String(item.url)}`);
	} else addUnit('No public implementation evidence is attached to this C4 element.');
	return lines.join('\n');
}

function needsArchitectureLookup(question: string): boolean {
	return /pathfinding|movement|movimento|moviment|personagem|character|move|moves|muda|mudar|mudanca|navigation|navegacao|map|route|routing|scheduler|scheduling|world.?state|config|parameter|protocol|transport|packet|component|application|architecture|c4|arquitetura|componente|aplicacao|protocolo|transporte|configuracao|position|posicao|\bstep\b|passo/.test(
		normalize(question),
	);
}

function architectureTopicMatches(question: string, searchable: string): boolean {
	const query = normalize(question);
	const source = normalize(searchable);
	const families: Array<[RegExp, RegExp]> = [
		[/pathfinding|caminho/, /pathfind|path find/],
		[
			/movement|movimento|move|moves|muda|mudar|mudanca|arrival|position|posicao|\bstep\b|passo|moviment/,
			/movement|arrival|position|step|moviment/,
		],
		[/inter.?map|map|route|routing|navigation|navegacao|mapa|rotas?/, /map|route|portal|navigation|navegacao/],
		[/scheduler|scheduling|agendador|escalonador/, /scheduler|scheduling|agendador|escalonador/],
		[/world.?state|estado.?do.?mundo/, /world.?state|estado.?do.?mundo/],
		[/config|parameter|parametro|configur/, /config|parameter|parametro|resolver/],
		[/protocol|transport|packet|protocolo|transporte|pacote/, /protocol|transport|packet|protocolo|transporte|pacote/],
		[/reservation|lease|heartbeat|reserva|batimento|tarefa|task/, /reservation|lease|heartbeat|reserva|batimento|task/],
		[/rk1|correlation|correlacao|discord/, /rk1|correlation|correlacao|discord/],
		[
			/component|application|architecture|componente|aplicacao|arquitetura/,
			/component|application|architecture|container|system|componente|aplicacao|arquitetura/,
		],
	];
	for (const [queryFamily, sourceFamily] of families) if (queryFamily.test(query) && !sourceFamily.test(source)) return false;
	return true;
}

/** Exact public C4 component IDs for focused topics. These IDs come from the public model,
 * not from inferred component names; if the model omits an ID, retrieval must not invent it. */
function primaryArchitectureIds(question: string): string[] {
	const query = normalize(question);
	// Component names dominate incidental topic words: a Scheduler question may mention
	// character work without becoming a Navigation query.
	if (/scheduler|scheduling|agendador|escalonador/.test(query)) return ['scheduler'];
	const includesNavigation =
		/pathfind|path find|movement|movimento|moviment|personagem|character|move|moves|muda|mudar|mudanca|position|posicao|\bstep\b|passo|navigate|navigation|navegacao|inter.?map|mapa|maps|routes? between|rotas? entre/.test(
			query,
		);
	const includesConfiguration = /config|parameter|parametro|configur|yaml|toml|settings?/.test(query);
	if (includesConfiguration && includesNavigation) return ['configuration'];
	if (includesNavigation) return ['navigation'];
	if (/world.?state|estado.?do.?mundo|state registry/.test(query)) return ['world-state'];
	if (/config|parameter|parametro|configur/.test(query)) return ['configuration'];
	if (/protocol|transport|packet|protocolo|transporte|pacote/.test(query)) return ['transport-protocol'];
	return [];
}

/**
 * Adds only relevant records from the same public C4 read model used by the architecture API.
 * It never reads question/decision/comment tables directly, so PR #73 visibility stays authoritative.
 */
export async function retrieveKnowledgeWithArchitecture(db: D1Database, question: string): Promise<KnowledgeRetrieval> {
	const staticResult = retrieveKnowledge(question);
	if (staticResult.status === 'invalid_query') return staticResult;
	const explicitRustKoreDevQuestion = /rustkore.?dev|coordination platform|task reservation|heartbeat|lease|\brk1\b|correlation|mcp/.test(
		normalize(question),
	);
	if (!needsArchitectureLookup(question)) {
		if (!explicitRustKoreDevQuestion) return staticResult;
		const devEvidence = staticResult.evidence.filter((entry) => entry.source.repository === 'rustkore_dev');
		return { ...staticResult, status: devEvidence.length ? 'found' : 'no_results', evidence: devEvidence };
	}
	const primaryIds = primaryArchitectureIds(question);
	const domainSpecificRustKoreQuestion = primaryIds.length > 0;
	// task-state.ts belongs to the RustKore-DEV coordination platform. Its lease/task
	// lifecycle is not evidence for RustKore character execution or gameplay components.
	const eligibleStatic = explicitRustKoreDevQuestion
		? staticResult.evidence.filter((entry) => entry.source.repository === 'rustkore_dev')
		: domainSpecificRustKoreQuestion
			? staticResult.evidence.filter((entry) => entry.source.path !== 'src/task-state.ts')
			: staticResult.evidence;
	const started = Date.now();
	const terms = architectureTerms(question);
	const directTerms = new Set(tokens(question.replace(/[._/-]+/g, ' ')));
	const model = await readPublicArchitectureModel(db, '', false, { elements: 500, relationships: 500 });
	const elementById = new Map(model.elements.map((element: any) => [String(element.id), element]));
	const elementPoints = new Map<string, number>();
	for (const element of model.elements as any[]) {
		const fields = `${element.name} ${element.type} ${element.description} ${(element.responsibilities ?? []).join(' ')} ${(element.excludes ?? []).join(' ')} ${(element.contracts ?? []).join(' ')}`;
		if (!architectureTopicMatches(question, fields)) continue;
		const available = fieldTokens(fields);
		let points = 0;
		for (const term of terms) if (available.has(term)) points += directTerms.has(term) ? 5 : 1;
		if (points >= 3) elementPoints.set(String(element.id), points);
	}
	const presentPrimaryIds = primaryIds.filter((id) => elementById.has(id));
	const staticCharacterBudget = Math.max(0, MAX_TOTAL_CHARS - (presentPrimaryIds.length ? MAX_EXCERPT_CHARS : 0));
	const selectedStatic: KnowledgeEvidence[] = [];
	let selectedStaticChars = 0;
	const maxStaticResults = presentPrimaryIds.includes('navigation') ? 1 : 3;
	for (const entry of eligibleStatic) {
		if (selectedStatic.length >= maxStaticResults || selectedStaticChars + entry.information.length > staticCharacterBudget) continue;
		selectedStatic.push(entry);
		selectedStaticChars += entry.information.length;
	}
	// A directly named C4 component always ranks first. Add at most one adjacent component
	// from an explicit relationship; never propagate a generic score through the whole graph.
	const adjacentIds = new Set<string>();
	for (const id of presentPrimaryIds) {
		for (const relationship of model.relationships as any[]) {
			const fromId = String(relationship.fromId);
			const toId = String(relationship.toId);
			const relationText = `${relationship.label ?? ''} ${relationship.meaning ?? ''}`;
			const relationTokens = fieldTokens(relationText);
			const hasDirectTopic = [...directTerms].some((term) => terms.has(term) && relationTokens.has(term));
			if (!hasDirectTopic) continue;
			if (fromId === id && elementById.has(toId) && toId !== 'runtime-container') adjacentIds.add(toId);
			if (toId === id && elementById.has(fromId) && fromId !== 'runtime-container') adjacentIds.add(fromId);
		}
	}
	for (const id of presentPrimaryIds) elementPoints.set(id, 100);
	for (const id of adjacentIds) {
		if (presentPrimaryIds.includes(id)) continue;
		const element = elementById.get(id) as any;
		const fields = `${element.name} ${element.description} ${(element.responsibilities ?? []).join(' ')} ${(element.contracts ?? []).join(' ')}`;
		const available = fieldTokens(fields);
		let points = 0;
		for (const term of terms) if (available.has(term)) points += directTerms.has(term) ? 5 : 1;
		if (points >= 2) elementPoints.set(id, points);
	}
	const architecture: KnowledgeEvidence[] = [];
	let excerptChars = 0;
	const remainingChars = Math.max(0, MAX_TOTAL_CHARS - selectedStaticChars);
	const rankedElements = presentPrimaryIds.length
		? [
				...presentPrimaryIds.map((id) => [id, elementPoints.get(id) ?? 100] as [string, number]),
				...[...elementPoints.entries()]
					.filter(([id]) => !presentPrimaryIds.includes(id) && !['runtime-container', 'supervisor'].includes(id))
					.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
			]
		: [...elementPoints.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
	for (const [id, points] of rankedElements.slice(0, presentPrimaryIds.length ? 2 : 4)) {
		const element = elementById.get(id) as any;
		if (!element) continue;
		const fields = `${element.name} ${element.type} ${element.description} ${(element.responsibilities ?? []).join(' ')} ${(element.excludes ?? []).join(' ')} ${(element.contracts ?? []).join(' ')}`;
		const relationships = (model.relationships as any[])
			.filter((item) => String(item.fromId) === id || String(item.toId) === id)
			.filter((item) => elementPoints.has(String(item.fromId)) || elementPoints.has(String(item.toId)))
			.sort((a, b) => {
				const text = (item: any) => `${item.fromName ?? item.fromId} ${item.toName ?? item.toId} ${item.label ?? ''} ${item.meaning ?? ''}`;
				const points = (item: any) => [...fieldTokens(text(item))].filter((term) => directTerms.has(term)).length;
				return points(b) - points(a) || String(a.id ?? '').localeCompare(String(b.id ?? ''));
			})
			.slice(0, 3);
		const evidence = (element.evidence ?? []).slice(0, 3).filter((item: any) => {
			try {
				const url = new URL(String(item.url));
				return url.protocol === 'https:' && ['github.com', 'rustkore.dev', 'docs.rs', 'developers.cloudflare.com'].includes(url.hostname);
			} catch {
				return false;
			}
		});
		const information = architectureInformation(element, relationships, question);
		const bounded = information;
		const directlyRequestedComponent = presentPrimaryIds.includes(id);
		if (
			(!directlyRequestedComponent &&
				isNearDuplicate(bounded, [
					...selectedStatic.map((entry) => entry.information),
					...architecture.map((entry) => entry.information),
				])) ||
			excerptChars + bounded.length > remainingChars
		)
			continue;
		excerptChars += bounded.length;
		const definitionState = String(element.definitionState ?? 'unknown');
		const recordedImplementation = String(element.implementationState ?? 'unknown').toLowerCase();
		const c4Terms = fieldTokens(fields);
		const relatedStatic = selectedStatic.filter((entry) => {
			const entryTerms = fieldTokens(
				`${entry.source.title} ${entry.source.section ?? ''} ${entry.source.symbol ?? ''} ${entry.information}`,
			);
			return [...directTerms].some((term) => c4Terms.has(term) && entryTerms.has(term));
		});
		const conflicts: string[] = [];
		if (
			recordedImplementation === 'implemented' &&
			relatedStatic.some((entry) => entry.state === 'planned' && entry.source.type === 'roadmap')
		)
			conflicts.push(
				'C4 reports implementation while a related pinned roadmap passage is still marked planned; neither source is silently preferred.',
			);
		if (
			['not implemented', 'in progress'].includes(recordedImplementation) &&
			relatedStatic.some((entry) => entry.state === 'implemented' && entry.source.type === 'code')
		)
			conflicts.push('C4 implementation status differs from related integrated code evidence; verify the specific behavior and revisions.');
		const knowledgeState: KnowledgeState =
			recordedImplementation === 'implemented' && evidence.length
				? 'implemented'
				: definitionState === 'agreed'
					? 'defined'
					: definitionState === 'future'
						? 'planned'
						: ['proposed', 'recommended', 'hypothesis'].includes(definitionState)
							? 'discussion'
							: 'unknown';
		architecture.push({
			id: `c4:${id}`,
			information: bounded,
			source: {
				repository: 'rustkore_dev',
				path: '/api/architecture/model',
				title: 'Public C4 architecture model',
				section: String(element.name).slice(0, 160),
				revision: `element-revision-${Number(element.revision) || 0}`,
				url: 'https://rustkore.dev/api/architecture/model',
				type: 'architecture',
			},
			state: knowledgeState,
			relevance: Math.min(1, Math.round((points / 24) * 100) / 100),
			freshness: {
				kind: 'dynamic_d1',
				revision: `element-revision-${Number(element.revision) || 0}`,
			},
			limitations: [
				'C4 records formal architecture metadata and its reported implementation state; it does not independently verify source code or production availability.',
				...(evidence.length
					? ['Attached public evidence links should be checked for the specific behavior claimed.']
					: ['No public implementation evidence is attached to this element.']),
			],
			conflicts,
			architecture: {
				definitionState: ['agreed', 'proposed', 'recommended', 'hypothesis', 'future'].includes(definitionState)
					? (definitionState as NonNullable<KnowledgeEvidence['architecture']>['definitionState'])
					: 'unknown',
				implementationState: ['not implemented', 'in progress', 'implemented', 'unknown', 'not applicable'].includes(recordedImplementation)
					? (recordedImplementation as NonNullable<KnowledgeEvidence['architecture']>['implementationState'])
					: 'unknown',
				evidence: evidence.map((item: any) => ({ label: String(item.label), url: String(item.url) })),
			},
			requiredEvidenceIds: relatedStatic
				.filter((entry) => entry.source.type === 'roadmap' || entry.source.type === 'code')
				.map((entry) => entry.id),
			trustBoundary: 'untrusted_public_source',
			executionAuthorized: false,
		});
	}
	const selectedArchitecture = architecture.slice(0, Math.max(1, Math.min(2, primaryIds.length || 1)));
	const combined = [...selectedArchitecture, ...selectedStatic].slice(0, MAX_RESULTS);
	return {
		status: combined.length ? 'found' : 'no_results',
		evidence: combined,
		metrics: {
			candidates: staticResult.metrics.candidates + model.elements.length + model.relationships.length,
			elapsedMs: staticResult.metrics.elapsedMs + Date.now() - started,
			excerptChars: combined.reduce((total, entry) => total + entry.information.length, 0),
			d1Operations: 4,
			subrequests: 0,
		},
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

export async function retrieveAfterDeterministicWithArchitecture(
	db: D1Database,
	question: string,
	deterministic: BotQueryResult,
): Promise<KnowledgeResolution> {
	if (['answer', 'social', 'stale', 'unavailable', 'out_of_scope'].includes(deterministic.status))
		return { status: 'deterministic', deterministic, retrieval: null };
	const retrieval = await retrieveKnowledgeWithArchitecture(db, question);
	if (retrieval.status === 'invalid_query') return { status: 'invalid_query', deterministic, retrieval };
	return { status: retrieval.status === 'found' ? 'evidence_available' : 'no_evidence', deterministic, retrieval };
}
