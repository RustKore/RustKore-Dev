const t = (key) => window.RustKoreI18n?.t(key) ?? key;
const list = document.getElementById('questions-list');
const dialog = document.getElementById('question-dialog');
const form = document.getElementById('question-form');
const notice = document.getElementById('architecture-notice');
let canMaintain = false;
let questions = [];
const safe = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; };
const values = (text) => text.split(',').map((item) => item.trim()).filter(Boolean);
const showNotice = (message) => { if (!notice) return; notice.textContent = message; notice.hidden = false; };

async function load() {
  try {
    const response = await fetch('/api/architecture/questions', { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(t('questions.loadError'));
    const data = await response.json(); questions = data.questions ?? []; canMaintain = data.permissions?.maintain === true;
    document.getElementById('add-question').hidden = !canMaintain;
    render();
  } catch (error) { list.replaceChildren(safe('p', 'field-help', error.message)); }
}
function render() {
  list.replaceChildren();
  if (!questions.length) { list.append(safe('p', 'field-help', t('questions.empty'))); return; }
  for (const question of questions) {
    const card = safe('article', 'question-card');
    const top = safe('div', 'question-card-heading');
    top.append(safe('h3', '', question.title), safe('span', `question-state question-state-${question.state}`, t(question.state === 'open' ? 'questions.open' : 'questions.closed')));
    card.append(top, safe('p', 'question-description', question.description));
    const related = safe('p', 'question-related');
    for (const component of question.components ?? []) { const label = safe('span', 'question-component', component.name); label.title = component.id; related.append(label); }
    for (const task of question.tasks ?? []) { const link = safe('a', '', task.title || task.id); link.href = `/#task/${encodeURIComponent(task.id)}`; related.append(link); }
    if (related.childElementCount) card.append(related);
    const actions = safe('div', 'question-card-actions');
    const topic = safe('a', 'text-link', t('questions.discordTopic')); topic.href = question.discordTopicUrl; topic.target = '_blank'; topic.rel = 'noreferrer'; actions.append(topic);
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
document.getElementById('add-question')?.addEventListener('click', () => openForm());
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
    dialog.close(); await load(); showNotice(t('questions.saved'));
  } catch (error) { showNotice(error.message); }
});
load();
window.addEventListener('rustkore:languagechange', render);
