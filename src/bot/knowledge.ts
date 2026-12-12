import index from './knowledge-index.json';
import { readPublicArchitectureModel } from '../architecture.js';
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
		type: 'documentation' | 'roadmap' | 'code' | 'architecture';
	};
	state: KnowledgeState;
	relevance: number;
	freshness: { kind: 'pinned_revision' | 'dynamic_d1'; observedAt: string; revision: string };
	limitations: string[];
	conflicts: string[];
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

function architectureTerms(question: string) {
	return expandedTerms(question);
}

function needsArchitectureLookup(question: string): boolean {
	return /pathfinding|movement|movimento|navigation|navegacao|map|route|routing|scheduler|scheduling|world.?state|config|parameter|protocol|transport|packet|component|application|architecture|c4|arquitetura|componente|aplicacao|protocolo|transporte|configuracao/.test(
		normalize(question),
	);
}

function architectureTopicMatches(question: string, searchable: string): boolean {
	const query = normalize(question);
	const source = normalize(searchable);
	const families: Array<[RegExp, RegExp]> = [
		[/pathfinding|caminho/, /pathfind|path find/],
		[/movement|movimento|arrival|position|moviment/, /movement|arrival|position|moviment/],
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
	const includesNavigation =
		/pathfind|path find|movement|movimento|navigate|navigation|navegacao|inter.?map|mapa|maps|routes? between|rotas? entre/.test(query);
	const includesConfiguration = /config|parameter|parametro|configur|yaml|toml|settings?/.test(query);
	if (includesConfiguration && includesNavigation) return ['configuration', 'navigation'];
	if (includesNavigation) return ['navigation'];
	if (/scheduler|scheduling|agendador|escalonador/.test(query)) return ['scheduler'];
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
	const explicitRustKoreDevQuestion = /rustkore.?dev|coordination platform|task reservation|heartbeat|lease/.test(normalize(question));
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
	const selectedStatic = eligibleStatic.slice(0, 3);
	const selectedStaticChars = selectedStatic.reduce((total, entry) => total + entry.information.length, 0);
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
			.slice(0, 4);
		const evidence = (element.evidence ?? []).slice(0, 3).filter((item: any) => {
			try {
				const url = new URL(String(item.url));
				return url.protocol === 'https:' && ['github.com', 'rustkore.dev', 'docs.rs', 'developers.cloudflare.com'].includes(url.hostname);
			} catch {
				return false;
			}
		});
		const workLinks = (element.tasks ?? [])
			.slice(0, 3)
			.map(
				(item: any) =>
					`${String(item.task_title ?? item.title ?? item.task_id).slice(0, 140)} (${String(item.task_id ?? item.id ?? '').slice(0, 80)})`,
			);
		const information = [
			`Public C4 element: ${String(element.name).slice(0, 160)} (${String(element.type).slice(0, 80)}).`,
			`Definition state recorded by C4: ${String(element.definitionState ?? 'unknown')}. Implementation state recorded by C4: ${String(element.implementationState ?? 'unknown')}.`,
			`Description: ${String(element.description ?? '').slice(0, 350)}`,
			`Responsibilities: ${(element.responsibilities ?? [])
				.slice(0, 5)
				.map((value: unknown) => String(value).slice(0, 160))
				.join('; ')}`,
			`Boundaries: ${(element.excludes ?? [])
				.slice(0, 4)
				.map((value: unknown) => String(value).slice(0, 140))
				.join('; ')}`,
			`Contracts: ${(element.contracts ?? [])
				.slice(0, 5)
				.map((value: unknown) => String(value).slice(0, 160))
				.join('; ')}`,
			relationships.length
				? `Related C4 flows: ${relationships.map((item) => `${item.fromId} -> ${item.toId}: ${String(item.label ?? item.kind).slice(0, 120)} (${String(item.definitionState ?? 'unknown')})`).join('; ')}`
				: '',
			workLinks.length ? `Public task links: ${workLinks.join('; ')}` : '',
			evidence.length
				? `Public implementation evidence recorded in C4: ${evidence.map((item: any) => `${String(item.label).slice(0, 100)} ${String(item.url).slice(0, 250)}`).join('; ')}`
				: 'No public implementation evidence is attached to this C4 element.',
		]
			.filter(Boolean)
			.join('\n');
		const bounded = information.slice(0, MAX_EXCERPT_CHARS);
		if (
			isNearDuplicate(bounded, [...selectedStatic.map((entry) => entry.information), ...architecture.map((entry) => entry.information)]) ||
			excerptChars + bounded.length > remainingChars
		)
			continue;
		excerptChars += bounded.length;
		const definitionState = String(element.definitionState ?? 'unknown');
		const recordedImplementation = String(element.implementationState ?? 'unknown').toLowerCase();
		const c4Terms = fieldTokens(fields);
		const relatedStatic = eligibleStatic.filter((entry) => {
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
				observedAt: new Date().toISOString(),
				revision: `element-revision-${Number(element.revision) || 0}`,
			},
			limitations: [
				'C4 records formal architecture metadata and its reported implementation state; it does not independently verify source code or production availability.',
				...(evidence.length
					? ['Attached public evidence links should be checked for the specific behavior claimed.']
					: ['No public implementation evidence is attached to this element.']),
			],
			conflicts,
			trustBoundary: 'untrusted_public_source',
			executionAuthorized: false,
		});
	}
	const selectedArchitecture = architecture.slice(0, 2);
	const roadmapFirst = /\b(planned|planning|should|expected|roadmap|planejad|planejamento|deveria|previsto)\b/.test(normalize(question));
	const combined = roadmapFirst
		? [...selectedStatic, ...selectedArchitecture].slice(0, MAX_RESULTS)
		: [...selectedArchitecture, ...selectedStatic].slice(0, MAX_RESULTS);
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
