const viewTabs = [...document.querySelectorAll('button[data-architecture-view]')];

function setArchitectureView(view, { updateUrl = true } = {}) {
  if (!['map', 'flows', 'decisions'].includes(view)) view = 'map';
  document.body.dataset.architectureView = view;
  for (const tab of viewTabs) {
    const selected = tab.dataset.architectureView === view;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  // The document attribute exists only to paint the requested decision view before
  // JavaScript initializes. Once the tabs own the view state, it must not override
  // a later user selection (for example, returning from a question to the C4 map).
  document.documentElement.removeAttribute('data-architecture-initial-view');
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
window.addEventListener('popstate', () => setArchitectureView(new URL(location.href).searchParams.get('view'), { updateUrl: false }));
window.addEventListener('rustkore:languagechange', () => setArchitectureView(document.body.dataset.architectureView, { updateUrl: false }));
const initialUrl = new URL(location.href);
const initialView = initialUrl.searchParams.get('view') ?? (initialUrl.hash.startsWith('#question=') ? 'decisions' : null);
setArchitectureView(initialView, { updateUrl: false });
