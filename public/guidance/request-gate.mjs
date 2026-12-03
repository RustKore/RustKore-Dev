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
