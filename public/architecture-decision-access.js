const editableStatuses = new Set(["draft", "discussion"]);

export function decisionAccess(item, permissions = {}, collaboratorId = null) {
	const status = item.workflowStatus || item.status || "discussion";
	const isAuthor = Boolean(collaboratorId && item.author_id === collaboratorId);
	const canCollaborate = Boolean(permissions.collaborate);
	const canReview = Boolean(permissions.review);
	const canReviewPrivateDraft = status === "draft" && item.visibility === "private" && canCollaborate && (isAuthor || canReview);
	const canEdit = editableStatuses.has(status) && canCollaborate && (isAuthor || canReview);
	const reviewOutcomes = status === "approved"
		? ["superseded"]
		: status === "discussion"
			? ["deferred", "rejected", "superseded"]
			: [];
	return {
		canEdit,
		canReviewPrivateDraft,
		canResolve: canReview && reviewOutcomes.length > 0,
		reviewOutcomes,
		canApply: status === "approved" && Boolean(permissions.maintain),
	};
}
