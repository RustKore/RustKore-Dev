export function architectureEnglishText(kind: string, id: string, field: string, value: string): string;
export function architectureEnglishText(kind: string, id: string, field: string, value: string[]): string[];
export function architectureDiscussionTitle(id: string, sourceTitle: string): string;
export function architectureDiscussionQuestion(id: string, sourceQuestion: string): string;
export const architectureDiscussionQuestions: Record<string, string>;
export const architectureDecisionTranslations: Record<string, Record<string, unknown>>;
export const architectureAlternativeTranslations: Record<string, Record<string, unknown>>;
