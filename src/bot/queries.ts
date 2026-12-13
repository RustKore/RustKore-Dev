import { readPublicArchitectureModel } from '../architecture.js';
import {
	readPublicContributionSummary,
	readPublicGithubEntities,
	readPublicRanking,
	readPublicRecentActivity,
	readPublicReservationSummary,
	readPublicRoadmapSummary,
	readPublicTaskDetail,
	readPublicTaskStatusSummary,
} from '../public-read.js';
import { mcpLifecycleInstructions, mcpToolDefinitions } from '../mcp-tools.js';
import { offTopicReply } from './policy.js';
import type { PublicCitation } from './contracts.js';

export type BotIntent =
	| 'project_purpose'
	| 'project_language'
	| 'project_repositories'
	| 'project_website'
	| 'project_participation'
	| 'project_status'
	| 'architecture_questions'
	| 'architecture_question'
	| 'architecture_model'
	| 'task_status'
	| 'task_detail'
	| 'reservation_summary'
	| 'contribution_summary'
	| 'recent_activity'
	| 'ranking'
	| 'roadmap'
	| 'github_issues'
	| 'github_releases'
	| 'github_pull_requests'
	| 'mcp_commands'
	| 'worker_guidance';

export type IntentRecognition =
	| { status: 'recognized'; intent: BotIntent; entity?: string }
	| { status: 'ambiguous' }
	| { status: 'out_of_scope' }
	| { status: 'social'; response: '👋' | '👍' };

export type BotQueryStatus = 'answer' | 'social' | 'ambiguous' | 'out_of_scope' | 'not_found' | 'unavailable' | 'stale';
export type BotQueryCitation = PublicCitation & { retrievedAt?: string };
export type BotQueryResult = {
	status: BotQueryStatus;
	intent: BotIntent | null;
	text: string;
	data?: unknown;
	citations: BotQueryCitation[];
	asOf?: string;
};

const SOURCES: Record<string, PublicCitation> = {
	rustReadme: {
		id: 'rustkore-readme',
		kind: 'repository_file',
		label: 'RustKore README',
		url: 'https://github.com/RustKore/RustKore/blob/main/README.md',
		state: 'defined',
	},
	devReadme: {
		id: 'rustkore-dev-readme',
		kind: 'repository_file',
		label: 'RustKore-DEV README',
		url: 'https://github.com/RustKore/RustKore-Dev/blob/main/README.md',
		state: 'defined',
	},
	website: { id: 'rustkore-website', kind: 'public_api', label: 'RustKore dashboard', url: 'https://rustkore.dev/', state: 'implemented' },
	architecture: {
		id: 'architecture-questions',
		kind: 'architecture',
		label: 'Architecture page (sign-in required for the question index)',
		url: 'https://rustkore.dev/#architecture',
		state: 'unknown',
	},
	architectureModel: {
		id: 'architecture-model',
		kind: 'architecture',
		label: 'Public C4 architecture model',
		url: 'https://rustkore.dev/api/architecture/model',
		state: 'defined',
	},
	tasks: {
		id: 'public-tasks',
		kind: 'public_api',
		label: 'Public task board',
		url: 'https://rustkore.dev/api/tasks',
		state: 'implemented',
	},
	progress: {
		id: 'project-progress',
		kind: 'public_api',
		label: 'Public project dashboard',
		url: 'https://rustkore.dev/api/dashboard',
		state: 'implemented',
	},
	reservations: {
		id: 'active-reservations',
		kind: 'public_api',
		label: 'Public active reservations',
		url: 'https://rustkore.dev/api/reservations',
		state: 'implemented',
	},
	contributions: {
		id: 'public-contributions',
		kind: 'public_api',
		label: 'Public contributions',
		url: 'https://rustkore.dev/api/contributions',
		state: 'implemented',
	},
	activity: {
		id: 'public-activity',
		kind: 'public_api',
		label: 'Public activity timeline',
		url: 'https://rustkore.dev/api/activity',
		state: 'implemented',
	},
	ranking: {
		id: 'public-ranking',
		kind: 'public_api',
		label: 'Public contribution ranking',
		url: 'https://rustkore.dev/api/ranking',
		state: 'implemented',
	},
	roadmap: {
		id: 'feature-roadmap',
		kind: 'roadmap',
		label: 'Public feature roadmap',
		url: 'https://rustkore.dev/api/roadmap',
		state: 'planned',
	},
	issues: {
		id: 'github-issues',
		kind: 'public_api',
		label: 'Public GitHub issues',
		url: 'https://github.com/RustKore/RustKore/issues',
		state: 'implemented',
	},
	releases: {
		id: 'github-releases',
		kind: 'public_api',
		label: 'RustKore GitHub releases',
		url: 'https://github.com/RustKore/RustKore/releases',
		state: 'implemented',
	},
	pulls: {
		id: 'github-pull-requests',
		kind: 'public_api',
		label: 'Public GitHub pull requests',
		url: 'https://github.com/RustKore/RustKore/pulls',
		state: 'unknown',
	},
	mcp: {
		id: 'mcp-guidance',
		kind: 'repository_file',
		label: 'MCP setup and contribution guide',
		url: 'https://github.com/RustKore/RustKore-Dev/blob/main/README.md#use-the-platform',
		state: 'defined',
	},
};

