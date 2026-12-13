import type { KnowledgeEvidence } from './knowledge';

/** Small localized renderings for source units whose full excerpts do not fit Discord replies. */
export type LocalizedPresentation = {
	text: string;
	evidenceIds: string[];
	status: 'answer' | 'insufficient';
};

const HEARTBEAT_ID = 'rustkore_dev:src/index.ts:mcp-heartbeat-lifecycle';
const RK1_ID = 'rustkore_dev:integrations/discord/correlation.ts:correlation-marker-protocol';
const MOVEMENT_ID = 'rustkore:docs/feature-roadmap.json:navigation.arrival-confirmation';
const NAVIGATION_ID = 'c4:navigation';
const PATHFINDING_ID = 'rustkore:docs/feature-roadmap.json:navigation.pathfinding';

function isPortuguese(locale: string): boolean {
	return locale.toLowerCase().startsWith('pt');
}

function references(evidence: KnowledgeEvidence[], pt: boolean): string {
	return [...new Map(evidence.map((item) => [item.source.url, item])).values()]
		.map((item) => `[${item.source.repository === 'rustkore' ? 'RustKore' : 'RustKore-DEV'}: ${item.source.title}](${item.source.url})`)
		.join(' · ');
}

function sourceFooter(evidence: KnowledgeEvidence[], pt: boolean): string {
	return evidence
		.map((item) => {
			const state = pt
				? {
						implemented: 'implementado na revisão consultada',
						defined: 'definido',
						planned: 'planejado',
						discussion: 'em discussão',
						unknown: 'desconhecido',
					}[item.state]
				: {
						implemented: 'implemented in the reviewed revision',
						defined: 'defined',
						planned: 'planned',
						discussion: 'under discussion',
						unknown: 'unknown',
					}[item.state];
			const implementationLimit =
				item.state === 'implemented'
					? pt
						? '; a evidência de código não confirma disponibilidade em produção'
						: '; code evidence does not confirm production availability'
					: '';
			return `${item.source.title}: ${state} (${item.source.revision}${implementationLimit})`;
		})
		.join('\n');
}

function architectureStatus(
	value:
		| NonNullable<KnowledgeEvidence['architecture']>['definitionState']
		| NonNullable<KnowledgeEvidence['architecture']>['implementationState'],
	pt: boolean,
): string {
	const values: Record<string, [string, string]> = {
		agreed: ['acordado', 'agreed'],
		proposed: ['proposto', 'proposed'],
		recommended: ['recomendado', 'recommended'],
		hypothesis: ['hipótese', 'hypothesis'],
		future: ['futuro', 'future'],
		'not implemented': ['não implementado', 'not implemented'],
		'in progress': ['em andamento', 'in progress'],
		implemented: ['implementado', 'implemented'],
		unknown: ['desconhecido', 'unknown'],
		'not applicable': ['não se aplica', 'not applicable'],
	};
	return values[value]?.[pt ? 0 : 1] ?? value;
}

function evidenceDetails(evidence: KnowledgeEvidence[], pt: boolean): string {
	const lines: string[] = [];
	for (const item of evidence) {
		if (item.architecture) {
			lines.push(
				pt
					? `C4: definição ${architectureStatus(item.architecture.definitionState, pt)}; implementação ${architectureStatus(item.architecture.implementationState, pt)}; revisão ${item.source.revision}; ${item.architecture.evidence.length ? `${item.architecture.evidence.length} evidência(s) pública(s) vinculada(s)` : 'nenhuma evidência pública de implementação vinculada'}.`
					: `C4: definition ${architectureStatus(item.architecture.definitionState, pt)}; implementation ${architectureStatus(item.architecture.implementationState, pt)}; revision ${item.source.revision}; ${item.architecture.evidence.length ? `${item.architecture.evidence.length} public evidence link(s) attached` : 'no public implementation evidence attached'}.`,
			);
			for (const evidence of item.architecture.evidence) {
				lines.push(`${pt ? 'Evidência pública' : 'Public evidence'}: [${evidence.label}](${evidence.url})`);
			}
		}
		for (const limitation of item.limitations) lines.push(`${pt ? 'Limitação' : 'Limitation'}: ${limitation}`);
		for (const conflict of item.conflicts) lines.push(`${pt ? 'Conflito entre fontes' : 'Source conflict'}: ${conflict}`);
	}
	return lines.join('\n');
}

function localizedTail(evidence: KnowledgeEvidence[], pt: boolean): string {
	return [sourceFooter(evidence, pt), evidenceDetails(evidence, pt), references(evidence, pt)].filter(Boolean).join('\n');
}

function hasAny(value: string, terms: string[]): boolean {
	return terms.some((term) => value.includes(term));
}

