export function hasUnintegratedAcceptedContributions(items) {
	return Array.isArray(items) && items.some(item => item?.effectiveStatus === "accepted");
}