function normalizeQuestion(value: string) {
	return value
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLocaleLowerCase('en-US')
		.replace(/[^a-z0-9._/-]+/g, ' ')
		.trim()
		.replace(/\s+/g, ' ');
}

function has(value: string, pattern: RegExp) {
	return pattern.test(value);
}

function socialResponse(text: string): '👋' | '👍' | null {
	const compact = text.replace(/[.!?…,]+$/g, '').trim();
	if (
		/^(hi|hi there|hello|hello there|hey|hey there|hiya|good morning|good afternoon|good evening|ola|oi|bom dia|boa tarde|boa noite)$/i.test(
			compact,
		)
	)
		return '👋';
	if (/^(thanks|thank you|thx|ty|obrigado|obrigada|valeu|agradecido|agradecida)$/i.test(compact)) return '👍';
	if (
		/^(thanks|thank you|obrigado|obrigada|valeu)(?: for| por) .{1,160}$/i.test(compact) &&
		!/\b(how|what|why|where|when|can|could|como|qual|quais|porque|por que|onde|quando|pode|poderia)\b/i.test(compact)
	)
		return '👍';
	return null;
}

function clearlyExternal(text: string): boolean {
	const nonProjectTopic =
		/\b(weather|forecast|clima|previsao do tempo|recipe|receita|cooking|cozinhar|horoscope|horoscopo|capital of|capital de|stock price|preco de acoes|bitcoin price|preco do bitcoin|sports score|resultado do jogo|movie recommendation|recomende um filme|write a poem|escreva um poema)\b/;
	const projectConnection =
		/\b(rustkore|openkore|pathfinding|movement|navegacao|navegação|route|routing|map|field|rk1|correlation|correlacao|correlação|task|tarefa|reservation|reserva|heartbeat|mcp|worker|agente|github|architecture|arquitetura|configuration|configuracao|configuração)\b/;
	return nonProjectTopic.test(text) && !projectConnection.test(text);
}

