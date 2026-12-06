export function createRequestGate() {
	let current = 0;
	return {
		invalidate() { current += 1; },
		async run(load, onSuccess, onError) {
			const request = ++current;
			try {
				const value = await load();
				if (request === current) onSuccess(value);
				return request === current;
			} catch (error) {
				if (request === current) onError(error);
				return false;
			}
		},
	};
}

export function closeHelpForInternalRoute(destination, current, { close, focus }) {
	if (destination.origin !== current.origin || destination.pathname !== current.pathname) return false;
	close();
	if (destination.hash) focus(destination);
	return true;
}

const guidanceActionAttributes = [
	"data-guidance-route", "data-guidance-open", "data-guidance-category", "data-guidance-copy",
	"data-guidance-permalink", "data-guidance-client-topic", "data-guidance-retry", "data-guidance-hint-retry", "data-guidance-catalog-retry", "data-guidance-results",
];

export function findGuidanceActionTarget(start) {
	for (let node = start; node; node = node.parentElement) {
		if (guidanceActionAttributes.some(attribute => node.hasAttribute(attribute))) return node;
	}
	return null;
}

export function findGuidanceTopicContainer(start, fallback) {
	for (let node = start; node; node = node.parentElement) {
		if (node.classList?.contains("guidance-topic-view") || node.hasAttribute("data-guidance-content") || node.hasAttribute("data-guidance-client-content")) return node;
	}
	return fallback;
}
