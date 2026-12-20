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

const copy = {
	en: {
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
		importSummary:
			'Import the prepared 53-question public package as pending proposals. This does not approve, apply, or publish any content.',
	},
	'pt-BR': {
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
		importSummary:
			'Importar o pacote público preparado de 53 questões como propostas pendentes. Isso não aprova, aplica nem publica conteúdo.',
	},
};

const locale = () => (window.RustKoreI18n?.locale === 'pt-BR' ? 'pt-BR' : 'en');
const t = (key, values = {}) =>
	String(copy[locale()][key] ?? copy.en[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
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
};
const safeText = (value) => (typeof value === 'string' && value ? value : '');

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
	select.replaceChildren(new Option(locale() === 'pt-BR' ? 'Todos os horizontes' : 'All horizons', ''));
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
	if (value === 'failed') return ['failed', 'blocked'].includes(item.latestOutboxState);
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
			`${item.canonicalId} ${item.title} ${item.officialRecordCurrent?.ptBR?.problem ?? ''} ${item.officialRecordProposed?.en?.problem ?? ''}`.toLocaleLowerCase();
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
		list.append(
			el(
				'p',
				'field-help',
				items.length
					? locale() === 'pt-BR'
						? 'Nenhuma proposta corresponde aos filtros.'
						: 'No proposals match these filters.'
					: t('pendingImport'),
			),
		);
		updateBulkBar();
		return;
	}
	for (const item of shown) {
		const row = el('div', 'editorial-review-row');
		const checkbox = document.createElement('input');
		checkbox.type = 'checkbox';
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
			el('strong', '', `${item.canonicalId} · ${item.title}`),
			el(
				'span',
				'editorial-review-row-meta',
				`${t('state')}: ${t(stateLabel(item.reviewState))} · ${t('publication')}: ${item.latestOutboxState}`,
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
		target.append(document.createTextNode(oldValue || t('notRecorded')));
		return;
	}
	target.classList.add('editorial-review-diff-changed');
	const before = el('div', 'editorial-review-diff-side editorial-review-diff-removed');
	before.append(el('span', 'editorial-review-diff-label', t('current')), el('del', '', oldValue || t('notRecorded')));
	const after = el('div', 'editorial-review-diff-side editorial-review-diff-added');
	after.append(el('span', 'editorial-review-diff-label', t('proposed')), el('ins', '', newValue || t('notRecorded')));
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
	const official = el('a', '', locale() === 'pt-BR' ? 'Abrir registro oficial' : 'Open official record');
	official.href = item.recordUrl;
	official.target = '_blank';
	official.rel = 'noopener noreferrer';
	links.append(official);
	if (typeof item.discordTopicUrl === 'string' && /^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}$/.test(item.discordTopicUrl)) {
		const topic = el('a', '', locale() === 'pt-BR' ? 'Abrir tópico existente no Discord' : 'Open existing Discord topic');
		topic.href = item.discordTopicUrl;
		topic.target = '_blank';
		topic.rel = 'noopener noreferrer';
		links.append(topic);
	} else
		links.append(
			el(
				'span',
				'editorial-review-status',
				locale() === 'pt-BR'
					? 'O registro ainda não possui um link de tópico validado.'
					: 'No validated topic URL is associated with this record yet.',
			),
		);
	target.append(links);
}

