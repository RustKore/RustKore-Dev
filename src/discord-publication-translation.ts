import type { DecisionEmbedContent } from './discord-events';
import { sha256Json } from '../integrations/discord/architecture-publication-approval.js';

export type VerifiedPortuguesePublication = DecisionEmbedContent & { sourceContentSha256: string; sourceRevision: number };
const exactObjectKeys = (value: unknown, keys: readonly string[]) => !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join('|') === [...keys].sort().join('|');

/** A translation is usable only for the exact approved English publication copy and copy revision assessed. */
export async function verifyCurrentPortuguesePublication(input: {
	copyJson: unknown; copySha256: unknown; copyApprovalState: unknown; copySourceRevision: unknown; copySourceSha256: unknown; currentSourceSha256: unknown;
	translationLocale: unknown; translationJson: unknown; translationSha256: unknown; translationSourceRevision: unknown; translationSourceContentSha256: unknown;
	assessmentJson: unknown; assessmentSha256: unknown;
}): Promise<VerifiedPortuguesePublication | null> {
	if (typeof input.copyJson !== 'string' || typeof input.copySha256 !== 'string' || input.copyApprovalState !== 'approved' ||
		typeof input.copySourceSha256 !== 'string' || typeof input.currentSourceSha256 !== 'string' || input.copySourceSha256 !== input.currentSourceSha256 ||
		input.translationLocale !== 'pt-BR' || typeof input.translationJson !== 'string' || typeof input.translationSha256 !== 'string' ||
		input.translationSourceContentSha256 !== input.copySha256 || Number(input.translationSourceRevision) !== Number(input.copySourceRevision) ||
		typeof input.assessmentJson !== 'string' || typeof input.assessmentSha256 !== 'string') return null;
	try {
		const copy = JSON.parse(input.copyJson), translated = JSON.parse(input.translationJson), assessment = JSON.parse(input.assessmentJson);
		if (await sha256Json(copy) !== input.copySha256 || await sha256Json(translated) !== input.translationSha256 || await sha256Json(assessment) !== input.assessmentSha256) return null;
		const keys = ['title','question','discussion','conclusion','alternatives'];
		if (!exactObjectKeys(copy,keys) || !exactObjectKeys(translated,keys) ||
			![copy,translated].every((item:any)=>typeof item.title==='string'&&typeof item.question==='string'&&typeof item.discussion==='string'&&typeof item.conclusion==='string'&&Array.isArray(item.alternatives)) ||
			translated.alternatives.length !== copy.alternatives.length) return null;
		if (!copy.alternatives.every((item:any)=>exactObjectKeys(item,['id','title'])&&typeof item.id==='string'&&item.id&&typeof item.title==='string'&&item.title.trim()) ||
			!translated.alternatives.every((item:any,index:number)=>exactObjectKeys(item,['id','title'])&&typeof item.id==='string'&&typeof item.title==='string'&&item.title.trim()&&item.id===copy.alternatives[index].id)) return null;
		const automatedAssessment=assessment?.kind==='automated_semantic'&&assessment?.result==='equivalent'&&typeof assessment?.agent==='string'&&Boolean(assessment.agent)&&typeof assessment?.policyVersion==='string'&&typeof assessment?.evidence==='string'&&Boolean(assessment.evidence.trim())&&assessment.englishContentSha256===input.copySha256&&assessment.translationContentSha256===input.translationSha256;
		const humanAssessment=assessment?.kind==='human_editorial_review'&&assessment?.result==='equivalent'&&typeof assessment?.reviewerId==='string'&&Boolean(assessment.reviewerId)&&Number.isSafeInteger(assessment?.reviewedAt)&&typeof assessment?.authorizationReference==='string'&&Boolean(assessment.authorizationReference.trim())&&assessment.sourceContentSha256===input.copySha256&&assessment.translationContentSha256===input.translationSha256;
		if (!automatedAssessment&&!humanAssessment) return null;
		return {title:translated.title,problem:translated.question,discussion:translated.discussion,conclusion:translated.conclusion||null,
			alternatives:translated.alternatives.map((item:any)=>({id:item.id,title:item.title})),sourceContentSha256:input.copySha256,sourceRevision:Number(input.copySourceRevision)};
	} catch { return null; }
}
