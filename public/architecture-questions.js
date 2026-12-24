import { resetQuestionSessionView } from './architecture-question-session.js';
import { translatePublicContent } from '/content-i18n.js';

const t = (key, values) => window.RustKoreI18n?.t(key, values) ?? key;
const section = document.querySelector('.architecture-questions');
const list = document.getElementById('questions-list');
const detail = document.getElementById('question-detail');
const workspace = document.getElementById('question-workspace');
const addButton = document.getElementById('add-question');
const dialog = document.getElementById('question-dialog');
const form = document.getElementById('question-form');
const notice = document.getElementById('architecture-notice');
const search = document.getElementById('question-search');
const stateFilter = document.getElementById('question-state-filter');
const blockingFilter = document.getElementById('question-blocking-filter');
const topicFilter = document.getElementById('question-topic-filter');
const statusLine = document.getElementById('question-results-status');
const backButton = document.getElementById('questions-back');
let canMaintain = false;
let canReviewCopy = false;
let questions = [];
let selectedId = '';
// Bumped on every session change so responses from an earlier session cannot repaint restricted content.
let generation = 0;
const topicPattern = /^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}$/;
const safe = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined && text !== null) node.textContent = String(text); return node; };
const values = (text) => text.split(',').map((item) => item.trim()).filter(Boolean);
const validTopic = (question) => typeof question.discordTopicUrl === 'string' && topicPattern.test(question.discordTopicUrl);
const localizedQuestion = (question, field) => {
  const locale = window.RustKoreI18n?.locale ?? 'en';
  const translated = question.translations?.[locale];
  if (translated && typeof translated[field] === 'string' && translated[field]) return translated[field];
  const sourceField = field === 'description' ? 'description' : 'title';
  return translatePublicContent('decision', question.canonicalId ?? question.id, field === 'description' ? 'question' : sourceField, question[sourceField], locale);
};
function questionIdFromHash(hash = location.hash) {
  const fragment = hash.replace(/^#/, '');
  const sharedId = new URLSearchParams(fragment).get('question');
  if (sharedId) return sharedId;
  const legacyPrefix = 'question-';
  if (!fragment.startsWith(legacyPrefix)) return '';
  try { return decodeURIComponent(fragment.slice(legacyPrefix.length)); } catch { return ''; }
}
const showNotice = (message) => { if (!notice) return; notice.textContent = message; notice.hidden = false; };
const queryText = (question) => [question.canonicalId, question.id, question.title, question.description, localizedQuestion(question, 'title'), localizedQuestion(question, 'description'), question.conclusion,
  ...(question.components ?? []).flatMap((item) => [item.id, item.name]),
  ...(question.tasks ?? []).flatMap((item) => [item.id, item.title]),
  ...(question.contracts ?? []).flatMap((item) => [item.key, item.version]),
  ...(question.blockingTasks ?? []).flatMap((item) => [item.id, item.title, item.closureKey, item.version])]
  .filter(Boolean).join(' ').toLocaleLowerCase();

function setSummary() {
  const contracts = questions.flatMap((question) => question.contracts ?? []);
  document.getElementById('question-total').textContent = window.RustKoreI18n.number(questions.length);
  document.getElementById('closure-total').textContent = window.RustKoreI18n.number(contracts.length);
  document.getElementById('closure-approved').textContent = window.RustKoreI18n.number(contracts.filter((item) => item.state === 'approved').length);
  document.getElementById('closure-pending').textContent = window.RustKoreI18n.number(contracts.filter((item) => item.state === 'pending').length);
  const revoked = contracts.filter((item) => item.state === 'revoked').length;
  const revokedNode = document.getElementById('closure-revoked');
  if (revokedNode) { revokedNode.hidden = revoked === 0; revokedNode.querySelector('strong').textContent = window.RustKoreI18n.number(revoked); }
}

function showEmptyDetail() {
  const placeholder = safe('p', 'details-placeholder');
  placeholder.append(safe('strong', '', t('questions.selectTitle')), safe('span', '', t('questions.selectHelp')));
  detail.replaceChildren(placeholder);
}

function hideSection() {
  generation += 1;
  questions = [];
  selectedId = '';
  canMaintain = false;
  canReviewCopy = false;
  list.replaceChildren();
  detail.replaceChildren();
  if (addButton) addButton.hidden = true;
  if (dialog?.open) dialog.close();
  section.hidden = true;
}

async function load(sessionContext) {
  const current = ++generation;
  // Drop data and controls from the previous identity before the replacement request starts.
  // This also keeps a failed anonymous refresh from rendering records left by an authenticated session.
  resetQuestionSessionView({
    resetState: () => { questions = []; selectedId = ''; canMaintain = false; canReviewCopy = false; },
    list, detail, statusLine, addButton, dialog, workspace, backButton,
    summary: {
      questions: document.getElementById('question-total'), closures: document.getElementById('closure-total'),
      approved: document.getElementById('closure-approved'), pending: document.getElementById('closure-pending'),
      revoked: document.getElementById('closure-revoked'), revokedCount: document.getElementById('closure-revoked')?.querySelector('strong'),
    },
    showEmptyDetail,
  });
  // Public records are available to visitors. The API filters private records server-side and
  // returns edit permissions separately, so anonymous readers never receive mutation controls.
  section.hidden = false;
  list.replaceChildren(safe('p', 'field-help', t('common.loading')));
  try {
    const response = await fetch('/api/architecture/questions', { headers: { accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
    if (current !== generation) return;
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) { hideSection(); return; }
      throw new Error(t('questions.loadError'));
    }
    const data = await response.json();
    if (current !== generation) return;
    questions = Array.isArray(data.questions) ? data.questions : [];
    canMaintain = data.permissions?.maintain === true;
    canReviewCopy = data.permissions?.review === true;
    addButton.hidden = !canMaintain;
    setSummary();
    const sharedId = questionIdFromHash();
    selectedId = questions.some((question) => question.id === sharedId) ? sharedId : (questions.some((question) => question.id === selectedId) ? selectedId : '');
    render();
  } catch {
    if (current !== generation) return;
    list.replaceChildren();
    const error = safe('p', 'question-load-error', t('questions.loadError'));
    const retry = safe('button', 'button button-small button-quiet', t('common.retry'));
    retry.type = 'button'; retry.addEventListener('click', () => load(sessionContext));
    list.append(error, retry);
    statusLine.textContent = t('questions.loadError');
    showEmptyDetail();
  }
}

function filteredQuestions() {
  const query = search.value.trim().toLocaleLowerCase();
  return questions.filter((question) => {
    if (query && !queryText(question).includes(query)) return false;
    if (stateFilter.value && question.state !== stateFilter.value) return false;
    if (blockingFilter.checked && !(question.blockingTasks?.length)) return false;
    if (topicFilter.value === 'available' && !validTopic(question)) return false;
    if (topicFilter.value === 'missing' && validTopic(question)) return false;
    return true;
  }).sort((a, b) => Number(Boolean(b.blockingTasks?.length)) - Number(Boolean(a.blockingTasks?.length)) ||
    Number(b.state === 'open') - Number(a.state === 'open') || String(a.id).localeCompare(String(b.id)));
}

function renderList() {
  const matches = filteredQuestions();
  list.replaceChildren();
  statusLine.textContent = t('questions.filteredCount', { shown: window.RustKoreI18n.number(matches.length), total: window.RustKoreI18n.number(questions.length) });
  if (!matches.length) { list.append(safe('p', 'question-empty', t(questions.length ? 'questions.noMatches' : 'questions.empty'))); return; }
  let lastGroup = '';
  for (const question of matches) {
    const group = question.blockingTasks?.length ? 'blocking' : 'other';
    if (group !== lastGroup) {
      list.append(safe('h3', 'question-group-label', t(group === 'blocking' ? 'questions.blockingGroup' : 'questions.otherGroup')));
      lastGroup = group;
    }
    const button = safe('button', 'question-row');
    button.type = 'button';
    button.id = `question-${question.id}`;
    button.setAttribute('aria-current', String(question.id === selectedId));
    button.setAttribute('aria-controls', 'question-detail');
    const top = safe('span', 'question-row-top');
    top.append(safe('strong', 'question-id mono', question.canonicalId ?? question.id), safe('span', `question-state question-state-${question.state}`, t(question.state === 'open' ? 'questions.open' : 'questions.closed')));
    const title = safe('span', 'question-row-title', localizedQuestion(question, 'title'));
    const metadata = safe('span', 'question-row-meta');
    const componentNames = (question.components ?? []).map((item) => item.name).filter(Boolean);
    metadata.append(safe('span', '', componentNames.length ? componentNames.join(' · ') : t('questions.noComponent')));
    if (question.blockingTasks?.length) metadata.append(safe('span', 'question-blocking-label', t('questions.blocksCount', { count: window.RustKoreI18n.number(question.blockingTasks.length) })));
    metadata.append(safe('span', validTopic(question) ? 'topic-state topic-available' : 'topic-state', t(validTopic(question) ? 'questions.topicAvailable' : 'questions.topicMissing')));
    button.append(top, title, metadata);
    button.addEventListener('click', () => selectQuestion(question.id, true));
    list.append(button);
  }
}

function detailSection(title, content) {
  const section = safe('section', 'question-detail-section');
  section.append(safe('h3', '', title));
  if (content instanceof Node) section.append(content);
  else section.append(safe('p', '', content));
  return section;
}

function taskLink(task) {
  const link = safe('a', 'question-related-link', task.title || task.id);
  link.href = `/#task/${encodeURIComponent(task.id)}`;
  return link;
}

function renderDetail() {
  const question = questions.find((item) => item.id === selectedId);
  if (!question) { showEmptyDetail(); workspace.classList.remove('has-selection'); backButton.hidden = true; return; }
  workspace.classList.add('has-selection');
  const mobile = window.matchMedia('(max-width: 760px)').matches;
  backButton.hidden = !mobile;
  const article = document.createElement('div');
  const header = safe('header', 'question-detail-header');
  const identity = safe('div', 'question-detail-identity');
  identity.append(safe('span', 'question-id mono', question.canonicalId ?? question.id), safe('span', `question-state question-state-${question.state}`, t(question.state === 'open' ? 'questions.open' : 'questions.closed')));
  if (question.primaryTheme) identity.append(safe('span', 'question-theme', t(`questions.theme.${question.primaryTheme}`)));
  if (question.secondaryTheme) identity.append(safe('span', 'question-theme question-theme-secondary', t(`questions.theme.${question.secondaryTheme}`)));
  if (question.blockingTasks?.length) identity.append(safe('span', 'question-blocking-label', t('questions.blocksCount', { count: window.RustKoreI18n.number(question.blockingTasks.length) })));
  identity.append(safe('span', 'topic-state', t(validTopic(question) ? 'questions.topicAvailable' : 'questions.topicMissing')));
  header.append(identity, safe('h2', '', localizedQuestion(question, 'title')));
  article.append(header, detailSection(t('questions.context'), localizedQuestion(question, 'description')));

  const components = document.createElement('div'); components.className = 'question-detail-links';
  for (const component of question.components ?? []) {
    const button = safe('button', 'question-related-link', component.name);
    button.type = 'button'; button.title = component.id;
    button.addEventListener('click', () => window.dispatchEvent(new CustomEvent('rustkore:select-architecture-element', { detail: { id: component.id } })));
    components.append(button);
  }
  if (components.childElementCount) article.append(detailSection(t('questions.relatedComponents'), components));

  if (question.blockingTasks?.length) {
    const tasks = document.createElement('div'); tasks.className = 'question-detail-links';
    for (const task of question.blockingTasks) {
      const row = safe('div', 'question-blocked-task');
      row.append(safe('span', '', `${task.closureKey} · ${task.version}`), taskLink(task));
      tasks.append(row);
    }
    article.append(detailSection(t('questions.blocks'), tasks));
  }
  if (question.tasks?.length) {
    const tasks = document.createElement('div'); tasks.className = 'question-detail-links';
    for (const task of question.tasks) tasks.append(taskLink(task));
    article.append(detailSection(t('questions.relatedTasks'), tasks));
  }
  if (question.state === 'closed' && question.conclusion) article.append(detailSection(t('questions.conclusion'), question.conclusion));

  const contracts = question.contracts ?? [];
  if (contracts.length) {
    const disclosure = document.createElement('details'); disclosure.className = 'question-contracts';
    const summary = safe('summary', '', t('questions.technicalDetailsCount', { count: window.RustKoreI18n.number(contracts.length) }));
    const table = document.createElement('table');
    const head = document.createElement('thead'), headerRow = document.createElement('tr');
    for (const key of ['questions.contractKey', 'questions.contractVersion', 'questions.contractState']) { const th = safe('th', '', t(key)); th.scope = 'col'; headerRow.append(th); }
    head.append(headerRow); table.append(head);
    const body = document.createElement('tbody');
    for (const contract of contracts) { const row = document.createElement('tr'); row.append(safe('th', '', contract.key), safe('td', '', contract.version), safe('td', '', t(`release.${contract.state}`))); body.append(row); }
    table.append(body); disclosure.append(summary, table); article.append(disclosure);
  }

  const actions = safe('div', 'question-detail-actions');
  if (validTopic(question)) {
    const topic = safe('a', 'button', t('questions.discordTopic'));
    topic.href = question.discordTopicUrl; topic.target = '_blank'; topic.rel = 'noreferrer';
    actions.append(topic);
  } else actions.append(safe('p', 'question-no-topic', t('questions.discordPending')));
  const direct = safe('a', 'question-share-link', t('questions.directLink'));
  direct.href = `#question=${encodeURIComponent(question.id)}`; direct.addEventListener('click', () => { selectedId = question.id; });
  actions.append(direct);
  if (canMaintain) { const edit = safe('button', 'button button-quiet', t('questions.edit')); edit.type = 'button'; edit.addEventListener('click', () => openForm(question)); actions.append(edit); }
  article.append(actions);
  if (canMaintain || canReviewCopy) article.append(editorialPanel(question));
  detail.replaceChildren(article);
}

// Editorial copy for public questions. The API enforces maintain/review rules; this panel only mirrors them.
function editorialPanel(question) {
  const disclosure = document.createElement('details'); disclosure.className = 'decision-action question-editorial';
  const panel = safe('section', 'discussion-comments');
  disclosure.append(safe('summary', '', t('editorial.summary')), panel);
  disclosure.addEventListener('toggle', () => { if (disclosure.open && !disclosure.dataset.loaded) { disclosure.dataset.loaded = 'true'; loadEditorial(question.id, panel, disclosure); } });
  return disclosure;
}

async function loadEditorial(id, panel, disclosure) {
  const current = generation;
  panel.setAttribute('aria-busy', 'true');
  panel.replaceChildren(safe('p', 'field-help', t('editorial.loading')));
  try {
    const result = await window.RustKoreUI.request(`/api/architecture/publication-copies/${encodeURIComponent(id)}`, { credentials: 'same-origin' });
    if (current !== generation) return;
    const review = result.review;
    const stateLabel = review ? t(review.approvalState === 'approved' ? 'editorial.approved' : 'editorial.draft') : t('editorial.notReviewed');
    const meta = [`${t('editorial.sourceRevision')} ${result.source.revision}`, stateLabel];
    if (review?.stale) meta.push(t('editorial.stale'));
    const status = safe('p', 'field-help', meta.join(' · '));
    panel.replaceChildren(status);
    for (const entry of result.reviewHistory ?? []) {
      panel.append(safe('p', 'field-help', `${t(`editorial.action.${entry.action}`)} · ${entry.actor} · ${window.RustKoreI18n.dateTime(Number(entry.createdAt))} · ${t('editorial.sourceRevision')} ${entry.sourceRevision}`));
    }
    const form = document.createElement('form'); form.className = 'discussion-form';
    const copy = result.copy ?? { title: '', question: '', discussion: '', conclusion: '', alternatives: [] };
    const translation = result.translation ?? { title: '', question: '', discussion: '', conclusion: '', alternatives: [] };
    const inputs = {};
    for (const [key, label, max] of [['title', 'editorial.titleField', 200], ['question', 'editorial.questionField', 2000], ['discussion', 'editorial.discussionField', 2000], ['conclusion', 'editorial.conclusionField', 2000]]) {
      const wrap = safe('label', 'field'), control = key === 'title' ? document.createElement('input') : document.createElement('textarea');
      control.name = `en-${key}`; control.autocomplete = 'off'; control.maxLength = max; control.value = copy[key] ?? ''; inputs[key] = control;
      wrap.append(safe('span', '', t(label)), control); form.append(wrap);
    }
    const alternatives = result.source.alternatives.map((option) => {
      const wrap = safe('label', 'field'), control = document.createElement('input'); control.name = `en-alternative-${option.id}`; control.autocomplete = 'off'; control.maxLength = 200;
      control.value = copy.alternatives?.find((entry) => entry.id === option.id)?.title ?? '';
      wrap.append(safe('span', '', `${t('editorial.alternativeField')} · ${option.title}`), control); form.append(wrap);
      return { id: option.id, control };
    });
    panel.append(safe('h4', '', t('editorial.portugueseCopy')));
    const translationInputs = {};
    for (const [key, label, max] of [['title', 'editorial.ptTitleField', 200], ['question', 'editorial.ptQuestionField', 2000], ['discussion', 'editorial.ptDiscussionField', 4000], ['conclusion', 'editorial.ptConclusionField', 2000]]) {
      const wrap = safe('label', 'field'), control = key === 'title' ? document.createElement('input') : document.createElement('textarea');
      control.name = `pt-BR-${key}`; control.autocomplete = 'off'; control.maxLength = max; control.value = translation[key] ?? ''; translationInputs[key] = control;
      wrap.append(safe('span', '', t(label)), control); form.append(wrap);
    }
    const translationAlternatives = result.source.alternatives.map((option) => {
      const wrap = safe('label', 'field'), control = document.createElement('input'); control.name = `pt-BR-alternative-${option.id}`; control.autocomplete = 'off'; control.maxLength = 200;
      control.value = translation.alternatives?.find((entry) => entry.id === option.id)?.title ?? '';
      wrap.append(safe('span', '', `${t('editorial.ptAlternativeField')} · ${option.title}`), control); form.append(wrap);
      return { id: option.id, control };
    });
    panel.append(safe('p', 'field-help', result.translationReview?.current ? t('editorial.translationCurrent') : t('editorial.translationNeedsReview')));
    const approvalWrap = safe('label', 'field'), approvalReference = document.createElement('input');
    approvalReference.name = 'authorizationReference'; approvalReference.autocomplete = 'off'; approvalReference.maxLength = 500;
    approvalReference.value = [...(result.reviewHistory ?? [])].reverse().find((entry) => entry.action === 'approved')?.authorizationReference ?? '';
    approvalWrap.append(safe('span', '', t('editorial.authorizationReference')), approvalReference); form.append(approvalWrap);
    const formStatus = safe('p', 'field-help'), buttons = safe('div', 'button-row');
    const save = safe('button', 'button button-small', t('editorial.save')); save.type = 'submit';
    const approve = safe('button', 'button button-small button-quiet', t('editorial.approve')); approve.type = 'button';
    save.disabled = !canMaintain; approve.disabled = !canReviewCopy;
    buttons.append(save, approve); form.append(formStatus, buttons); panel.append(form);
    const submit = async (action) => {
      save.disabled = approve.disabled = true;
      try {
        const session = await window.RustKoreUI.getSession({ refresh: true });
        if (action === 'approve' && !approvalReference.value.trim()) throw new Error(t('editorial.authorizationReferenceRequired'));
        const body = { action, sourceRevision: result.source.revision, authorizationReference: action === 'approve' ? approvalReference.value.trim() : '', copy: { title: inputs.title.value, question: inputs.question.value, discussion: inputs.discussion.value, conclusion: inputs.conclusion.value, alternatives: alternatives.filter((entry) => entry.control.value.trim()).map((entry) => ({ id: entry.id, title: entry.control.value.trim() })) }, translation: { title: translationInputs.title.value, question: translationInputs.question.value, discussion: translationInputs.discussion.value, conclusion: translationInputs.conclusion.value, alternatives: translationAlternatives.filter((entry) => entry.control.value.trim()).map((entry) => ({ id: entry.id, title: entry.control.value.trim() })) } };
        const saved = await window.RustKoreUI.request(`/api/architecture/publication-copies/${encodeURIComponent(id)}`, { method: 'PUT', credentials: 'same-origin', body: JSON.stringify(body) }, { csrfToken: session?.csrfToken ?? '', csrfHeader: 'x-csrf-token' });
        formStatus.textContent = action === 'approve' ? t('editorial.approvedDone', { count: saved.resumedEvents ?? 0 }) : t('editorial.draftSaved');
        disclosure.dataset.loaded = ''; loadEditorial(id, panel, disclosure);
      } catch (error) { formStatus.textContent = error.message; }
      finally { save.disabled = !canMaintain; approve.disabled = !canReviewCopy; }
    };
    form.addEventListener('submit', (event) => { event.preventDefault(); void submit('save'); });
    approve.addEventListener('click', () => void submit('approve'));
  } catch (error) {
    if (current !== generation) return;
    disclosure.dataset.loaded = '';
    panel.replaceChildren(safe('p', 'field-help', error.message));
  } finally {
    panel.setAttribute('aria-busy', 'false');
  }
}

function render() { renderList(); renderDetail(); }

function selectQuestion(id, updateUrl) {
  if (!questions.some((question) => question.id === id)) return;
  selectedId = id;
  if (updateUrl) history.replaceState(null, '', `#question=${encodeURIComponent(id)}`);
  render();
  if (window.matchMedia('(max-width: 760px)').matches) detail.focus({ preventScroll: true });
  else document.getElementById(`question-${CSS.escape(id)}`)?.scrollIntoView({ block: 'nearest' });
}

function openForm(question = null) {
  form.reset();
  const publicationFields = form.querySelector('[data-question-publication-copy]');
  publicationFields.hidden = Boolean(question);
  for (const name of ['publicationTitle', 'publicationQuestion', 'publicationDiscussion', 'publicationPtTitle', 'publicationPtQuestion', 'authorizationReference']) form.elements[name].required = !question;
  form.elements.primaryTheme.value = question?.primaryTheme ?? 'product_ux';
  form.elements.secondaryTheme.value = question?.secondaryTheme ?? '';
  for (const name of ['publicationPtTitle', 'publicationPtQuestion', 'publicationPtDiscussion', 'publicationPtConclusion']) form.elements[name].value = '';
  form.querySelector('[data-question-publication-translation]').hidden = Boolean(question);
  form.elements.publicationConclusion.required = !question && form.elements.state.value === 'closed';
  form.elements.id.value = question?.id ?? '';
  form.elements.expectedRevision.value = question?.revision ?? '';
  form.elements.title.value = question?.title ?? '';
  form.elements.description.value = question?.description ?? '';
  form.elements.discordTopicUrl.value = question?.discordTopicUrl ?? '';
  form.elements.componentIds.value = (question?.components ?? []).map((item) => item.id).join(', ');
  form.elements.taskIds.value = (question?.tasks ?? []).map((item) => item.id).join(', ');
  form.elements.state.value = question?.state ?? 'open';
  form.elements.conclusion.value = question?.conclusion ?? '';
  dialog.showModal();
}

function onHashChange() {
  const id = questionIdFromHash();
  if (id && questions.some((question) => question.id === id)) selectQuestion(id, false);
}

function showFilteredStatus() { render(); }
search?.addEventListener('input', showFilteredStatus);
stateFilter?.addEventListener('change', showFilteredStatus);
blockingFilter?.addEventListener('change', showFilteredStatus);
topicFilter?.addEventListener('change', showFilteredStatus);
addButton?.addEventListener('click', () => openForm());
backButton?.addEventListener('click', () => {
  selectedId = null;
  if (questionIdFromHash()) history.replaceState(null, '', `${location.pathname}${location.search}`);
  render();
  list.querySelector('.question-row')?.focus();
});
document.querySelectorAll('[data-question-close]').forEach((button) => button.addEventListener('click', () => dialog.close()));
form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = { title: form.elements.title.value, description: form.elements.description.value, discordTopicUrl: form.elements.discordTopicUrl.value, componentIds: values(form.elements.componentIds.value), taskIds: values(form.elements.taskIds.value), state: form.elements.state.value, conclusion: form.elements.conclusion.value, primaryTheme: form.elements.primaryTheme.value, secondaryTheme: form.elements.secondaryTheme.value || null };
  const id = form.elements.id.value;
  if (id) payload.expectedRevision = Number(form.elements.expectedRevision.value);
  else {
    payload.publicationCopy = { title: form.elements.publicationTitle.value, question: form.elements.publicationQuestion.value, discussion: form.elements.publicationDiscussion.value, conclusion: form.elements.publicationConclusion.value, alternatives: [] };
    payload.publicationTranslation = { title: form.elements.publicationPtTitle.value, question: form.elements.publicationPtQuestion.value, discussion: form.elements.publicationPtDiscussion.value, conclusion: form.elements.publicationPtConclusion.value, alternatives: [] };
    payload.authorizationReference = form.elements.authorizationReference.value;
  }
  try {
    const session = await window.RustKoreUI.getSession({ refresh: true });
    const response = await fetch(id ? `/api/architecture/questions/${encodeURIComponent(id)}` : '/api/architecture/questions', { method: id ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': session?.csrfToken ?? '' }, body: JSON.stringify(payload), credentials: 'same-origin' });
    if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || t('questions.saveError')); }
    dialog.close();
    await load(await window.RustKoreUI.getSessionContext());
    showNotice(t('questions.saved'));
  } catch (error) { showNotice(error.message); }
});
form?.elements.state?.addEventListener('change', () => {
  if (!form.elements.id.value) form.elements.publicationConclusion.required = form.elements.state.value === 'closed';
});
window.addEventListener('hashchange', onHashChange);
window.addEventListener('rustkore:accountcontextchange', (event) => { load({ session: event.detail?.session ? { authenticated: true } : null }); });
window.addEventListener('rustkore:languagechange', render);
window.matchMedia('(max-width: 760px)').addEventListener('change', render);
window.RustKoreUI?.getSessionContext().then(load).catch(() => load({ session: null }));