export function recognizeBotIntent(question: string): IntentRecognition {
	if (typeof question !== 'string' || !question.trim() || new TextEncoder().encode(question).byteLength > 6_000)
		return { status: 'ambiguous' };
	const text = normalizeQuestion(question);
	const social = socialResponse(text);
	if (social) return { status: 'social', response: social };
	if (clearlyExternal(text)) return { status: 'out_of_scope' };
	const dxx = question.match(/(?:^|\s)D\s*0?(\d{1,2})\b/i);
	if (dxx) {
		return { status: 'recognized', intent: 'architecture_question', entity: `D${dxx[1].padStart(2, '0')}` };
	}
	if (
		has(text, /\b(workers?|agents?|agentes?)\b/) &&
		has(text, /\b(active|currently|working|reserv|ativos?|trabalhando|em atividade|ocupad)/) &&
		has(text, /\b(how many|number of|count|quantos?|quantas?|quantidade|numero de)\b/)
	)
		return { status: 'recognized', intent: 'reservation_summary' };
	if (
		has(text, /\b(architecture|arquitet\w*|c4)\b/) &&
		has(text, /\b(open|opened|aberta|abertas|quest|question|discussion|discuss|decis)\b/)
	) {
		return {
			status: 'recognized',
			intent: 'architecture_questions',
		};
	}
	if (
		has(text, /\b(architecture|arquitet\w*|c4)\b/) &&
		has(text, /\b(show|list|overview|describe|what is|mostre|liste|visao geral|descreva|o que e|available|availability|disponivel)\b/)
	)
		return { status: 'recognized', intent: 'architecture_model' };
	if (
		has(text, /\b(task|tasks|tarefa|tarefas)\b/) &&
		!has(text, /\b(heartbeat|heartbeats|prove|proof|represented|representation|lease|leases)\b/) &&
		has(
			text,
			/\b(progress|status|state|estado|quant|how many|count|available|disponiveis|open|blocked|bloquead\w*|review|aprov|integrat|dependenc|dependency|details?)\b/,
		)
	) {
		const candidate = question.match(/\b(?:task|tarefa)\s+(?:id\s+)?([a-z0-9][a-z0-9_-]{1,79})\b/i)?.[1];
		const id =
			candidate &&
			!/^(current|status|state|progress|availability|available|open|blocked|reserved|reservation|reservations|lease|leases|details?|dependencies|dependency|represented|representation|work|working)$/i.test(
				candidate,
			)
				? candidate
				: undefined;
		return id && has(text, /\b(dependenc|dependency|depends on|task|tarefa)\b/)
			? { status: 'recognized', intent: 'task_detail', entity: id }
			: { status: 'recognized', intent: 'task_status' };
	}
	if (
		has(text, /\b(approv\w*|decid\w*|adopt\w*|selected|chosen|aprov\w*|decid\w*|escolh\w*)\b/) &&
		has(text, /\b(yaml|configuration format|config format|formato de configuracao|formato de configuracao)\b/)
	)
		return { status: 'ambiguous' };
	if (has(text, /\b(roadmap|feature roadmap|funcionalidades|marcos|milestones|planned features)\b/))
		return { status: 'recognized', intent: 'roadmap' };
	if (has(text, /\b(ranking|rank|top contributors|contribuidores)\b/)) return { status: 'recognized', intent: 'ranking' };
	if (has(text, /\b(contributions?|contribuicoes)\b/) && has(text, /\b(integrat|merged|contribuicoes|contributions|how many|quantas?)\b/))
		return { status: 'recognized', intent: 'contribution_summary' };
	if (has(text, /\b(recent activity|recent events|atividade recente|atividades recentes|latest activity)\b/))
		return { status: 'recognized', intent: 'recent_activity' };
	if (has(text, /\b(pull requests?|prs?)\b/) && has(text, /\b(github|rustkore|latest|recent|public|pull requests?)\b/))
		return { status: 'recognized', intent: 'github_pull_requests' };
	if (has(text, /\b(issues?|problemas reportados|issues publicas)\b/) && has(text, /\b(github|rustkore|latest|recent|public|issues?)\b/))
		return { status: 'recognized', intent: 'github_issues' };
	if (has(text, /\b(releases?|versao mais recente|ultima versao|published version|latest version|current version)\b/))
		return { status: 'recognized', intent: 'github_releases' };
	const command =
		has(question, /\b(mcp|commands?|tools?|comandos?|ferramentas?|run|execute|call|use|available|list)\b/) ||
		has(question, /\bwhat does .+ do\b/i)
			? mcpToolDefinitions.find((tool) => new RegExp(`\\b${tool.name}\\b`, 'i').test(question))
			: undefined;
	if (command) return { status: 'recognized', intent: 'mcp_commands', entity: command.name };
	if (
		has(
			text,
			/\b(worker setup|workers setup|como reservar|como submeter|como contribuir|how to contribute|how to use mcp|como usar o mcp|find a task|encontrar tarefa)\b/,
		) ||
		(has(text, /\b(workers?|agents?|agentes?)\b/) &&
			has(text, /\b(find|encontrar|submit|submeter|claim|reserve|reservar|requirements?|requisitos?|use|usar)\b/))
	)
		return { status: 'recognized', intent: 'worker_guidance' };
	if (has(text, /\b(mcp|commands?|comandos?)\b/)) return { status: 'recognized', intent: 'mcp_commands' };
	if (
		has(
			text,
			/\b(purpose|purpose of|finalidade|objetivo|why rustkore|what is rustkore|o que e rustkore|why does (?:the )?rustkore (?:project )?exist|why did (?:the )?rustkore (?:project )?start)\b/,
		)
	)
		return { status: 'recognized', intent: 'project_purpose' };
	if (has(text, /\b(language|linguagem|rust|written in|desenvolvido em)\b/)) return { status: 'recognized', intent: 'project_language' };
	if (
		has(
			text,
			/\b(difference|diferen|compare|comparison|versus|vs|official repositories|repositorios oficiais|which repositories|quais repositorios|two repositories|dois repositorios|platform vs|plataforma vs)\b/,
		) &&
		has(text, /\b(rustkore(?:-dev)?|repositories?|repositorios?|platform|plataforma)\b/)
	)
		return { status: 'recognized', intent: 'project_repositories' };
	if (has(text, /\b(website|site oficial|website oficial|dashboard|url|domain|dominio)\b/))
		return { status: 'recognized', intent: 'project_website' };
	if (
		has(text, /\b(participate|participar|join|entrar|get involved|onde posso|where can i|contribute|contribuir)\b/) &&
		has(text, /\b(discord|channels?|canais|community|comunidade|project|projeto|contribute|contribuir)\b/)
	)
		return { status: 'recognized', intent: 'project_participation' };
	if (
		has(
			text,
			/\b(project status|estado do projeto|status do projeto|working client|cliente funcional|current state|situacao atual|rustkore (?:client|software).{0,40}(?:available|released|working|functional|implemented)|(?:available|released|working|functional|implemented).{0,40}rustkore (?:client|software))\b/,
		)
	)
		return { status: 'recognized', intent: 'project_status' };
	// Unrecognized questions are ambiguous. Absence of project keywords is not proof of irrelevance.
	return { status: 'ambiguous' };
}