function editorGroup(title, data, values) {
	const group = el('fieldset', 'editorial-review-compare-group');
	group.append(el('legend', '', title));
	for (const [key, label, max] of values) {
		const wrap = el('label', '', label),
			control = document.createElement(key === 'title' ? 'input' : 'textarea');
		if (key === 'title') control.maxLength = max;
		else control.maxLength = max;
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
	heading.append(
		el('h3', '', `${item.canonicalId} · ${item.title}`),
		el('span', 'editorial-review-row-meta', `${t('sourceRevision')} ${item.sourceRevision} · ${t('preparedBy')}: ${item.preparedAs}`),
	);
	header.append(heading, el('span', 'editorial-review-badge', t(stateLabel(item.reviewState))));
	detail.append(header);
	renderLinks(item, detail);
	if (item.stale || item.lastError) {
		const warning = el('p', 'editorial-review-status', item.stale ? t('conflict') : item.lastError);
		warning.dataset.kind = 'error';
		detail.append(warning);
	}
	detail.append(
		el('p', 'field-help', `${t('horizon')}: ${item.horizon || t('notRecorded')} · ${t('units')}: ${item.formalUnits || t('notRecorded')}`),
	);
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
				['title', locale() === 'pt-BR' ? 'Título' : 'Title'],
				['problem', locale() === 'pt-BR' ? 'Questão' : 'Question'],
			],
			item.officialRecordCurrent?.ptBR,
			item.officialRecordProposed?.ptBR,
		),
	);
	comparisons.append(
		compareGroup(
			t('officialEn'),
			[
				['title', 'Title'],
				['problem', 'Question'],
			],
			emptyEnglish,
			item.officialRecordProposed?.en,
		),
	);
	comparisons.append(
		compareGroup(
			t('discord'),
			[
				['title', 'Title'],
				['question', 'Question'],
				['discussion', locale() === 'pt-BR' ? 'Contexto e discussão' : 'Context and discussion'],
				['conclusion', locale() === 'pt-BR' ? 'Conclusão' : 'Conclusion'],
			],
			item.discordCopyCurrent,
			item.discordCopyProposed,
		),
	);
	const alternativesGroup = el('section', 'editorial-review-compare-group');
	alternativesGroup.append(el('h4', '', locale() === 'pt-BR' ? 'Alternativas publicadas' : 'Published alternatives'));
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
		detail.append(el('h4', '', locale() === 'pt-BR' ? 'Evidências' : 'Evidence'), evidence);
	}
	if (item.rationale) detail.append(el('p', 'field-help', `${locale() === 'pt-BR' ? 'Justificativa' : 'Rationale'}: ${item.rationale}`));
	const history = el('details', 'editorial-review-history');
	history.append(el('summary', '', t('history')));
	if (item.history?.length) {
		const historyList = el('ol', 'editorial-review-history-list');
		for (const entry of item.history) {
			const row = el('li');
			row.append(
				el('strong', '', entry.action),
				document.createTextNode(` · ${entry.actorLabel} · ${window.RustKoreI18n.dateTime(Number(entry.createdAt))}`),
			);
			if (entry.rationale) row.append(el('p', '', entry.rationale));
			if (entry.operationId) row.append(el('code', '', entry.operationId));
			historyList.append(row);
		}
		history.append(historyList);
	} else history.append(el('p', 'field-help', t('noHistory')));
	detail.append(history);

	if (permissions.maintain && item.reviewState !== 'applied' && item.reviewState !== 'published') {
		const form = el('form', 'editorial-review-edit-form');
		form.append(el('h4', '', locale() === 'pt-BR' ? 'Editar a proposta antes da revisão' : 'Edit the proposal before review'));
		const official = el('div', 'editorial-review-comparison');
		official.append(
			editorGroup(t('officialPt'), item.officialRecordProposed.ptBR, [
				['title', t('sourcePtTitle'), 200],
				['problem', t('sourcePtProblem'), 4000],
			]),
		);
		official.append(
			editorGroup(t('officialEn'), item.officialRecordProposed.en, [
				['title', t('sourceEnTitle'), 200],
				['problem', t('sourceEnProblem'), 4000],
			]),
		);
		const discord = el('div', 'editorial-review-comparison');
		discord.append(
			editorGroup(t('discord'), item.discordCopyProposed, [
				['title', t('discordTitle'), 200],
				['question', t('discordQuestion'), 2000],
				['discussion', t('discordDiscussion'), 4000],
				['conclusion', t('discordConclusion'), 2000],
			]),
		);
		const altGroup = el('fieldset', 'editorial-review-compare-group'),
			altLegend = el('legend', '', t('alternatives')),
			alternatives = document.createElement('textarea');
		alternatives.value = alternativesEditorText(item);
		alternatives.maxLength = 4000;
		alternatives.dataset.field = 'alternatives';
		altGroup.append(altLegend, alternatives);
		discord.append(altGroup);
		form.append(official, discord);
		const evidence = document.createElement('textarea');
		evidence.value = (item.evidence ?? []).join('\n');
		evidence.maxLength = 12000;
		evidence.setAttribute('aria-label', t('evidence'));
		const evidenceLabel = el('label', 'editorial-review-edit-wide', t('evidence'));
		evidenceLabel.append(evidence);
		form.append(evidenceLabel);
		const horizon = document.createElement('input');
		horizon.value = item.horizon ?? '';
		horizon.maxLength = 160;
		const horizonLabel = el('label', '', t('horizon'));
		horizonLabel.append(horizon);
		form.append(horizonLabel);
		const formalUnits = document.createElement('input');
		formalUnits.value = item.formalUnits ?? '';
		formalUnits.maxLength = 1000;
		const unitLabel = el('label', '', t('units'));
		unitLabel.append(formalUnits);
		form.append(unitLabel);
		const rationale = document.createElement('textarea');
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
				setStatus(
					locale() === 'pt-BR'
						? 'Mantenha uma linha por alternativa de origem; deixe vazia a alternativa a omitir.'
						: 'Keep one line for each source alternative; leave a line empty to omit it.',
					'error',
				);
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
				setStatus(error.message || t('loadError'), 'error');
				save.disabled = false;
			}
		});
		detail.append(form);
	}
}

