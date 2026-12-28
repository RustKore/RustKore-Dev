// Localized text for maintainer-authored task content (title, module, description,
// acceptance criteria, release reasons).
//
// Source of truth: the English task fields stored in D1 (tasks.title, module,
// description, acceptance_criteria). That data is never changed here.
// Reviewed pt-BR text lives in `catalog` below, keyed by the exact English string.
// A translation applies only while the stored source matches its key exactly, so
// an edited English source shows English until its pt-BR entry is reviewed again.
//
// Rules:
// - No machine translation at render time.
// - User-authored text (submission summaries, reviewer comments, activity, names,
//   handles, commit SHAs, PR titles) is never passed through this module.
// - Identifiers, SHAs, paths, URLs and symbols must appear unchanged in the pt-BR
//   text. scripts/check-task-translations.mjs and scripts/task-i18n.test.mjs enforce it.
// - Admin edit forms keep the English source values.
(() => {
	const catalog = {
		title: {
			'F01 — Upstream architecture inventory': 'F01 — Inventário da arquitetura upstream',
			'F04 — Baseline and verification strategy': 'F04 — Linha de base e estratégia de verificação',
			'F03 — Compatibility inventory': 'F03 — Inventário de compatibilidade',
			'F02 — License and attribution inventory': 'F02 — Inventário de licença e atribuição',
			'F06 — Minimal Rust workspace and CI': 'F06 — Workspace Rust mínimo e CI',
			'F05 — Architecture contract': 'F05 — Contrato de arquitetura',
		},
		module: {
			'Phase 0 — Foundation': 'Fase 0 — Fundação',
			Foundation: 'Fundação',
		},
		description: {
			'Map the upstream entry points, AI/task lifecycle, networking, fields, routing, configuration, plugins and native XS routines. Identify cross-module dependencies and source paths. Use the official OpenKore repository’s moving master reference (https://github.com/OpenKore/openkore/tree/master), not a permanently pinned commit. For every investigation, record the full commit SHA actually inspected and observation date with the source paths and symbols. Distinguish confirmed facts from proposed changes.':
				'Mapear os pontos de entrada upstream, o ciclo de vida de IA e tarefas, rede, campos, roteamento, configuração, plugins e rotinas XS nativas. Identificar dependências entre módulos e caminhos de código-fonte. Usar a referência móvel master do repositório oficial do OpenKore (https://github.com/OpenKore/openkore/tree/master), e não um commit fixo. Em cada investigação, registrar o SHA completo do commit inspecionado e a data de observação, com os caminhos e símbolos. Separar fatos confirmados de mudanças propostas.',
			'Define repeatable workloads and metrics for navigation, event processing, the AI loop, CPU, memory and latency. Include correctness and fixture provenance; do not fabricate measurements.':
				'Definir cargas de trabalho e métricas repetíveis para navegação, processamento de eventos, o loop de IA, CPU, memória e latência. Incluir correção e proveniência dos fixtures; não fabricar medições.',
			'Inventory control, table and field formats, commands, protocol variants and plugin expectations. Categorize behavior as required, later, unsupported or unknown, and identify representative legal fixtures.':
				'Inventariar formatos de control, tabelas e campos, comandos, variantes de protocolo e expectativas de plugins. Classificar o comportamento como obrigatório, posterior, não suportado ou desconhecido, e identificar fixtures legais representativos.',
			'Document upstream GPL v2 and third-party terms. Propose a compatible project license and attribution policy before adapting code. Flag data and assets with uncertain redistribution rights.':
				'Documentar os termos da GPL v2 upstream e de terceiros. Propor uma licença compatível para o projeto e uma política de atribuição antes de adaptar código. Sinalizar dados e recursos com direitos de redistribuição incertos.',
			'Build a minimal Rust workspace and headless binary with version/help. Add formatting, Clippy and tests in CI on Linux, Windows and macOS. Make no placeholder gameplay claims.':
				'Construir um workspace Rust mínimo e um binário headless com version/help. Adicionar formatação, Clippy e testes no CI em Linux, Windows e macOS. Não fazer afirmações provisórias sobre gameplay.',
			'Write a reviewed architecture decision record defining state ownership, event ordering, task lifecycle, data boundaries, public APIs, error handling, dependency strategy and milestones. Include interfaces needed for parallel work.':
				'Escrever um registro de decisão arquitetural revisado que defina posse de estado, ordenação de eventos, ciclo de vida de tarefas, limites de dados, APIs públicas, tratamento de erros, estratégia de dependências e marcos. Incluir as interfaces necessárias para trabalho paralelo.',
		},
		acceptanceCriteria: {
			'Map entry points, AI/task lifecycle, networking, fields, routing, config, plugins and native XS routines; identify cross-module dependencies and source paths. For each investigation deliverable, name the official repository and branch, record the exact full SHA analyzed at that time and observation date, and cite source paths/symbols. Distinguish facts from proposals; treat master as a moving reference and do not freeze the project to an old commit.':
				'Mapear pontos de entrada, ciclo de vida de IA/tarefas, rede, campos, roteamento, configuração, plugins e rotinas XS nativas; identificar dependências entre módulos e caminhos de código-fonte. Para cada entrega de investigação, nomear o repositório e a branch oficiais, registrar o SHA completo exato analisado naquele momento e a data de observação, e citar caminhos e símbolos. Separar fatos de propostas; tratar master como referência móvel e não congelar o projeto em um commit antigo.',
			'Define repeatable workload and metrics for navigation, event processing, AI loop, CPU, memory and latency; include correctness and fixture provenance, with no fabricated measurements.':
				'Definir carga de trabalho e métricas repetíveis para navegação, processamento de eventos, loop de IA, CPU, memória e latência; incluir correção e proveniência dos fixtures, sem medições fabricadas.',
			'List control/table/field formats, commands, protocol variants and plugin expectations; categorize required, later, unsupported and unknown behavior. Identify representative legal fixtures.':
				'Listar formatos de control/tabela/campo, comandos, variantes de protocolo e expectativas de plugins; classificar comportamentos obrigatórios, posteriores, não suportados e desconhecidos. Identificar fixtures legais representativos.',
			'Document upstream GPL v2 and third-party terms; propose compatible project license and attribution policy before adapting code. Flag data/assets with uncertain redistribution rights.':
				'Documentar os termos da GPL v2 upstream e de terceiros; propor licença compatível e política de atribuição antes de adaptar código. Sinalizar dados/recursos com direitos de redistribuição incertos.',
			'Buildable workspace and headless binary with version/help; formatting, Clippy and tests in CI on Linux, Windows and macOS; no placeholder gameplay claims.':
				'Workspace compilável e binário headless com version/help; formatação, Clippy e testes no CI em Linux, Windows e macOS; sem afirmações provisórias sobre gameplay.',
			'Reviewed ADR defining state ownership, event ordering, task lifecycle, data boundaries, public APIs, error handling, dependency strategy and milestones. Include interfaces needed for parallel work.':
				'ADR revisado que defina posse de estado, ordenação de eventos, ciclo de vida de tarefas, limites de dados, APIs públicas, tratamento de erros, estratégia de dependências e marcos. Incluir as interfaces necessárias para trabalho paralelo.',
		},
		releaseReason: {},
	};

	// Source text already written in pt-BR: reviewed as-is, so the output equals the source.
	const portugueseSources = [
		['title', 'I01 — Stack e runtime: spike isolado'],
		['module', 'Foundation'],
		[
			'description',
			'Sem produção; spike privado/legal ou dados sintéticos; ausência de licença não autoriza reutilização. Não bloquear por D08/D09 ainda abertos.\nEvidence for D08:runtime-baseline, D09:session-topology, D10:bounded-runtime, D28:initial-targets, D30:engineering-contracts',
		],
		[
			'acceptanceCriteria',
			'Socket, timer, cancelamento e saturação\nDuas sessões isoladas\nComparar alternativas pertinentes com custo e portabilidade\nRecomendar toolchain/dependências e matriz de CI',
		],
		['title', 'I02 — Segurança, credenciais e recursos'],
		[
			'description',
			'Sem coletar credenciais reais; arquitetura local, não mudar autorização da plataforma.\nEvidence for D36:security-baseline, D25:secret-storage',
		],
		[
			'acceptanceCriteria',
			'Modelo de confiança\nPermissões e proteção de segredos\nCenários negativos e recomendação de persistência mínima',
		],
		['title', 'I03 — Perfil autorizado e protocolo inicial'],
		[
			'description',
			'Inspeção documental/sintética até autorizar material e ambiente. Sem sessão externa.\nEvidence for D11:initial-profile, D46:initial-codec, D59:framing-login, D12:reconnect-lifecycle',
		],
		[
			'acceptanceCriteria',
			'Identificar revisão/config efetivas\nFixtures autorizadas e matriz de mensagens\nTransições/erros e reconexão\nRecomendar codec e perfil inicial',
		],
		['title', 'Padronização institucional das instruções para agentes'],
		['module', 'Governança'],
		[
			'description',
			'Padronizar AGENTS.md de RustKore e RustKore-Dev com normas institucionais comuns e responsabilidades técnicas próprias. Preservar instruções válidas, verificar descoberta Codex e Claude Code e compatibilidade com a Definition of Done do MCP. Não alterar o MCP sem incompatibilidade concreta. Sem merge ou deploy.',
		],
		[
			'acceptanceCriteria',
			'Instruções consistentes e permanentes nos dois repositórios, referências válidas, descoberta documentada e testada quando possível, relatório de validação e PRs independentes.',
		],
	];
	for (const [field, text] of portugueseSources) catalog[field][text] = text;

	const own = (table, value) => Object.prototype.hasOwnProperty.call(table, value);

	function translate(field, value, locale = 'en') {
		if (locale !== 'pt-BR' || typeof value !== 'string') return value;
		const table = catalog[field];
		return table && own(table, value) ? table[value] : value;
	}

	// Tokens that must survive translation unchanged.
	const TOKEN_PATTERNS = [
		/https?:\/\/[^\s)`]+/g,
		/`[^`]+`/g,
		/\b[0-9a-f]{7,40}\b/g,
		/\b[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\/[A-Za-z0-9_.-]*\.[A-Za-z0-9]+\b/g,
		/\b[A-Z]{1,3}\d{2,3}\b/g,
		/\b[A-Za-z_][A-Za-z0-9_]*_[A-Za-z0-9_]+\b/g,
		/\b[a-z]+[A-Z][A-Za-z0-9]*\b/g,
	];

	function technicalTokens(text) {
		const tokens = new Set();
		for (const pattern of TOKEN_PATTERNS) for (const match of text.matchAll(pattern)) tokens.add(match[0]);
		return [...tokens];
	}

	// Returns the list of technical tokens from `source` missing in `translated`.
	function missingTokens(source, translated) {
		return technicalTokens(source).filter((token) => !translated.includes(token));
	}

	const api = { catalog, translate, technicalTokens, missingTokens };
	globalThis.RustKoreTaskI18n = api;
})();
