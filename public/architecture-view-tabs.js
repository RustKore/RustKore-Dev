const viewTabs = [...document.querySelectorAll('button[data-architecture-view]')];
const viewSection = document.querySelector('.architecture-questions');
const accessNote = document.getElementById('decisions-access-note');
const signInText = document.getElementById('decisions-access-signin');
const publicQuestionsText = document.getElementById('decisions-access-public');
// Null until the account state is known, so signed-in visitors never see a sign-in prompt while it loads.
let visitor = null;

// The sign-in prompt only applies to anonymous visitors. Public questions are visible without signing in,
// so the copy says so whenever that list is on screen.
function syncAccessNote(view = document.body.dataset.architectureView) {
  if (!accessNote) return;
  const publicQuestionsShown = Boolean(viewSection && !viewSection.hidden);
  if (signInText) signInText.hidden = publicQuestionsShown;
  if (publicQuestionsText) publicQuestionsText.hidden = !publicQuestionsShown;
  accessNote.hidden = view !== 'decisions' || visitor !== true;
}

function setArchitectureView(view, { updateUrl = true } = {}) {
  if (!['map', 'flows', 'decisions'].includes(view)) view = 'map';
  document.body.dataset.architectureView = view;
  for (const tab of viewTabs) {
    const selected = tab.dataset.architectureView === view;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  syncAccessNote(view);
  window.dispatchEvent(new CustomEvent('rustkore:architectureviewchange', { detail: { view } }));
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.set('view', view);
    history.replaceState(null, '', url);
  }
}

for (const tab of viewTabs) {
  tab.addEventListener('click', () => setArchitectureView(tab.dataset.architectureView));
  tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = viewTabs.indexOf(tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? viewTabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : viewTabs.length - 1)) % viewTabs.length;
    viewTabs[next].focus();
    setArchitectureView(viewTabs[next].dataset.architectureView);
  });
}

window.addEventListener('rustkore:accountcontextchange', () => setArchitectureView(document.body.dataset.architectureView, { updateUrl: false }));
function applyAccountContext(context) { visitor = context?.status === 'visitor'; syncAccessNote(); }
window.addEventListener('rustkore:accountcontextchange', (event) => applyAccountContext(event.detail));
window.RustKoreUI?.getSessionContext().then(applyAccountContext).catch(() => applyAccountContext({ status: 'unavailable' }));
if (viewSection) new MutationObserver(() => syncAccessNote()).observe(viewSection, { attributes: true, attributeFilter: ['hidden'] });
window.addEventListener('popstate', () => setArchitectureView(new URL(location.href).searchParams.get('view'), { updateUrl: false }));
window.addEventListener('rustkore:languagechange', () => setArchitectureView(document.body.dataset.architectureView, { updateUrl: false }));
const initialUrl = new URL(location.href);
const initialView = initialUrl.searchParams.get('view') ?? (initialUrl.hash.startsWith('#question=') ? 'decisions' : null);
setArchitectureView(initialView, { updateUrl: false });