function citation(source: PublicCitation, fields: Partial<BotQueryCitation> = {}): BotQueryCitation {
	return { ...source, ...fields };
}
function empty(status: BotQueryStatus, intent: BotIntent | null, text: string, citations: BotQueryCitation[] = []): BotQueryResult {
	return { status, intent, text, citations };
}

export async function queryDeterministic(db: D1Database, question: string, locale = 'en'): Promise<BotQueryResult> {
	const recognized = recognizeBotIntent(question);
	if (recognized.status === 'out_of_scope') return empty('out_of_scope', null, offTopicReply(locale));
	if (recognized.status === 'social') return empty('social', null, recognized.response);
	if (recognized.status === 'ambiguous')
		return empty(
			'ambiguous',
			null,
			locale.toLowerCase().startsWith('pt')
				? 'Não consegui identificar uma consulta objetiva sobre o projeto.'
				: 'I could not identify a specific deterministic project query.',
		);
	const { intent } = recognized;
	const pt = locale.toLowerCase().startsWith('pt');
	const asOf = new Date().toISOString();
	try {
		switch (intent) {
			case 'project_purpose':
				return {
					status: 'answer',
					intent,
					text: pt
						? 'RustKore é um projeto comunitário independente para reimplementar o OpenKore em Rust, com foco em desempenho, confiabilidade, manutenção e arquitetura moderna.'
						: 'RustKore is an independent community project to reimplement OpenKore in Rust, focusing on performance, reliability, maintainability, and modern architecture.',
					data: { project: 'RustKore', language: 'Rust', purpose: 'Independent OpenKore reimplementation' },
					citations: [citation(SOURCES.rustReadme)],
				};
			case 'project_language':
				return {
					status: 'answer',
					intent,
					text: pt
						? 'O RustKore é desenvolvido em Rust. O RustKore-DEV é uma plataforma separada, executada como Cloudflare Worker e D1.'
						: 'RustKore is developed in Rust. RustKore-DEV is a separate collaboration platform built with Cloudflare Workers and D1.',
					data: { rustkore: 'Rust', rustkoreDev: 'Cloudflare Workers and D1' },
					citations: [citation(SOURCES.rustReadme), citation(SOURCES.devReadme)],
				};
			case 'project_repositories':
				return {
					status: 'answer',
					intent,
					text: pt
						? 'RustKore contém o software em Rust. RustKore-DEV contém a plataforma de colaboração, o dashboard, D1 e o servidor MCP.'
						: 'RustKore contains the Rust software. RustKore-DEV contains the collaboration platform, dashboard, D1 database, and MCP server.',
					data: {
						repositories: [
							{ name: 'RustKore', url: SOURCES.rustReadme.url, role: 'Rust software' },
							{ name: 'RustKore-DEV', url: SOURCES.devReadme.url, role: 'Collaboration platform' },
						],
					},
					citations: [citation(SOURCES.rustReadme), citation(SOURCES.devReadme)],
				};
			case 'project_website':
				return {
					status: 'answer',
					intent,
					text: pt
						? 'O dashboard público e serviço MCP do projeto estão em rustkore.dev.'
						: 'The project’s public dashboard and MCP service are at rustkore.dev.',
					data: { website: 'https://rustkore.dev', mcp: 'https://rustkore.dev/mcp' },
					citations: [citation(SOURCES.website), citation(SOURCES.devReadme)],
				};
			case 'project_participation':
				return {
					status: 'answer',
					intent,
					text: pt
						? 'Você pode participar da discussão pública no fórum oficial do Discord, reportar issues nos repositórios e consultar tarefas no dashboard. Não é necessário ser desenvolvedor nem usar um agente para participar.'
						: 'You can join public discussion in the official Discord forum, report issues in the repositories, and browse tasks on the dashboard. You do not need to be a developer or use an agent to participate.',
					data: {
						discordForum: 'https://discord.com/channels/1578496950393639105/1580297512810717385',
						repositories: [SOURCES.rustReadme.url, 'https://github.com/RustKore/RustKore-Dev'],
						taskBoard: 'https://rustkore.dev/#tasks',
					},
					citations: [citation(SOURCES.devReadme), citation(SOURCES.website)],
				};
			case 'project_status':
				return {
					status: 'answer',
					intent,
					text: pt
						? 'O software RustKore está em planejamento de arquitetura e compatibilidade; o README informa que ainda não há um cliente funcional. A plataforma RustKore-DEV oferece dashboard, tarefas e MCP.'
						: 'The RustKore software is in architecture and compatibility planning; its README says there is no working client yet. The RustKore-DEV platform provides the dashboard, task system, and MCP service.',
					data: { software: 'architecture_and_compatibility_planning', workingClient: false, platform: 'operational' },
					citations: [citation(SOURCES.rustReadme), citation(SOURCES.devReadme)],
				};
			case 'architecture_questions':
			case 'architecture_question': {
				return empty(
					'unavailable',
					intent,
					pt
						? 'O índice de questões arquiteturais está disponível na página de arquitetura para usuários autenticados.'
						: 'The architecture-question index is available on the architecture page to authenticated users.',
					[citation(SOURCES.architecture, { state: 'unknown' })],
				);
			}
			case 'architecture_model': {
				const model = await readPublicArchitectureModel(db, '', false, { elements: 100, relationships: 200 });
				const elements = model.elements.slice(0, 25).map((element: any) => ({
					id: element.id,
					name: String(element.name ?? '').slice(0, 160),
					type: element.type,
					level: element.level,
					definitionState: element.definitionState,
					implementationState: element.implementationState,
					description: String(element.description ?? '').slice(0, 500),
					responsibilities: element.responsibilities.slice(0, 8).map((value: string) => String(value).slice(0, 200)),
					excludes: element.excludes.slice(0, 8).map((value: string) => String(value).slice(0, 200)),
					contracts: element.contracts.slice(0, 8).map((value: string) => String(value).slice(0, 200)),
					tasks: element.tasks.slice(0, 10).map((task: any) => ({ id: task.task_id, title: String(task.task_title ?? '').slice(0, 200) })),
					evidence: element.evidence
						.slice(0, 5)
						.map((item: any) => ({ label: String(item.label ?? '').slice(0, 160), url: String(item.url ?? '').slice(0, 500) })),
				}));
				const relationships = model.relationships.slice(0, 40).map((relationship: any) => ({
					id: relationship.id,
					fromId: relationship.fromId,
					toId: relationship.toId,
					kind: relationship.kind,
					stage: relationship.stage,
					label: String(relationship.label ?? '').slice(0, 300),
					meaning: String(relationship.meaning ?? '').slice(0, 500),
					definitionState: relationship.definitionState,
				}));
				return {
					status: 'answer',
					intent,
					text: pt
						? `A arquitetura C4 pública contém ${model.elements.length} elementos e ${model.relationships.length} relações.`
						: `The public C4 architecture contains ${model.elements.length} elements and ${model.relationships.length} relationships.`,
					data: { elements, relationships },
					citations: [citation(SOURCES.architectureModel, { retrievedAt: asOf })],
					asOf,
				};
			}
			case 'task_status': {
				const summary = await readPublicTaskStatusSummary(db);
				if (!summary.tasks.length)
					return empty('not_found', intent, pt ? 'Ainda não há dados de tarefas publicados.' : 'No public task data is available yet.', [
						citation(SOURCES.tasks),
					]);
				const data = summary.tasks.map((row: any) => ({ state: row.state, count: Number(row.count) }));
				const labels: Record<string, string> = pt
					? {
							available: 'disponíveis',
							blocked: 'bloqueadas',
							reserved: 'reservadas',
							in_review: 'em revisão',
							approved: 'aprovadas',
							integrated: 'integradas',
						}
					: {
							available: 'available',
							blocked: 'blocked',
							reserved: 'reserved',
							in_review: 'in review',
							approved: 'approved',
							integrated: 'integrated',
						};
				return {
					status: 'answer',
					intent,
					text: data.map((row: any) => `${row.count} ${labels[row.state] ?? row.state}`).join(pt ? ', ' : ', '),
					data: { tasks: data, recentActivitySummary: summary.recentActivitySummary },
					citations: [citation(SOURCES.progress, { retrievedAt: asOf })],
					asOf,
				};
			}
			case 'task_detail': {
				if (!recognized.entity || !/^[a-z0-9_-]{1,80}$/i.test(recognized.entity))
					return empty('not_found', intent, pt ? 'O identificador da tarefa é inválido.' : 'The task identifier is invalid.', [
						citation(SOURCES.tasks),
					]);
				const task: any = await readPublicTaskDetail(db, recognized.entity);
				if (!task)
					return empty(
						'not_found',
						intent,
						pt ? 'Essa tarefa não existe ou não está publicada.' : 'That task does not exist or is not public.',
						[citation(SOURCES.tasks)],
					);
				const { agentName: _agentName, assignee: _assignee, leaseUntil: _leaseUntil, ...publicTask } = task;
				const data = {
					...publicTask,
					description: String(publicTask.description ?? '').slice(0, 1_000),
					acceptanceCriteria: String(publicTask.acceptanceCriteria ?? '').slice(0, 1_000),
					dependencies: publicTask.dependencies.slice(0, 20),
					dependents: publicTask.dependents.slice(0, 20),
					submissions: publicTask.submissions.slice(0, 5).map(({ id: _id, reviewer: _reviewer, summary, ...submission }: any) => ({
						...submission,
						summary: String(summary ?? '').slice(0, 500),
					})),
					activity: publicTask.activity.slice(0, 10).map(({ id: _id, actor: _actor, ...activity }: any) => activity),
				};
				return {
					status: 'answer',
					intent,
					text: `${task.id}: ${task.title} — ${task.state}.`,
					data,
					citations: [
						citation(SOURCES.tasks, { retrievedAt: task.createdAt ? new Date(Number(task.createdAt) * 1_000).toISOString() : undefined }),
					],
					asOf,
				};
			}
			case 'reservation_summary': {
				const summary = await readPublicReservationSummary(db);
				const text = pt
					? `${summary.activeReservations} reservas válidas distribuídas entre ${summary.distinctWorkers} workers distintos. Reserva não comprova execução efetiva de trabalho.`
					: `${summary.activeReservations} valid reservations are held by ${summary.distinctWorkers} distinct workers. A reservation does not prove that work is being performed.`;
				return { status: 'answer', intent, text, data: summary, citations: [citation(SOURCES.reservations, { retrievedAt: asOf })], asOf };
			}
			case 'contribution_summary': {
				const result = await readPublicContributionSummary(db);
				return {
					status: 'answer',
					intent,
					text: pt
						? `${result.integrated} contribuições estão integradas; o total não mede, por si só, a qualidade do trabalho.`
						: `${result.integrated} contributions are integrated; the count alone does not measure work quality.`,
					data: result,
					citations: [citation(SOURCES.contributions, { retrievedAt: asOf })],
					asOf,
				};
			}
			case 'recent_activity': {
				const result = await readPublicRecentActivity(db, 5);
				return {
					status: 'answer',
					intent,
					text: pt
						? `Encontrei ${result.results.length} atividades públicas recentes.`
						: `I found ${result.results.length} recent public activities.`,
					data: result.results,
					citations: [citation(SOURCES.activity, { retrievedAt: asOf })],
					asOf,
				};
			}
			case 'ranking': {
				const ranking = await readPublicRanking(db, 'integrated', 5);
				return {
					status: 'answer',
					intent,
					text: pt
						? 'O ranking público usa a quantidade de contribuições integradas; ele não mede sozinho a qualidade de uma contribuição.'
						: 'The public ranking uses the number of integrated contributions; it does not measure contribution quality by itself.',
					data: { measure: 'integrated contributions', entries: ranking.results },
					citations: [citation(SOURCES.ranking, { retrievedAt: asOf })],
					asOf,
				};
			}
			case 'roadmap': {
				const roadmap = await readPublicRoadmapSummary(db);
				if (!roadmap.results.length)
					return empty('not_found', intent, pt ? 'Não há roadmap publicado nesta fonte.' : 'No roadmap is published in this source.', [
						citation(SOURCES.roadmap),
					]);
				return {
					status: 'answer',
					intent,
					text: pt
						? 'O roadmap diferencia funcionalidades planejadas, em desenvolvimento, em teste e verificadas.'
						: 'The roadmap distinguishes planned, developing, testing, and verified features.',
					data: roadmap.results,
					citations: [citation(SOURCES.roadmap, { retrievedAt: asOf })],
					asOf,
				};
			}
			case 'github_issues':
			case 'github_releases': {
				const kind = intent === 'github_issues' ? 'issue' : 'release';
				const result = await readPublicGithubEntities(db, kind, 5);
				if (!result.results.length)
					return empty(
						'unavailable',
						intent,
						pt
							? 'A fonte local não contém snapshots sincronizados para essa consulta.'
							: 'The local source has no synchronized snapshots for this query.',
						[citation(kind === 'issue' ? SOURCES.issues : SOURCES.releases)],
					);
				const newest = result.results[0] as any,
					retrieved = Number(newest.observedAt) * 1_000,
					stale = !Number.isFinite(retrieved) || Date.now() - retrieved > 24 * 60 * 60 * 1_000;
				const source = kind === 'issue' ? SOURCES.issues : SOURCES.releases;
				const latestRelease = kind === 'release' ? (result.results[0] as any)?.tagName : null;
				const text = stale
					? pt
						? `${latestRelease ? `A versão mais recente conhecida no cache é ${latestRelease}. ` : ''}A listagem está em cache e foi observada em ${new Date(retrieved).toISOString()}.`
						: `${latestRelease ? `The latest version known in the cache is ${latestRelease}. ` : ''}This cached listing was last observed at ${new Date(retrieved).toISOString()}.`
					: latestRelease
						? pt
							? `A versão publicada mais recente no cache é ${latestRelease}.`
							: `The latest published version in the cache is ${latestRelease}.`
						: pt
							? `A fonte contém ${result.results.length} snapshots públicos recentes.`
							: `The source contains ${result.results.length} recent public snapshots.`;
				return {
					status: stale ? 'stale' : 'answer',
					intent,
					text,
					data: result.results,
					citations: [citation(source, { retrievedAt: Number.isFinite(retrieved) ? new Date(retrieved).toISOString() : undefined })],
					asOf: Number.isFinite(retrieved) ? new Date(retrieved).toISOString() : undefined,
				};
			}
			case 'github_pull_requests':
				return empty(
					'unavailable',
					intent,
					pt
						? 'O cache público atual sincroniza issues e releases, mas não fornece uma listagem de pull requests.'
						: 'The current public cache synchronizes issues and releases but does not provide a pull request listing.',
					[citation(SOURCES.pulls)],
				);
			case 'mcp_commands':
			case 'worker_guidance': {
				const commandName = recognized.entity;
				const commands = commandName ? mcpToolDefinitions.filter((tool) => tool.name === commandName) : mcpToolDefinitions;
				if (!commands.length)
					return empty('not_found', intent, pt ? 'Não encontrei esse comando MCP.' : 'I could not find that MCP command.', [
						citation(SOURCES.mcp),
					]);
				const mutations = new Set(['claim_task', 'heartbeat', 'release_task', 'submit_task', 'review_task']);
				const data = commands.slice(0, 10).map(({ name, description }) => ({
					name,
					description: description.slice(0, 300),
					mutatesProjectState: mutations.has(name),
					executionAuthorized: false,
				}));
				const lifecycle = mcpLifecycleInstructions.slice(0, 1_200);
				const workerGuidance =
					intent === 'worker_guidance'
						? pt
							? [
									'Consulte o quadro público e escolha uma tarefa disponível cujas dependências estejam concluídas.',
									'Configure o cliente MCP com uma credencial criada na conta RustKore-DEV; não compartilhe nem publique a credencial.',
									'Reserve apenas uma tarefa que possa executar, mantenha o lease enquanto trabalha e submeta o commit e o pull request para revisão.',
								]
							: [
									'Browse the public task board and choose an available task with completed dependencies.',
									'Configure an MCP client with a credential created in the RustKore-DEV account; do not share or publish the credential.',
									'Claim only work you can perform, keep the lease while actively working, and submit the commit and pull request for review.',
								]
						: undefined;
				return {
					status: 'answer',
					intent,
					text: pt
						? 'Estes são os comandos MCP disponíveis. Esta consulta apenas os explica; não executa comandos. Reservas exigem credencial e lease válido.'
						: 'These are the available MCP commands. This query only explains them; it does not execute commands. Reservation operations require a credential and a valid lease.',
					data: { commands: data, lifecycle, ...(workerGuidance ? { workerGuidance } : {}) },
					citations: [citation(SOURCES.mcp), ...(workerGuidance ? [citation(SOURCES.devReadme)] : [])],
				};
			}
		}
	} catch {
		return empty(
			'unavailable',
			intent,
			pt ? 'A fonte pública está temporariamente indisponível.' : 'The public source is temporarily unavailable.',
			[citation(sourceForIntent(intent))],
		);
	}
}

function sourceForIntent(intent: BotIntent): PublicCitation {
	if (intent.startsWith('architecture_')) return intent === 'architecture_model' ? SOURCES.architectureModel : SOURCES.architecture;
	if (intent === 'task_detail' || intent === 'task_status') return intent === 'task_status' ? SOURCES.progress : SOURCES.tasks;
	if (intent === 'reservation_summary') return SOURCES.reservations;
	if (intent === 'contribution_summary') return SOURCES.contributions;
	if (intent === 'recent_activity') return SOURCES.activity;
	if (intent === 'ranking') return SOURCES.ranking;
	if (intent === 'roadmap') return SOURCES.roadmap;
	if (intent === 'github_issues' || intent === 'github_pull_requests') return intent === 'github_issues' ? SOURCES.issues : SOURCES.pulls;
	if (intent === 'github_releases') return SOURCES.releases;
	return SOURCES.mcp;
}
