export function resetQuestionSessionView({ resetState, list, detail, statusLine, addButton, dialog, workspace, backButton, setSummary, showEmptyDetail }) {
	resetState();
	list.replaceChildren();
	detail.replaceChildren();
	statusLine.textContent = '';
	if (addButton) addButton.hidden = true;
	if (dialog?.open) dialog.close();
	workspace.classList.remove('has-selection');
	backButton.hidden = true;
	setSummary();
	showEmptyDetail();
}
