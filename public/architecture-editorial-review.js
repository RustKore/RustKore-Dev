const panel = document.getElementById('editorial-review-panel');
const list = document.getElementById('editorial-review-list');
const detail = document.getElementById('editorial-review-detail');
const statusLine = document.getElementById('editorial-review-status');
const selectedIds = new Set();
let items = [];
let selectedKey = '';
let permissions = { maintain: false, review: false };
let queueCounts = {};
let generation = 0;
let pendingOperation = null;
let confirmationSnapshot = [];
let statusState = null;

const copy = {
	en: {
		reviewEyebrow: 'EDITORIAL / REVIEW QUEUE',
		reviewTitle: 'Consolidated editorial review',
		reviewDescription:
			'Review bilingual source text and its English Discord copy. Editorial approval never approves or closes an architectural decision.',
		close: 'Close',
		filterSearch: 'Find a proposal',
		searchPlaceholder: 'Dxx, title or text',
		filterState: 'Review state',
		allStates: 'All states',
		filterType: 'Change type',
		allChanges: 'All changes',
		officialRecord: 'Official record',
		discordCopy: 'Discord copy',
		recordAndCopy: 'Record and Discord copy',
		allHorizons: 'All horizons',
		filterDivergence: 'Divergence',
		any: 'Any',
		hasConflict: 'Has conflict',
		noConflict: 'No conflict detected',
		filterPublication: 'Publication',
		allPublicationStates: 'All publication states',
		notQueued: 'Not queued',
		failedOrBlocked: 'Failed or blocked',
		noMatches: 'No proposals match these filters.',
		countsAriaLabel: 'Editorial review counts',
		reviewListAriaLabel: 'Editorial proposals',
		openOfficial: 'Open official record',
		openDiscordTopic: 'Open existing Discord topic',
		missingDiscordTopic: 'No validated topic URL is associated with this record yet.',
		publishedAlternatives: 'Published alternatives',
		evidenceHeading: 'Evidence',
		rationaleHeading: 'Rationale',
		editBeforeReview: 'Edit the proposal before review',
		fieldTitle: 'Title',
		fieldQuestion: 'Question',
		fieldDiscussion: 'Context and discussion',
		fieldConclusion: 'Conclusion',
		failedMessage: 'The editorial queue could not be loaded.',
		statusPending: 'Pending',
		statusProcessing: 'Processing',
		statusUncertain: 'Uncertain',
		statusNotQueued: 'Not queued',
		statusDisabled: 'Disabled',
		statusFailed: 'Failed',
		statusBlocked: 'Blocked',
		actionApproved: 'Approved',
		actionRejected: 'Rejected',
		actionChangesRequested: 'Changes requested',
		actionApplied: 'Applied',
		actionProposalUpdated: 'Proposal updated',
		actionImported: 'Imported',
		changeOfficialRecord: 'official record',
		changeDiscordCopy: 'Discord copy',
		alternativeInstructions: 'Keep one line for each source alternative; leave a line empty to omit it.',
		serverError: 'The operation could not be completed. Refresh the queue and check for conflicts.',
		alternativeMappingError: 'The proposed alternatives no longer map unambiguously to the source alternatives.',
		officialSourceChangedError: 'The official title or question changed after the semantic pack was prepared.',
		loading: 'Loading proposals…',
		loadError: 'The editorial queue could not be loaded.',
		retry: 'Retry',
		total: 'Proposals',
		pending: 'Pending',
		approved: 'Approved',
		rejected: 'Rejected',
		stale: 'Out of date',
		applied: 'Applied',
		published: 'Published',
		publicationPending: 'Publication pending',
		publicationFailed: 'Publication failed',
		import: 'Import prepared public package',
		refresh: 'Refresh',
		empty: 'No editorial proposals are available yet.',
		select: 'Select a proposal to compare its source and publication copy.',
		officialPt: 'Official record · Portuguese (Brazil)',
		officialEn: 'Official record · English',
		discord: 'Discord publication · English',
		current: 'Current',
		proposed: 'Proposed',
		unchanged: 'Unchanged',
		humanReview: 'Human editorial review',
		automatedApproval: 'Automated editorial approval',
		legacyReview: 'Editorial review method not recorded',
		semanticReady: 'Grounded semantic assessment · eligible for authorized editorial approval',
		semanticNeedsHuman: 'Grounded semantic assessment · human judgment required',
		semanticConflict: 'Grounded semantic assessment · source or proposal conflict',
		validationOnly: 'Automated validation only · proposal still pending',
		automatedRequiresHuman: 'Automated validation · human review required',
		automatedConflict: 'Automated validation conflict · proposal still pending',
		noEnglish: 'No reviewed English source version is stored yet.',
		pendingLabel: 'Pending review',
		approvedLabel: 'Editorially approved',
		rejectedLabel: 'Rejected',
		changesLabel: 'Changes requested',
		staleLabel: 'Out of date',
		appliedLabel: 'Applied; publishing',
		publishedLabel: 'Published',
		failedLabel: 'Publication failed',
		importReference: 'Reference for importing the prepared package',
		importConfirm: 'Import the prepared public-only package as pending proposals? This will not approve or apply content.',
		importSuccess: 'Public proposal package imported. Nothing was approved or applied.',
		importConflict: 'The package could not be imported safely.',
		importConflictCount: 'The package import was incomplete: {count}/53 proposals imported.',
		selection: '{count} selected',
		approve: 'Approve selected',
		reject: 'Reject selected',
		requestChanges: 'Request changes',
		apply: 'Apply approved',
		clear: 'Clear selection',
		confirmTitle: 'Confirm editorial operation',
		selectedSummary: 'Selected proposals',
		authReference: 'Authorization reference',
		rationale: 'Review note or rationale',
		confirm: 'Confirm',
		cancel: 'Cancel',
		confirmApprove:
			'The selected English copies and bilingual record text will be recorded as editorially reviewed. No decision unit, contract, question state or visibility will be approved or changed.',
		confirmReject:
			'The selected proposals will be rejected with the review rationale. Official records and Discord posts will remain unchanged.',
		confirmChanges: 'The selected proposals will be marked for correction. Official records and Discord posts will remain unchanged.',
		confirmApply:
			'The approved proposals will update the official bilingual record and its approved Discord copy. Existing topics and replies are preserved. Publication is queued through the current outbox.',
		saveDraft: 'Save proposal',
		saved: 'Proposal saved and returned to pending review.',
		saveRationale: 'Why this editorial proposal changed',
		sourcePtTitle: 'Portuguese title',
		sourcePtProblem: 'Portuguese question',
		sourceEnTitle: 'English title',
		sourceEnProblem: 'English question',
		discordTitle: 'Discord title',
		discordQuestion: 'Discord question',
		discordDiscussion: 'Context and discussion',
		discordConclusion: 'Official conclusion, if recorded',
		alternatives: 'English alternatives (one per line, in source order)',
		evidence: 'Evidence links (one per line)',
		horizon: 'Implementation horizon',
		units: 'Formal units',
		changeRationale: 'Editorial rationale',
		state: 'Review',
		publication: 'Publication',
		sourceRevision: 'Source revision',
		preparedBy: 'Prepared as',
		importedBy: 'Imported by authenticated account',
		reviewedBy: 'Reviewed by',
		notRecorded: 'Not recorded',
		currentOutbox: 'Latest outbox state',
		conflict: 'This proposal conflicts with the current source. Reconcile it before approval.',
		approveOne: 'Approve proposal',
		rejectOne: 'Reject proposal',
		requestOne: 'Request changes',
		noOperation: 'No proposal was changed.',
		success: 'Operation completed.',
		errors: 'Some selected proposals conflicted or failed; inspect each result above.',
		remove: 'Remove',
		include: 'Include',
		pendingImport: 'No imported package. Import the reviewed public package to start.',
		openReview: 'Open editorial review',
		closeReview: 'Close editorial review',
		history: 'Review history',
		noHistory: 'No review actions recorded.',
		auditActor: 'Authenticated account',
		auditOrigin: 'Provenance',
		originPackage: 'Versioned package declaration',
		originSession: 'Authenticated session; initiating person or tool was not independently attested',
		originOperation: 'Authenticated review or application operation',
		originSystem: 'System operation',
		legacyProvenance: 'Provenance was not recorded at the time of this historical event.',
		importSummary:
			'Import the prepared 53-question public package as pending proposals. This does not approve, apply, or publish any content.',
	},
	'pt-BR': {
		reviewEyebrow: 'EDITORIAL / FILA DE REVISÃO',
		reviewTitle: 'Revisão editorial consolidada',
		reviewDescription:
			'Revise os textos bilíngues da fonte e a cópia em inglês para o Discord. A aprovação editorial não aprova nem encerra uma decisão arquitetural.',
		close: 'Fechar',
		filterSearch: 'Buscar proposta',
		searchPlaceholder: 'Dxx, título ou texto',
		filterState: 'Estado da revisão',
		allStates: 'Todos os estados',
		filterType: 'Tipo de alteração',
		allChanges: 'Todas as alterações',
		officialRecord: 'Registro oficial',
		discordCopy: 'Cópia do Discord',
		recordAndCopy: 'Registro e cópia do Discord',
		allHorizons: 'Todos os horizontes',
		filterDivergence: 'Divergência',
		any: 'Qualquer',
		hasConflict: 'Com conflito',
		noConflict: 'Nenhum conflito identificado',
		filterPublication: 'Publicação',
		allPublicationStates: 'Todos os estados de publicação',
		notQueued: 'Não enfileirada',
		failedOrBlocked: 'Falhou ou bloqueada',
		noMatches: 'Nenhuma proposta corresponde aos filtros.',
		countsAriaLabel: 'Contagens da revisão editorial',
		reviewListAriaLabel: 'Propostas editoriais',
		openOfficial: 'Abrir registro oficial',
		openDiscordTopic: 'Abrir tópico existente no Discord',
		missingDiscordTopic: 'Este registro ainda não possui um link de tópico validado.',
		publishedAlternatives: 'Alternativas publicadas',
		evidenceHeading: 'Evidências',
		rationaleHeading: 'Justificativa',
		editBeforeReview: 'Editar a proposta antes da revisão',
		fieldTitle: 'Título',
		fieldQuestion: 'Questão',
		fieldDiscussion: 'Contexto e discussão',
		fieldConclusion: 'Conclusão',
		failedMessage: 'Não foi possível carregar a fila editorial.',
		statusPending: 'Pendente',
		statusProcessing: 'Em processamento',
		statusUncertain: 'Incerto',
		statusNotQueued: 'Não enfileirado',
		statusDisabled: 'Desativado',
		statusFailed: 'Falhou',
		statusBlocked: 'Bloqueado',
		actionApproved: 'Aprovada',
		actionRejected: 'Rejeitada',
		actionChangesRequested: 'Correções solicitadas',
		actionApplied: 'Aplicada',
		actionProposalUpdated: 'Proposta atualizada',
		actionImported: 'Importada',
		changeOfficialRecord: 'registro oficial',
		changeDiscordCopy: 'cópia do Discord',
		alternativeInstructions: 'Mantenha uma linha por alternativa de origem; deixe vazia a alternativa a omitir.',
		serverError: 'Não foi possível concluir a operação. Atualize a fila e verifique os conflitos.',
		alternativeMappingError: 'As alternativas propostas não correspondem de forma inequívoca às alternativas da fonte.',
		officialSourceChangedError: 'O título ou a questão oficial mudou após a preparação do pacote semântico.',
		loading: 'Carregando propostas…',
		loadError: 'Não foi possível carregar a fila editorial.',
		retry: 'Tentar novamente',
		total: 'Propostas',
		pending: 'Pendentes',
		approved: 'Aprovadas',
		rejected: 'Rejeitadas',
		stale: 'Desatualizadas',
		applied: 'Aplicadas',
		published: 'Publicadas',
		publicationPending: 'Publicação pendente',
		publicationFailed: 'Falha de publicação',
		import: 'Importar pacote público preparado',
		refresh: 'Atualizar',
		empty: 'Nenhuma proposta editorial disponível.',
		select: 'Selecione uma proposta para comparar a fonte e a publicação.',
		officialPt: 'Registro oficial · Português (Brasil)',
		officialEn: 'Registro oficial · Inglês',
		discord: 'Publicação no Discord · Inglês',
		current: 'Atual',
		proposed: 'Proposto',
		unchanged: 'Sem alteração',
		humanReview: 'Revisão editorial humana',
		automatedApproval: 'Aprovação editorial automatizada',
		legacyReview: 'Método da revisão editorial não registrado',
		semanticReady: 'Avaliação semântica fundamentada · elegível para aprovação editorial autorizada',
		semanticNeedsHuman: 'Avaliação semântica fundamentada · requer julgamento humano',
		semanticConflict: 'Avaliação semântica fundamentada · conflito na fonte ou proposta',
		validationOnly: 'Validação automatizada · proposta ainda pendente',
		automatedRequiresHuman: 'Validação automatizada · revisão humana necessária',
		automatedConflict: 'Conflito na validação automatizada · proposta ainda pendente',
		noEnglish: 'Ainda não há uma versão oficial revisada em inglês armazenada.',
		pendingLabel: 'Aguardando revisão',
		approvedLabel: 'Aprovada editorialmente',
		rejectedLabel: 'Rejeitada',
		changesLabel: 'Correções solicitadas',
		staleLabel: 'Desatualizada',
		appliedLabel: 'Aplicada; publicando',
		publishedLabel: 'Publicada',
		failedLabel: 'Falha de publicação',
		importReference: 'Referência da autorização para importar o pacote',
		importConfirm: 'Importar o pacote preparado, somente com propostas públicas? Nenhum conteúdo será aprovado ou aplicado.',
		importSuccess: 'Pacote público importado como propostas pendentes. Nada foi aprovado ou aplicado.',
		importConflict: 'Não foi possível importar o pacote com segurança.',
		importConflictCount: 'A importação do pacote ficou incompleta: {count}/53 propostas importadas.',
		selection: '{count} selecionadas',
		approve: 'Aprovar selecionadas',
		reject: 'Rejeitar',
		requestChanges: 'Solicitar correções',
		apply: 'Aplicar aprovadas',
		clear: 'Limpar seleção',
		confirmTitle: 'Confirmar operação editorial',
		selectedSummary: 'Propostas selecionadas',
		authReference: 'Referência da autorização',
		rationale: 'Observação ou justificativa da revisão',
		confirm: 'Confirmar',
		cancel: 'Cancelar',
		confirmApprove:
			'As cópias em inglês e os textos bilíngues selecionados serão registrados como revisados editorialmente. Nenhuma unidade, contrato, estado ou visibilidade de decisão será aprovado ou alterado.',
		confirmReject:
			'As propostas selecionadas serão rejeitadas com a justificativa. Registros oficiais e tópicos do Discord permanecerão inalterados.',
		confirmChanges:
			'As propostas selecionadas serão marcadas para correção. Registros oficiais e tópicos do Discord permanecerão inalterados.',
		confirmApply:
			'As propostas aprovadas atualizarão os registros oficiais bilíngues e suas cópias aprovadas do Discord. Tópicos e respostas existentes serão preservados. A publicação será enfileirada na outbox atual.',
		saveDraft: 'Salvar proposta',
		saved: 'Proposta salva e devolvida à revisão pendente.',
		saveRationale: 'Motivo da alteração editorial',
		sourcePtTitle: 'Título em português',
		sourcePtProblem: 'Questão em português',
		sourceEnTitle: 'Título em inglês',
		sourceEnProblem: 'Questão em inglês',
		discordTitle: 'Título no Discord',
		discordQuestion: 'Questão no Discord',
		discordDiscussion: 'Contexto e discussão',
		discordConclusion: 'Conclusão oficial, se registrada',
		alternatives: 'Alternativas em inglês (uma por linha, na ordem da fonte)',
		evidence: 'Links de evidência (um por linha)',
		horizon: 'Horizonte de implementação',
		units: 'Unidades formais',
		changeRationale: 'Justificativa editorial',
		state: 'Revisão',
		publication: 'Publicação',
		sourceRevision: 'Revisão da fonte',
		preparedBy: 'Preparada como',
		importedBy: 'Importada pela conta autenticada',
		reviewedBy: 'Revisada por',
		notRecorded: 'Não registrado',
		currentOutbox: 'Estado mais recente da outbox',
		conflict: 'Esta proposta diverge da fonte atual. Reconcilie antes de aprovar.',
		approveOne: 'Aprovar proposta',
		rejectOne: 'Rejeitar proposta',
		requestOne: 'Solicitar correções',
		noOperation: 'Nenhuma proposta foi alterada.',
		success: 'Operação concluída.',
		errors: 'Algumas propostas selecionadas tiveram conflito ou falha; confira cada resultado acima.',
		remove: 'Remover',
		include: 'Incluir',
		pendingImport: 'Ainda não há pacote importado. Importe o pacote público revisado para começar.',
		openReview: 'Abrir revisão editorial',
		closeReview: 'Fechar revisão editorial',
		history: 'Histórico de revisão',
		noHistory: 'Nenhuma ação de revisão registrada.',
		auditActor: 'Conta autenticada',
		auditOrigin: 'Proveniência',
		originPackage: 'Declaração do pacote versionado',
		originSession: 'Sessão autenticada; a pessoa ou ferramenta iniciadora não foi atestada independentemente',
		originOperation: 'Operação autenticada de revisão ou aplicação',
		originSystem: 'Operação do sistema',
		legacyProvenance: 'A proveniência não foi registrada no momento deste evento histórico.',
		importSummary:
			'Importar o pacote público preparado de 53 questões como propostas pendentes. Isso não aprova, aplica nem publica conteúdo.',
	},
};

