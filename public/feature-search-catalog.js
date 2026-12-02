export function createFeatureCatalogLoader(loadCatalog) {
	let cachedKey = null, cachedCatalog = null, generation = 0;
	const pending = new Map();
	return {
		load(key) {
			if (cachedCatalog && cachedKey === key) return Promise.resolve(cachedCatalog);
			if (pending.has(key)) return pending.get(key);
			const requestedGeneration = generation;
			const request = Promise.resolve().then(() => loadCatalog(key)).then((catalog) => {
				if (requestedGeneration === generation) { cachedKey = key; cachedCatalog = catalog; }
				return catalog;
			}).finally(() => { if (pending.get(key) === request) pending.delete(key); });
			pending.set(key, request);
			return request;
		},
		invalidate() {
			generation += 1; cachedKey = null; cachedCatalog = null; pending.clear();
		},
	};
}
