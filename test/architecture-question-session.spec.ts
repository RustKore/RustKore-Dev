import { describe, expect, it, vi } from 'vitest';
import { resetQuestionSessionView } from '../public/architecture-question-session.js';

describe('architecture question session changes', () => {
	it('clears private view data and mutation controls before loading the next identity', () => {
		const state = { questions: [{ id: 'private-record' }], selectedId: 'private-record', canMaintain: true, canReviewCopy: true };
		const list = { replaceChildren: vi.fn() };
		const detail = { replaceChildren: vi.fn() };
		const statusLine = { textContent: '1 result' };
		const addButton = { hidden: false };
		const dialog = { open: true, close: vi.fn() };
		const workspace = { classList: { remove: vi.fn() } };
		const backButton = { hidden: false };
		const summary = {
			questions: { textContent: '8' }, closures: { textContent: '5' }, approved: { textContent: '2' }, pending: { textContent: '3' },
			revoked: { hidden: false }, revokedCount: { textContent: '1' },
		};
		const showEmptyDetail = vi.fn();

		resetQuestionSessionView({
			resetState: () => Object.assign(state, { questions: [], selectedId: '', canMaintain: false, canReviewCopy: false }),
			list, detail, statusLine, addButton, dialog, workspace, backButton, summary, showEmptyDetail,
		});

		expect(state).toEqual({ questions: [], selectedId: '', canMaintain: false, canReviewCopy: false });
		expect(list.replaceChildren).toHaveBeenCalledOnce();
		expect(detail.replaceChildren).toHaveBeenCalledOnce();
		expect(statusLine.textContent).toBe('');
		expect(addButton.hidden).toBe(true);
		expect(dialog.close).toHaveBeenCalledOnce();
		expect(workspace.classList.remove).toHaveBeenCalledWith('has-selection');
		expect(backButton.hidden).toBe(true);
		expect(summary).toMatchObject({ questions: { textContent: '—' }, closures: { textContent: '—' }, approved: { textContent: '—' }, pending: { textContent: '—' }, revoked: { hidden: true }, revokedCount: { textContent: '—' } });
		expect(showEmptyDetail).toHaveBeenCalledOnce();
	});
});
