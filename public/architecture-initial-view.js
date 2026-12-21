(() => {
	const url = new URL(window.location.href);
	const requestedView = url.searchParams.get('view') ?? (url.hash.startsWith('#question=') ? 'decisions' : 'map');
	if (['map', 'flows', 'decisions'].includes(requestedView)) document.documentElement.dataset.architectureInitialView = requestedView;
})();
