const t = (key) => window.RustKoreI18n?.t(key) ?? key;
const section = document.querySelector('.architecture-questions');
const list = document.getElementById('questions-list');
const addButton = document.getElementById('add-question');
const dialog = document.getElementById('question-dialog');
const form = document.getElementById('question-form');
const notice = document.getElementById('architecture-notice');
let canMaintain = false;
let questions = [];
// Bumped on every session change so responses from an earlier session cannot repaint restricted content.
let generation = 0;
const safe = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; };
const values = (text) => text.split(',').map((item) => item.trim()).filter(Boolean);
const showNotice = (message) => { if (!notice) return; notice.textContent = message; notice.hidden = false; };

function hideSection() {
  generation += 1;
  questions = [];
  canMaintain = false;
  list.replaceChildren();
  if (addButton) addButton.hidden = true;
  if (dialog?.open) dialog.close();
  section.hidden = true;
}

async function load(sessionContext) {
  const current = ++generation;
  const authenticated = Boolean(sessionContext?.session?.authenticated);
  if (!authenticated) { hideSection(); return; }
  // Visitors never reach this point, so no protected request is made for them.
  section.hidden = false;
  list.replaceChildren(safe('p', '', t('common.loading')));
  try {
    const response = await fetch('/api/architecture/questions', { headers: { accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
    if (current !== generation) return;
    if (!response.ok) { hideSection(); return; }
    const data = await response.json();
    if (current !== generation) return;
    questions = data.questions ?? [];
    canMaintain = data.permissions?.maintain === true;
    addButton.hidden = !canMaintain;
    render();
  } catch {
    if (current !== generation) return;
    hideSection();
  }
}

function render() {
  list.replaceChildren();
  if (!questions.length) { list.append(safe('p', 'field-help', t('questions.empty'))); return; }
  const blocking = questions.filter(q => q.blockingTasks?.length);
  if (blocking.length) list.append(safe('h3', 'section-kicker', t('release.blockingDevelopment')));
  for (const question of [...blocking, ...questions.filter(q => !q.blockingTasks?.length)]) {
    if (blocking.length && question === questions.filter(q => !q.blockingTasks?.length)[0])
      list.append(safe('h3', 'section-kicker', t('release.otherQuestions')));
    const card = safe('article', 'question-card'); card.id = 'question-' + question.id;
    const top = safe('div', 'question-card-heading');
    top.append(safe('h3', '', question.title), safe('span', `question-state question-state-${question.state}`, t(question.state === 'open' ? 'questions.open' : 'questions.closed')));
    card.append(top, safe('p', 'question-description', question.description));
    const related = safe('p', 'question-related');
    for (const component of question.components ?? []) { const label = safe('span', 'question-component', component.name); label.title = component.id; related.append(label); }
    for (const task of question.tasks ?? []) { const link = safe('a', '', task.title || task.id); link.href = `/#task/${encodeURIComponent(task.id)}`; related.append(link); }
    if (related.childElementCount) card.append(related);
    for (const contract of question.contracts ?? []) {
      card.append(safe('p', 'field-help', `${contract.key} · ${contract.version} · ${t('release.' + contract.state)}`));
    }
    for (const task of question.blockingTasks ?? []) {
      const line = safe('p', 'dependency-note', `${t('release.requiredContract')} ${task.closureKey} · ${task.version} — `);
      const link = safe('a', 'text-link', task.title || task.id);
      link.href = `/#task/${encodeURIComponent(task.id)}`; line.append(link); card.append(line);
    }
    const actions = safe('div', 'question-card-actions');
    if (question.discordTopicUrl && /^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}$/.test(question.discordTopicUrl)) {
      const topic = safe('a', 'text-link', t('questions.discordTopic')); topic.href = question.discordTopicUrl; topic.target = '_blank'; topic.rel = 'noreferrer'; actions.append(topic);
    } else actions.append(safe('span', 'field-help', t('release.noTopic')));
    if (question.state === 'closed' && question.conclusion) card.append(safe('p', 'question-conclusion', question.conclusion));
    if (canMaintain) { const edit = safe('button', 'text-button', t('questions.edit')); edit.type = 'button'; edit.addEventListener('click', () => openForm(question)); actions.append(edit); }
    card.append(actions); list.append(card);
  }
}
function openForm(question = null) {
  form.reset();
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
addButton?.addEventListener('click', () => openForm());
document.querySelectorAll('[data-question-close]').forEach((button) => button.addEventListener('click', () => dialog.close()));
form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = { title: form.elements.title.value, description: form.elements.description.value, discordTopicUrl: form.elements.discordTopicUrl.value, componentIds: values(form.elements.componentIds.value), taskIds: values(form.elements.taskIds.value), state: form.elements.state.value, conclusion: form.elements.conclusion.value };
  const id = form.elements.id.value;
  if (id) payload.expectedRevision = Number(form.elements.expectedRevision.value);
  try {
    const session = await window.RustKoreUI.getSession({ refresh: true });
    const response = await fetch(id ? `/api/architecture/questions/${encodeURIComponent(id)}` : '/api/architecture/questions', { method: id ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': session?.csrfToken ?? '' }, body: JSON.stringify(payload) });
    if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || t('questions.saveError')); }
    dialog.close();
    await load(await window.RustKoreUI.getSessionContext());
    showNotice(t('questions.saved'));
  } catch (error) { showNotice(error.message); }
});
window.addEventListener('rustkore:accountcontextchange', (event) => { load({ session: event.detail?.session ? { authenticated: true } : null }); });
window.addEventListener('rustkore:languagechange', render);
window.RustKoreUI?.getSessionContext().then(load).catch(hideSection);