/** Compose concise, backend-owned facts for the known long semantic units; never accepts model prose. */
export function composeLocalizedPresentation(
	evidence: KnowledgeEvidence[],
	locale: string,
	question: string,
): LocalizedPresentation | null {
	const pt = isPortuguese(locale);
	const normalizedQuestion = question
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase();
	const byId = new Map(evidence.map((item) => [item.id, item]));

	const heartbeat = byId.get(HEARTBEAT_ID);
	if (heartbeat && evidence.length === 1) {
		const asksAfterExpiry = hasAny(normalizedQuestion, [
			'vence',
			'venceu',
			'expir',
			'deadline',
			'expired',
			'expire',
			'after it lapses',
			'after the deadline',
		]);
		const asksProgress = hasAny(normalizedQuestion, ['progresso', 'progress', 'trabalho avanc', 'work advance']);
		const body = asksAfterExpiry
			? pt
				? 'Não. A renovação exige que os dois prazos do lease ainda estejam vigentes; lease expirado falha e não pode ser renovado.'
				: 'No. Renewal requires both lease deadlines to remain in the future; an expired lease fails and cannot be renewed.'
			: asksProgress
				? pt
					? 'O heartbeat renova o lease somente para uma tarefa reivindicada pelo mesmo agente e ID de lease, enquanto os prazos ainda estão vigentes e dentro do limiar de renovação. A extensão precisa aumentar o prazo e respeitar a vida máxima; o heartbeat não comprova progresso do trabalho.'
					: 'A heartbeat renews a lease only for a task claimed by the same agent and lease ID, while the deadlines are still live and the renewal threshold is met. The extension must increase the deadline and respect the maximum lifetime; a heartbeat does not prove work progress.'
				: pt
					? 'A renovação exige tarefa reivindicada pelo mesmo agente e ID de lease, com os dois prazos ainda vigentes. Ela só ocorre dentro do limiar (máximo entre 2× o intervalo de heartbeat e metade da duração), se ampliar o prazo e sem ultrapassar a vida máxima. Fora do limiar ou no limite, não renova; lease expirado, ausente ou de outro agente falha. O contrato recomenda heartbeat para trabalho ativo ou continuação genuína, não apenas para segurar uma vaga; ele não comprova progresso.'
					: 'Renewal requires a claimed task, the same agent and lease ID, and both deadlines still in the future. It occurs only within the threshold (the greater of twice the heartbeat interval or half the lease duration), when it extends the deadline, and without exceeding the maximum lifetime. Outside the threshold or at the cap it does not renew; an expired, missing, or foreign lease fails. The public contract reserves heartbeat for active work or genuine continuation, not merely holding a slot; it does not prove progress.';
		return {
			status: 'answer',
			evidenceIds: [heartbeat.id],
			text: `${body}\n${localizedTail([heartbeat], pt)}`,
		};
	}

	const correlation = byId.get(RK1_ID);
	if (correlation && evidence.length === 1) {
		const body = pt
			? '`Correlation` é o valor interno; `formatCorrelation` o serializa como `rk1.kind.entityType.entityId.revision.sourceId.event`, codificando entity/source IDs (inclusive pontos). `correlationIconUrl` coloca o marcador após `#` na URL estável do ícone Discord: é um fragmento, não JSON. A implementação é da integração Discord do RustKore-DEV, não uma funcionalidade de gameplay do RustKore.'
			: '`Correlation` is the internal value; `formatCorrelation` serializes it as `rk1.kind.entityType.entityId.revision.sourceId.event`, encoding entity/source IDs (including dots). `correlationIconUrl` appends the marker after `#` in the stable Discord icon URL: it is a URL fragment, not JSON. This is RustKore-DEV Discord integration code, not a RustKore gameplay feature.';
		return {
			status: 'answer',
			evidenceIds: [correlation.id],
			text: `${body}\n${localizedTail([correlation], pt)}`,
		};
	}

	const movement = byId.get(MOVEMENT_ID);
	const navigation = byId.get(NAVIGATION_ID);
	if (movement && navigation?.architecture && evidence.length === 2 && new Set([movement.id, navigation.id]).size === evidence.length) {
		const roadmapState = localizeKnowledgeState(movement.state, pt);
		const body = pt
			? `O roadmap registra como ${roadmapState} que a chegada só deve ser confirmada quando observações do servidor indicarem que a posição atual alcançou o destino ou a tolerância configurada; enviar movimento não basta.`
			: `The roadmap records as ${roadmapState} that arrival should be confirmed only when server observations show the current position reached the destination or configured tolerance; sending movement is not enough.`;
		const selected = [navigation, movement];
		return {
			status: 'answer',
			evidenceIds: selected.map((item) => item.id),
			text: `${body}\n${localizedTail(selected, pt)}`,
		};
	}

	const pathfinding = byId.get(PATHFINDING_ID);
	if (pathfinding && evidence.length === 1) {
		const body = pt
			? 'O roadmap exige um caminho legal por células transitáveis e um resultado explícito de “sem rota” quando o objetivo é inalcançável. O trecho consultado não especifica o algoritmo. Esse estado planejado não determina se existe código atual.'
			: 'The roadmap requires a legal path through walkable cells and an explicit no-route result when the goal is unreachable. The retrieved excerpt does not specify the algorithm. Its planned status does not establish whether current code exists.';
		return {
			status: 'insufficient',
			evidenceIds: [pathfinding.id],
			text: `${body}\n${localizedTail([pathfinding], pt)}`,
		};
	}

	return null;
}

function localizeKnowledgeState(state: KnowledgeEvidence['state'], pt: boolean): string {
	return pt
		? {
				implemented: 'implementado na revisão consultada',
				defined: 'definido',
				planned: 'planejado',
				discussion: 'em discussão',
				unknown: 'desconhecido',
			}[state]
		: {
				implemented: 'implemented in the reviewed revision',
				defined: 'defined',
				planned: 'planned',
				discussion: 'under discussion',
				unknown: 'unknown',
			}[state];
}

export function composePartialPresentation(evidence: KnowledgeEvidence[], locale: string): LocalizedPresentation | null {
	const pathfinding = evidence.find((item) => item.id === PATHFINDING_ID);
	return pathfinding ? composeLocalizedPresentation([pathfinding], locale, '') : null;
}