function showConfirmation(action, selected) {
	confirmationSnapshot = selected.map((item) => ({ ...item }));
	const dialog = document.getElementById('editorial-review-dialog');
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
	for (const item of selected) {
		const row = el('li');
		const label = el('label');
		const include = document.createElement('input');
		include.type = 'checkbox';
		include.checked = true;
		include.dataset.key = keyOf(item);
		const changes = [
			hasSourceChanges(item) ? (locale() === 'pt-BR' ? 'registro oficial' : 'official record') : '',
			JSON.stringify(item.discordCopyCurrent) !== JSON.stringify(item.discordCopyProposed) ? 'Discord copy' : '',
		]
			.filter(Boolean)
			.join(' + ');
		label.append(
			include,
			document.createTextNode(` ${item.canonicalId} · ${item.title} — ${changes || t('notRecorded')} · ${item.horizon}`),
		);
		row.append(label);
		list.append(row);
	}
	content.append(list);
	const auth = document.getElementById('editorial-review-confirm-auth');
	auth.value = '';
	document.getElementById('editorial-review-confirm-rationale-label').hidden = false;
	document.getElementById('editorial-review-confirm-rationale').hidden = false;
	document.getElementById('editorial-review-confirm-auth-label').textContent = t('authReference');
	document.getElementById('editorial-review-confirm-rationale-label').textContent = t('rationale');
	document.getElementById('editorial-review-confirm-rationale').value = '';
	document.getElementById('editorial-review-confirm-title').textContent = t('confirmTitle');
	document.getElementById('editorial-review-confirm-submit').textContent = t('confirm');
	document.getElementById('editorial-review-confirm-cancel').textContent = t('cancel');
	dialog.dataset.action = action;
	dialog.showModal();
}

function showImportDialog() {
	const dialog = document.getElementById('editorial-review-dialog');
	const content = document.getElementById('editorial-review-confirm-content');
	content.replaceChildren(el('p', '', t('importSummary')));
	document.getElementById('editorial-review-confirm-auth').value = '';
	document.getElementById('editorial-review-confirm-auth-label').textContent = t('authReference');
	document.getElementById('editorial-review-confirm-rationale-label').hidden = true;
	document.getElementById('editorial-review-confirm-rationale').hidden = true;
	document.getElementById('editorial-review-confirm-rationale').value = '';
	document.getElementById('editorial-review-confirm-title').textContent = t('import');
	document.getElementById('editorial-review-confirm-submit').textContent = t('confirm');
	document.getElementById('editorial-review-confirm-cancel').textContent = t('cancel');
	dialog.dataset.action = 'import';
	dialog.showModal();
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
		setStatus(error.message || t('loadError'), 'error');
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
				result.importedCount === 53 ? t('importSuccess') : `${t('importConflict')} ${result.importedCount}/53`,
				result.importedCount === 53 ? 'success' : 'error',
			);
			await load();
		} else await runOperation(action, chosen, authorizationReference, document.getElementById('editorial-review-confirm-rationale').value);
		dialog.close();
	} catch (error) {
		setStatus(error.message || t('errors'), 'error');
	} finally {
		submit.disabled = false;
		document.getElementById('editorial-review-confirm-rationale-label').hidden = false;
		document.getElementById('editorial-review-confirm-rationale').hidden = false;
	}
});
window.addEventListener('rustkore:accountcontextchange', () => load());
window.addEventListener('rustkore:languagechange', () => {
	renderCounts(queueCounts);
	updateHorizonFilter();
	renderList();
	renderDetail(items.find((item) => keyOf(item) === selectedKey));
});
if (panel) void load();
