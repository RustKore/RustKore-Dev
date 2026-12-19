export function resetQuestionSessionView({ resetState, list, detail, statusLine, addButton, dialog, workspace, backButton, summary, showEmptyDetail }) {
	resetState();
	list.replaceChildren();
	detail.replaceChildren();
	statusLine.textContent = '';
	if (addButton) addButton.hidden = true;
	if (dialog?.open) dialog.close();
	workspace.classList.remove('has-selection');
	backButton.hidden = true;
	for (const value of [summary.questions, summary.closures, summary.approved, summary.pending]) value.textContent = '—';
	if (summary.revoked) { summary.revoked.hidden = true; summary.revokedCount.textContent = '—'; }
	showEmptyDetail();
}