const locale = () => (window.RustKoreI18n?.locale === 'pt-BR' ? 'pt-BR' : 'en');
const t = (key, values = {}) =>
	String(copy[locale()][key] ?? copy.en[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
function renderChrome() {
	document.querySelectorAll('[data-editorial-i18n]').forEach((node) => {
		node.textContent = t(node.dataset.editorialI18n);
	});
	document.querySelectorAll('[data-editorial-placeholder]').forEach((node) => {
		node.setAttribute('placeholder', t(node.dataset.editorialPlaceholder));
	});
	document.getElementById('editorial-review-counts')?.setAttribute('aria-label', t('countsAriaLabel'));
	list?.setAttribute('aria-label', t('reviewListAriaLabel'));
	if (launchButton) launchButton.textContent = t('openReview');
}
function localizedOperationalError(value) {
	if (value === 'The proposed alternatives no longer map unambiguously to the source alternatives.') return t('alternativeMappingError');
	if (value === 'The official title or question changed after the semantic pack was prepared.') return t('officialSourceChangedError');
	return t('serverError');
}
function localizedRequestError(error, fallback = 'serverError') {
	return error?.status === 409 ? t('conflict') : t(fallback);
}
const outboxLabel = (state) => {
	const key = {
		pending: 'statusPending',
		processing: 'statusProcessing',
		uncertain: 'statusUncertain',
		not_queued: 'statusNotQueued',
		disabled: 'statusDisabled',
		failed: 'statusFailed',
		blocked: 'statusBlocked',
		published: 'publishedLabel',
	}[state];
	return key ? t(key) : state || t('notRecorded');
};
const actionLabel = (action) => {
	const key = {
		approved: 'actionApproved',
		rejected: 'actionRejected',
		changes_requested: 'actionChangesRequested',
		applied: 'actionApplied',
		proposal_updated: 'actionProposalUpdated',
		imported: 'actionImported',
	}[action];
	return key ? t(key) : action;
};
const el = (tag, className, value) => {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (value !== undefined && value !== null) node.textContent = String(value);
	return node;
};
const keyOf = (item) => `${item.batchId}:${item.decisionId}`;
const stateLabel = (state) =>
	({
		pending: 'pendingLabel',
		approved: 'approvedLabel',
		rejected: 'rejectedLabel',
		changes_requested: 'changesLabel',
		stale: 'staleLabel',
		applied: 'appliedLabel',
		publication_pending: 'appliedLabel',
		published: 'publishedLabel',
		failed: 'failedLabel',
	})[state] ?? 'pendingLabel';
const setStatus = (message, kind = '') => {
	statusLine.textContent = message;
	statusLine.dataset.kind = kind;
	const key = Object.entries(copy[locale()]).find(([, value]) => value === message)?.[0] ?? null;
	statusState = message ? { message, kind, key } : null;
};
const safeText = (value) => (typeof value === 'string' && value ? value : '');
const displayTitle = (item) => safeText(item.officialRecordProposed?.[locale() === 'pt-BR' ? 'ptBR' : 'en']?.title) || item.title;

function appendSafeMarkdown(target, value) {
	const source = String(value ?? '');
	const token = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;
	let offset = 0;
	for (const match of source.matchAll(token)) {
		const index = match.index ?? 0;
		if (index > offset) target.append(document.createTextNode(source.slice(offset, index)));
		const node = document.createElement(match[1] ? 'strong' : 'code');
		node.textContent = match[1] ?? match[2];
		target.append(node);
		offset = index + match[0].length;
	}
	if (offset < source.length) target.append(document.createTextNode(source.slice(offset)));
}

async function api(path, method = 'GET', body) {
	const options = { method, credentials: 'same-origin', headers: { accept: 'application/json' } };
	if (body !== undefined) options.body = JSON.stringify(body);
	const session = method === 'GET' ? null : await window.RustKoreUI.getSession({ refresh: true });
	const result = await window.RustKoreUI.request(
		path,
		options,
		session ? { csrfToken: session.csrfToken ?? '', csrfHeader: 'x-csrf-token' } : undefined,
	);
	return result;
}

function countCard(label, value) {
	const card = el('div', 'editorial-review-count');
	card.append(el('strong', '', window.RustKoreI18n.number(value ?? 0)), el('span', '', label));
	return card;
}

function renderCounts(counts) {
	const target = document.getElementById('editorial-review-counts');
	target.replaceChildren(
		countCard(t('total'), counts.total),
		countCard(t('pending'), counts.pending),
		countCard(t('approved'), counts.approved),
		countCard(t('rejected'), counts.rejected),
		countCard(t('stale'), counts.stale),
		countCard(t('applied'), counts.applied),
		countCard(t('published'), counts.published),
		countCard(t('publicationPending'), counts.publicationPending),
		countCard(t('publicationFailed'), counts.publicationFailed),
	);
}

function updateHorizonFilter() {
	const select = document.getElementById('editorial-review-horizon'),
		previous = select.value;
	select.replaceChildren(new Option(t('allHorizons'), ''));
	const horizons = [...new Set(items.map((item) => item.horizon || (locale() === 'pt-BR' ? 'Não atribuído' : 'Not assigned')))].sort();
	for (const horizon of horizons) select.append(new Option(horizon, horizon));
	if (horizons.includes(previous)) select.value = previous;
}

function hasSourceChanges(item) {
	const current = item.officialRecordCurrent,
		proposed = item.officialRecordProposed;
	return (
		safeText(proposed?.ptBR?.title) !== safeText(current?.ptBR?.title) ||
		safeText(proposed?.ptBR?.problem) !== safeText(current?.ptBR?.problem) ||
		safeText(proposed?.en?.title) !== safeText(current?.en?.title) ||
		safeText(proposed?.en?.problem) !== safeText(current?.en?.problem)
	);
}

function publicationFilter(item) {
	const value = document.getElementById('editorial-review-publication').value;
	if (!value) return true;
	if (value === 'not_queued') return item.latestOutboxState === 'not_queued';
	if (value === 'published') return item.latestOutboxState === 'published';
	if (value === 'failed') return ['failed', 'blocked', 'disabled'].includes(item.latestOutboxState);
	return ['pending', 'processing', 'uncertain'].includes(item.latestOutboxState);
}

function visibleItems() {
	const query = document.getElementById('editorial-review-search').value.trim().toLocaleLowerCase();
	const state = document.getElementById('editorial-review-state').value;
	const type = document.getElementById('editorial-review-type').value;
	const horizon = document.getElementById('editorial-review-horizon').value;
	const divergence = document.getElementById('editorial-review-divergence').value;
	return items.filter((item) => {
		const sourceChanges = hasSourceChanges(item),
			discordChanges = JSON.stringify(item.discordCopyCurrent) !== JSON.stringify(item.discordCopyProposed);
		if (state && item.reviewState !== state) return false;
		if (
			(type === 'source' && !sourceChanges) ||
			(type === 'discord' && !discordChanges) ||
			(type === 'both' && !(sourceChanges && discordChanges))
		)
			return false;
		if (horizon && item.horizon !== horizon) return false;
		if ((divergence === 'yes' && !item.stale && !item.lastError) || (divergence === 'no' && (item.stale || item.lastError))) return false;
		if (!publicationFilter(item)) return false;
		const indexed =
			`${item.canonicalId} ${item.title} ${item.officialRecordProposed?.ptBR?.title ?? ''} ${item.officialRecordProposed?.en?.title ?? ''} ${item.officialRecordCurrent?.ptBR?.problem ?? ''} ${item.officialRecordProposed?.en?.problem ?? ''}`.toLocaleLowerCase();
		return !query || indexed.includes(query);
	});
}

function selectedFor(action) {
	return visibleItems().filter((item) => {
		if (!selectedIds.has(keyOf(item)) || item.stale) return false;
		if (action === 'apply') return item.reviewState === 'approved';
		return item.reviewState === 'pending';
	});
}

function updateBulkBar() {
	const bar = document.getElementById('editorial-review-bulk'),
		selectionCount = document.getElementById('editorial-review-selection-count');
	const selected = visibleItems().filter((item) => selectedIds.has(keyOf(item)));
	bar.hidden = selected.length === 0;
	selectionCount.textContent = t('selection', { count: window.RustKoreI18n.number(selected.length) });
	document.getElementById('editorial-review-approve').disabled = !permissions.review || !selectedFor('approve').length;
	document.getElementById('editorial-review-reject').disabled = !permissions.review || !selectedFor('approve').length;
	document.getElementById('editorial-review-request-changes').disabled = !permissions.review || !selectedFor('approve').length;
	document.getElementById('editorial-review-apply').hidden = !permissions.maintain || !selectedFor('apply').length;
}

function renderList() {
	const shown = visibleItems();
	list.replaceChildren();
	if (!shown.length) {
		list.append(el('p', 'field-help', items.length ? t('noMatches') : t('pendingImport')));
		updateBulkBar();
		return;
	}
	for (const item of shown) {
		const row = el('div', 'editorial-review-row');
		const checkbox = document.createElement('input');
		checkbox.type = 'checkbox';
		checkbox.name = 'selectedProposal';
		checkbox.value = keyOf(item);
		checkbox.checked = selectedIds.has(keyOf(item));
		checkbox.setAttribute('aria-label', `${t('include')} ${item.canonicalId}`);
		checkbox.disabled = item.stale || (!permissions.review && !permissions.maintain);
		checkbox.addEventListener('change', () => {
			checkbox.checked ? selectedIds.add(keyOf(item)) : selectedIds.delete(keyOf(item));
			updateBulkBar();
		});
		const body = el('button', 'editorial-review-row-content');
		body.type = 'button';
		body.setAttribute('aria-current', String(selectedKey === keyOf(item)));
		body.append(
			el('strong', '', `${item.canonicalId} · ${displayTitle(item)}`),
			el(
				'span',
				'editorial-review-row-meta',
				`${t('state')}: ${t(stateLabel(item.reviewState))} · ${t('publication')}: ${outboxLabel(item.latestOutboxState)}`,
			),
		);
		const badge = el('span', 'editorial-review-badge', t(stateLabel(item.reviewState)));
		badge.dataset.state = item.reviewState;
		body.append(badge);
		body.addEventListener('click', () => {
			selectedKey = keyOf(item);
			renderList();
			renderDetail(item);
		});
		row.append(checkbox, body);
		list.append(row);
	}
	updateBulkBar();
}

function appendDiff(target, current, proposed) {
	const oldValue = String(current ?? ''),
		newValue = String(proposed ?? '');
	if (oldValue === newValue) {
		const unchanged = el('div', 'editorial-review-diff-unchanged');
		unchanged.append(el('span', 'editorial-review-diff-label', t('unchanged')));
		const value = el('div', 'editorial-review-diff-value');
		appendSafeMarkdown(value, oldValue || t('notRecorded'));
		unchanged.append(value);
		target.append(unchanged);
		return;
	}
	target.classList.add('editorial-review-diff-changed');
	const before = el('div', 'editorial-review-diff-side editorial-review-diff-removed');
	const beforeValue = el('del', 'editorial-review-diff-value');
	appendSafeMarkdown(beforeValue, oldValue || t('notRecorded'));
	before.append(el('span', 'editorial-review-diff-label', t('current')), beforeValue);
	const after = el('div', 'editorial-review-diff-side editorial-review-diff-added');
	const afterValue = el('ins', 'editorial-review-diff-value');
	appendSafeMarkdown(afterValue, newValue || t('notRecorded'));
	after.append(el('span', 'editorial-review-diff-label', t('proposed')), afterValue);
	target.append(before, after);
}

function compareGroup(title, fields, current, proposed, editable = false) {
	const group = el('section', 'editorial-review-compare-group');
	group.append(el('h4', '', title));
	for (const [field, label] of fields) {
		const oldValue = current?.[field] ?? '';
		const nextValue = proposed?.[field] ?? '';
		const row = el('div', 'editorial-review-field-diff');
		row.append(el('strong', '', label));
		const diff = el('div', 'editorial-review-diff');
		diff.setAttribute('aria-label', `${label}: ${t('current')} and ${t('proposed')}`);
		appendDiff(diff, oldValue, nextValue);
		row.append(diff);
		group.append(row);
	}
	return group;
}

function alternativesText(item, current = false) {
	if (current) return (item.discordCopyCurrent?.alternatives ?? []).map((entry) => entry.title).join('\n');
	return (item.discordCopyProposed?.alternatives ?? []).map((entry) => entry.title).join('\n');
}

function alternativesEditorText(item) {
	const values = new Array(item.alternativeLabels?.length ?? 0).fill('');
	for (const alternative of item.discordCopyProposed?.alternatives ?? []) values[alternative.sourceIndex] = alternative.title;
	return values.join('\n');
}

function renderLinks(item, target) {
	const links = el('div', 'editorial-review-links');
	const official = el('a', '', t('openOfficial'));
	official.href = item.recordUrl;
	official.target = '_blank';
	official.rel = 'noopener noreferrer';
	links.append(official);
	if (typeof item.discordTopicUrl === 'string' && /^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}$/.test(item.discordTopicUrl)) {
		const topic = el('a', '', t('openDiscordTopic'));
		topic.href = item.discordTopicUrl;
		topic.target = '_blank';
		topic.rel = 'noopener noreferrer';
		links.append(topic);
	} else links.append(el('span', 'editorial-review-status', t('missingDiscordTopic')));
	target.append(links);
}

function editorGroup(title, data, values, prefix) {
	const group = el('fieldset', 'editorial-review-compare-group');
	group.append(el('legend', '', title));
	for (const [key, label, max] of values) {
		const wrap = el('label', '', label),
			control = document.createElement(key === 'title' ? 'input' : 'textarea');
		if (key === 'title') control.maxLength = max;
		else control.maxLength = max;
		control.name = `${prefix}-${key}`;
		control.autocomplete = 'off';
		control.value = safeText(data[key]);
		control.dataset.field = key;
		wrap.append(control);
		group.append(wrap);
	}
	return group;
}

function renderDetail(item) {
	if (!item) {
		detail.replaceChildren(el('p', 'details-placeholder', t('select')));
		return;
	}
	detail.replaceChildren();
	const header = el('header', 'editorial-review-detail-heading');
	const heading = el('div');
	heading.append(el('h3', '', `${item.canonicalId} · ${displayTitle(item)}`));
	const metadata = el('div', 'editorial-review-metadata');
	metadata.append(
		el('span', 'editorial-review-row-meta', `${t('sourceRevision')} ${item.sourceRevision} · ${t('preparedBy')}: ${item.preparedAs}`),
		el('span', 'editorial-review-row-meta', `${t('importedBy')}: ${item.importedByLabel}`),
	);
	if (item.reviewedAt)
		metadata.append(
			el(
				'span',
				'editorial-review-audit-type',
				t(
					item.reviewMethod === 'authorized_automation'
						? 'automatedApproval'
						: item.reviewMethod === 'human'
							? 'humanReview'
							: 'legacyReview',
				),
			),
		);
	if (item.automatedReview?.result === 'validated') metadata.append(el('span', 'editorial-review-audit-type', t('validationOnly')));
	else if (item.automatedReview?.result === 'requires_human')
		metadata.append(el('span', 'editorial-review-audit-type', t('automatedRequiresHuman')));
	else if (item.automatedReview?.result) metadata.append(el('span', 'editorial-review-audit-type', t('automatedConflict')));
	if (item.semanticAssessment?.result === 'ready_for_editorial_approval')
		metadata.append(el('span', 'editorial-review-audit-type', t('semanticReady')));
	else if (item.semanticAssessment?.result === 'requires_human')
		metadata.append(el('span', 'editorial-review-audit-type', t('semanticNeedsHuman')));
	else if (item.semanticAssessment?.result === 'conflict')
		metadata.append(el('span', 'editorial-review-audit-type', t('semanticConflict')));
	heading.append(metadata);
	header.append(heading, el('span', 'editorial-review-badge', t(stateLabel(item.reviewState))));
	detail.append(header);
	renderLinks(item, detail);
	if (item.stale || item.lastError) {
		const warning = el('p', 'editorial-review-status', item.stale ? t('conflict') : localizedOperationalError(item.lastError));
		warning.dataset.kind = 'error';
		detail.append(warning);
	}
	const scope = el('p', 'field-help');
	scope.append(el('strong', '', `${t('horizon')}: `), document.createTextNode(`${item.horizon || t('notRecorded')} · ${t('units')}: `));
	appendSafeMarkdown(scope, item.formalUnits || t('notRecorded'));
	detail.append(scope);
	if (item.reviewedBy)
		detail.append(
			el(
				'p',
				'field-help',
				`${t('reviewedBy')}: ${item.reviewerLabel} · ${new Date(Number(item.reviewedAt) * 1000).toLocaleString(locale())}`,
			),
		);
	const comparisons = el('div', 'editorial-review-comparison');
	const emptyEnglish = item.officialRecordCurrent?.en ?? { title: t('noEnglish'), problem: t('noEnglish') };
	comparisons.append(
		compareGroup(
			t('officialPt'),
			[
				['title', t('fieldTitle')],
				['problem', t('fieldQuestion')],
			],
			item.officialRecordCurrent?.ptBR,
			item.officialRecordProposed?.ptBR,
		),
	);
	comparisons.append(
		compareGroup(
			t('officialEn'),
			[
				['title', t('fieldTitle')],
				['problem', t('fieldQuestion')],
			],
			emptyEnglish,
			item.officialRecordProposed?.en,
		),
	);
	comparisons.append(
		compareGroup(
			t('discord'),
			[
				['title', t('fieldTitle')],
				['question', t('fieldQuestion')],
				['discussion', t('fieldDiscussion')],
				['conclusion', t('fieldConclusion')],
			],
			item.discordCopyCurrent,
			item.discordCopyProposed,
		),
	);
	const alternativesGroup = el('section', 'editorial-review-compare-group');
	alternativesGroup.append(el('h4', '', t('publishedAlternatives')));
	const alternativesDiff = el('div', 'editorial-review-diff');
	appendDiff(alternativesDiff, alternativesText(item, true), alternativesText(item));
	alternativesGroup.append(alternativesDiff);
	comparisons.append(alternativesGroup);
	detail.append(comparisons);
	if (item.evidence?.length) {
		const evidence = el('ul', 'editorial-review-evidence');
		for (const url of item.evidence) {
			const row = el('li');
			const link = el('a', '', url);
			link.href = url;
			link.target = '_blank';
			link.rel = 'noopener noreferrer';
			row.append(link);
			evidence.append(row);
		}
		detail.append(el('h4', '', t('evidenceHeading')), evidence);
	}
	if (item.rationale) {
		const rationale = el('p', 'field-help');
		rationale.append(el('strong', '', `${t('rationaleHeading')}: `));
		appendSafeMarkdown(rationale, item.rationale);
		detail.append(rationale);
	}
	const history = el('details', 'editorial-review-history');
	history.append(el('summary', '', t('history')));
	if (item.history?.length) {
		const historyList = el('ol', 'editorial-review-history-list');
		for (const entry of item.history) {
			const row = el('li');
			row.append(
				el('strong', '', actionLabel(entry.action)),
				document.createTextNode(` · ${entry.actorLabel} · ${window.RustKoreI18n.dateTime(Number(entry.createdAt))}`),
			);
			if (entry.actorRole || entry.originKind) {
				const originLabel =
					entry.originKind === 'versioned_package_declared'
						? t('originPackage')
						: entry.originKind === 'authenticated_session'
							? t('originSession')
							: entry.originKind === 'authenticated_operation'
								? t('originOperation')
								: entry.originKind === 'system'
									? t('originSystem')
									: t('notRecorded');
				row.append(
					el(
						'p',
						'field-help',
						`${t('auditActor')}: ${entry.actorLabel || t('notRecorded')} · ${t('auditOrigin')}: ${originLabel}${entry.originLabel ? ` — ${entry.originLabel}` : ''}`,
					),
				);
				if (entry.originReference) row.append(el('code', '', entry.originReference));
			} else row.append(el('p', 'field-help', t('legacyProvenance')));
			if (entry.rationale) row.append(el('p', '', entry.rationale));
			if (entry.operationId) row.append(el('code', '', entry.operationId));
			historyList.append(row);
		}
		history.append(historyList);
	} else history.append(el('p', 'field-help', t('noHistory')));
	detail.append(history);

	if (permissions.maintain && item.reviewState !== 'applied' && item.reviewState !== 'published') {
		const form = el('form', 'editorial-review-edit-form');
		form.append(el('h4', '', t('editBeforeReview')));
		const official = el('div', 'editorial-review-comparison');
		official.append(
			editorGroup(t('officialPt'), item.officialRecordProposed.ptBR, [
				['title', t('sourcePtTitle'), 200],
				['problem', t('sourcePtProblem'), 4000],
			], 'official-pt-BR'),
		);
		official.append(
			editorGroup(t('officialEn'), item.officialRecordProposed.en, [
				['title', t('sourceEnTitle'), 200],
				['problem', t('sourceEnProblem'), 4000],
			], 'official-en'),
		);
		const discord = el('div', 'editorial-review-comparison');
		discord.append(
			editorGroup(t('discord'), item.discordCopyProposed, [
				['title', t('discordTitle'), 200],
				['question', t('discordQuestion'), 2000],
				['discussion', t('discordDiscussion'), 4000],
				['conclusion', t('discordConclusion'), 2000],
			], 'discord-en'),
		);
		const altGroup = el('fieldset', 'editorial-review-compare-group'),
			altLegend = el('legend', '', t('alternatives')),
			alternatives = document.createElement('textarea');
		alternatives.name = 'alternatives';
		alternatives.autocomplete = 'off';
		alternatives.value = alternativesEditorText(item);
		alternatives.maxLength = 4000;
		alternatives.dataset.field = 'alternatives';
		altGroup.append(altLegend, alternatives);
		discord.append(altGroup);
		form.append(official, discord);
		const evidence = document.createElement('textarea');
		evidence.name = 'evidence';
		evidence.autocomplete = 'off';
		evidence.value = (item.evidence ?? []).join('\n');
		evidence.maxLength = 12000;
		evidence.setAttribute('aria-label', t('evidence'));
		const evidenceLabel = el('label', 'editorial-review-edit-wide', t('evidence'));
		evidenceLabel.append(evidence);
		form.append(evidenceLabel);
		const horizon = document.createElement('input');
		horizon.name = 'horizon';
		horizon.autocomplete = 'off';
		horizon.value = item.horizon ?? '';
		horizon.maxLength = 160;
		const horizonLabel = el('label', '', t('horizon'));
		horizonLabel.append(horizon);
		form.append(horizonLabel);
		const formalUnits = document.createElement('input');
		formalUnits.name = 'formalUnits';
		formalUnits.autocomplete = 'off';
		formalUnits.value = item.formalUnits ?? '';
		formalUnits.maxLength = 1000;
		const unitLabel = el('label', '', t('units'));
		unitLabel.append(formalUnits);
		form.append(unitLabel);
		const rationale = document.createElement('textarea');
		rationale.name = 'rationale';
		rationale.autocomplete = 'off';
		rationale.value = item.rationale ?? '';
		rationale.maxLength = 2000;
		const rationaleLabel = el('label', 'editorial-review-edit-wide', t('changeRationale'));
		rationaleLabel.append(rationale);
		form.append(rationaleLabel);
		const save = el('button', 'button button-small', t('saveDraft'));
		save.type = 'submit';
		form.append(save);
		form.addEventListener('submit', async (event) => {
			event.preventDefault();
			save.disabled = true;
			const fields = Object.fromEntries(
				[...form.querySelectorAll('[data-field]')].map((control) => [control.dataset.field, control.value]),
			);
			const altLines = item.alternativeLabels.length ? fields.alternatives.split(/\r?\n/) : [];
			if (altLines.length !== item.alternativeLabels.length) {
				setStatus(t('alternativeInstructions'), 'error');
				save.disabled = false;
				return;
			}
			const proposal = {
				officialRecord: { ptBR: { title: fields.title, problem: fields.problem }, en: { title: fields.title, problem: fields.problem } },
				discordCopy: {
					title: fields.title,
					question: fields.question,
					discussion: fields.discussion,
					conclusion: fields.conclusion,
					alternatives: altLines.map((value, sourceIndex) => ({ title: value.trim(), sourceIndex })).filter((entry) => entry.title),
				},
				evidence: evidence.value
					.split(/\r?\n/)
					.map((value) => value.trim())
					.filter(Boolean),
				horizon: horizon.value,
				formalUnits: formalUnits.value,
				rationale: rationale.value,
			};
			// The fieldsets have repeated title/problem names. Rebuild explicit values from their own scope.
			const pt = form.querySelectorAll('.editorial-review-compare-group')[0],
				en = form.querySelectorAll('.editorial-review-compare-group')[1],
				copyFields = form.querySelectorAll('.editorial-review-compare-group')[2];
			proposal.officialRecord.ptBR = {
				title: pt.querySelector('[data-field="title"]').value,
				problem: pt.querySelector('[data-field="problem"]').value,
			};
			proposal.officialRecord.en = {
				title: en.querySelector('[data-field="title"]').value,
				problem: en.querySelector('[data-field="problem"]').value,
			};
			proposal.discordCopy.title = copyFields.querySelector('[data-field="title"]').value;
			proposal.discordCopy.question = copyFields.querySelector('[data-field="question"]').value;
			proposal.discordCopy.discussion = copyFields.querySelector('[data-field="discussion"]').value;
			proposal.discordCopy.conclusion = copyFields.querySelector('[data-field="conclusion"]').value;
			try {
				await api(`/api/architecture/editorial-review/${encodeURIComponent(item.batchId)}/${encodeURIComponent(item.decisionId)}`, 'PUT', {
					expectedRevision: item.currentRevision,
					expectedSourceSha256: item.currentSourceSha256,
					expectedProposalSha256: item.proposalSha256,
					proposal,
					rationale: rationale.value,
				});
				setStatus(t('saved'), 'success');
				await load();
			} catch (error) {
				setStatus(localizedRequestError(error, 'loadError'), 'error');
				save.disabled = false;
			}
		});
		detail.append(form);
	}
}

function showConfirmation(action, selected, includedKeys = null) {
	if (!includedKeys) confirmationSnapshot = selected.map((item) => ({ ...item }));
	const included = includedKeys ?? new Set(confirmationSnapshot.map(keyOf));
	const dialog = document.getElementById('editorial-review-dialog');
	const wasOpen = dialog.open;
	const authorizationValue = document.getElementById('editorial-review-confirm-auth').value;
	const rationaleValue = document.getElementById('editorial-review-confirm-rationale').value;
	const content = document.getElementById('editorial-review-confirm-content');
	content.replaceChildren();
	const summary = el('p', '', `${t('selectedSummary')}: ${selected.length}`);
	content.append(summary);
	const explanation = el(
		'p',
		'',
		action === 'approve'
			? t('confirmApprove')
			: action === 'reject'
				? t('confirmReject')
				: action === 'request-changes'
					? t('confirmChanges')
					: t('confirmApply'),
	);
	content.append(explanation);
	const list = el('ul', 'editorial-review-confirm-list');
	for (const item of confirmationSnapshot) {
		const row = el('li');
		const label = el('label');
		const include = document.createElement('input');
		include.type = 'checkbox';
		include.name = 'includedProposal';
		include.value = keyOf(item);
		include.checked = included.has(keyOf(item));
		include.dataset.key = keyOf(item);
		const changes = [
			hasSourceChanges(item) ? t('changeOfficialRecord') : '',
			JSON.stringify(item.discordCopyCurrent) !== JSON.stringify(item.discordCopyProposed) ? t('changeDiscordCopy') : '',
		]
			.filter(Boolean)
			.join(' + ');
		include.dataset.key = keyOf(item);
		label.append(
			include,
			document.createTextNode(` ${item.canonicalId} · ${item.title} — ${changes || t('notRecorded')} · ${item.horizon}`),
		);
		row.append(label);
		list.append(row);
	}
	content.append(list);
	const auth = document.getElementById('editorial-review-confirm-auth');
	auth.value = wasOpen ? authorizationValue : '';
	document.getElementById('editorial-review-confirm-rationale-label').hidden = false;
	document.getElementById('editorial-review-confirm-rationale').hidden = false;
	document.getElementById('editorial-review-confirm-auth-label').textContent = t('authReference');
	document.getElementById('editorial-review-confirm-rationale-label').textContent = t('rationale');
	document.getElementById('editorial-review-confirm-rationale').value = wasOpen ? rationaleValue : '';
	document.getElementById('editorial-review-confirm-title').textContent = t('confirmTitle');
	document.getElementById('editorial-review-confirm-submit').textContent = t('confirm');
	document.getElementById('editorial-review-confirm-cancel').textContent = t('cancel');
	dialog.dataset.action = action;
	if (!wasOpen) dialog.showModal();
}

function showImportDialog() {
	const dialog = document.getElementById('editorial-review-dialog');
	const wasOpen = dialog.open;
	const authorizationValue = document.getElementById('editorial-review-confirm-auth').value;
	const content = document.getElementById('editorial-review-confirm-content');
	content.replaceChildren(el('p', '', t('importSummary')));
	document.getElementById('editorial-review-confirm-auth').value = wasOpen ? authorizationValue : '';
	document.getElementById('editorial-review-confirm-auth-label').textContent = t('authReference');
	document.getElementById('editorial-review-confirm-rationale-label').hidden = true;
	document.getElementById('editorial-review-confirm-rationale').hidden = true;
	document.getElementById('editorial-review-confirm-rationale').value = '';
	document.getElementById('editorial-review-confirm-title').textContent = t('import');
	document.getElementById('editorial-review-confirm-submit').textContent = t('confirm');
	document.getElementById('editorial-review-confirm-cancel').textContent = t('cancel');
	dialog.dataset.action = 'import';
	if (!wasOpen) dialog.showModal();
}

function rerenderOpenConfirmation() {
	const dialog = document.getElementById('editorial-review-dialog');
	if (!dialog.open) return;
	if (dialog.dataset.action === 'import') {
		showImportDialog();
		return;
	}
	const includedKeys = new Set(
		[...dialog.querySelectorAll('#editorial-review-confirm-content input[type="checkbox"]:checked')].map((input) => input.dataset.key),
	);
	showConfirmation(dialog.dataset.action, confirmationSnapshot, includedKeys);
}

async function runOperation(action, selection, authorizationReference, rationale) {
	const endpoint = action === 'request-changes' ? 'request-changes' : action;
	const itemsPayload = selection.map((item) => ({
		batchId: item.batchId,
		decisionId: item.decisionId,
		proposalSha256: item.proposalSha256,
		rationale,
	}));
	const fingerprint = JSON.stringify({ action, authorizationReference, rationale, itemsPayload });
	if (!pendingOperation || pendingOperation.fingerprint !== fingerprint)
		pendingOperation = {
			fingerprint,
			path: `/api/architecture/editorial-review/${endpoint}`,
			body: { operationId: crypto.randomUUID(), authorizationReference, items: itemsPayload },
		};
	const response = await api(pendingOperation.path, 'POST', pendingOperation.body);
	pendingOperation = null;
	const failures =
		response.results?.filter((item) => !['approved', 'rejected', 'changes_requested', 'applied'].includes(item.result)) ?? [];
	setStatus(failures.length ? t('errors') : t('success'), failures.length ? 'error' : 'success');
	await load();
}

const reviewWindow = document.getElementById('editorial-review-window');
const launchButton = document.getElementById('editorial-review-open');

async function load() {
	const current = ++generation;
	if (!panel) return;
	panel.setAttribute('aria-busy', 'true');
	try {
		const data = await api('/api/architecture/editorial-review');
		if (current !== generation) return;
		permissions = data.permissions ?? { maintain: false, review: false };
		if (!permissions.maintain && !permissions.review) {
			panel.hidden = true;
			launchButton.hidden = true;
			if (reviewWindow.open) reviewWindow.close();
			return;
		}
		panel.hidden = false;
		launchButton.hidden = false;
		launchButton.textContent = t('openReview');
		items = data.items ?? [];
		queueCounts = data.counts ?? {};
		const importButton = document.getElementById('editorial-review-import');
		importButton.hidden = !permissions.maintain;
		renderCounts(queueCounts);
		updateHorizonFilter();
		renderList();
		const active = items.find((item) => keyOf(item) === selectedKey) ?? items[0];
		selectedKey = active ? keyOf(active) : '';
		renderList();
		renderDetail(active);
	} catch (error) {
		if (current !== generation) return;
		if (error?.status === 403) {
			items = [];
			selectedIds.clear();
			selectedKey = '';
			permissions = { maintain: false, review: false };
			queueCounts = {};
			list.replaceChildren();
			detail.replaceChildren();
			renderCounts({});
			document.getElementById('editorial-review-import').hidden = true;
			setStatus('', '');
			panel.hidden = true;
			launchButton.hidden = true;
			if (reviewWindow.open) reviewWindow.close();
			return;
		}
		panel.hidden = false;
		launchButton.hidden = false;
		launchButton.textContent = t('openReview');
		setStatus(localizedRequestError(error, 'loadError'), 'error');
		const retry = el('button', 'button button-small button-quiet', t('retry'));
		retry.type = 'button';
		retry.addEventListener('click', () => load());
		list.replaceChildren(retry);
	} finally {
		if (current === generation) panel.removeAttribute('aria-busy');
	}
}

document.getElementById('editorial-review-refresh')?.addEventListener('click', () => load());
document.getElementById('editorial-review-import')?.addEventListener('click', async (event) => {
	event.currentTarget.blur();
	showImportDialog();
});
for (const id of [
	'editorial-review-search',
	'editorial-review-state',
	'editorial-review-type',
	'editorial-review-horizon',
	'editorial-review-divergence',
	'editorial-review-publication',
])
	document.getElementById(id)?.addEventListener('input', () => {
		renderList();
		const item = items.find((entry) => keyOf(entry) === selectedKey);
		renderDetail(item);
	});
document.getElementById('editorial-review-clear')?.addEventListener('click', () => {
	selectedIds.clear();
	renderList();
});
launchButton?.addEventListener('click', () => reviewWindow.showModal());
document.getElementById('editorial-review-close')?.addEventListener('click', () => reviewWindow.close());
document.getElementById('editorial-review-approve')?.addEventListener('click', () => {
	const selected = selectedFor('approve');
	if (selected.length) showConfirmation('approve', selected);
});
document.getElementById('editorial-review-reject')?.addEventListener('click', () => {
	const selected = selectedFor('approve');
	if (selected.length) showConfirmation('reject', selected);
});
document.getElementById('editorial-review-request-changes')?.addEventListener('click', () => {
	const selected = selectedFor('approve');
	if (selected.length) showConfirmation('request-changes', selected);
});
document.getElementById('editorial-review-apply')?.addEventListener('click', () => {
	const selected = selectedFor('apply');
	if (selected.length) showConfirmation('apply', selected);
});
document
	.getElementById('editorial-review-confirm-cancel')
	?.addEventListener('click', () => document.getElementById('editorial-review-dialog').close());
document.getElementById('editorial-review-dialog')?.addEventListener('close', () => {
	confirmationSnapshot = [];
});
document.getElementById('editorial-review-confirm-form')?.addEventListener('submit', async (event) => {
	event.preventDefault();
	const dialog = document.getElementById('editorial-review-dialog'),
		action = dialog.dataset.action;
	const chosenKeys = [...dialog.querySelectorAll('#editorial-review-confirm-content input:checked')].map((input) => input.dataset.key);
	const chosen = confirmationSnapshot.filter((item) => chosenKeys.includes(keyOf(item)));
	if (action !== 'import' && !chosen.length) {
		dialog.close();
		setStatus(t('noOperation'));
		return;
	}
	const authorizationReference = document.getElementById('editorial-review-confirm-auth').value.trim();
	if (!authorizationReference) {
		document.getElementById('editorial-review-confirm-auth').focus();
		return;
	}
	const submit = document.getElementById('editorial-review-confirm-submit');
	submit.disabled = true;
	try {
		if (action === 'import') {
			const result = await api('/api/architecture/editorial-review/import', 'POST', {
				packageId: 'architecture-question-semantic-review-2026-12-20',
				authorizationReference,
			});
			setStatus(
				result.importedCount === 53 ? t('importSuccess') : t('importConflictCount', { count: result.importedCount }),
				result.importedCount === 53 ? 'success' : 'error',
			);
			await load();
		} else await runOperation(action, chosen, authorizationReference, document.getElementById('editorial-review-confirm-rationale').value);
		dialog.close();
	} catch (error) {
		setStatus(localizedRequestError(error), 'error');
	} finally {
		submit.disabled = false;
		document.getElementById('editorial-review-confirm-rationale-label').hidden = false;
		document.getElementById('editorial-review-confirm-rationale').hidden = false;
	}
});
window.addEventListener('rustkore:accountcontextchange', () => load());
window.addEventListener('rustkore:languagechange', () => {
	renderChrome();
	if (statusState?.key) setStatus(t(statusState.key), statusState.kind);
	renderCounts(queueCounts);
	updateHorizonFilter();
	renderList();
	renderDetail(items.find((item) => keyOf(item) === selectedKey));
	rerenderOpenConfirmation();
});
renderChrome();
if (panel) void load();
