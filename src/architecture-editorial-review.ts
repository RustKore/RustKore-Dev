import reviewPack from '../integrations/discord/architecture-editorial-review-pack.json';
import { sha256Json } from '../integrations/discord/architecture-publication-approval.js';
import {
	EDITORIAL_AUTO_POLICY_VERSION,
	EDITORIAL_AUTO_VALIDATOR_ID,
	validateSourceExactEditorialProposal,
} from './architecture-editorial-auto-review';

type EditorialIdentity = { collaboratorId: string; githubLogin: string; sessionHash: string };
type EditorialHooks = {
	requireWrite(request: Request, identity: EditorialIdentity): Promise<void>;
	authorize(identity: EditorialIdentity, capability: 'review' | 'maintain'): Promise<unknown>;
};
type EditorialProposal = {
	officialRecord: { ptBR: { title: string; problem: string }; en: { title: string; problem: string } };
	discordCopy: {
		title: string;
		question: string;
		discussion: string;
		conclusion: string;
		alternatives: Array<{ sourceIndex: number; title: string }>;
	};
	evidence: string[];
	horizon: string;
	formalUnits: string;
	rationale: string;
};

const response = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const now = () => Math.floor(Date.now() / 1000);
const randomId = () => crypto.randomUUID();
export function canResumeEditorialPackageImport(existingSha256: string, currentSha256: string, compatibleSha256: unknown): boolean {
	return existingSha256 === currentSha256 || (Array.isArray(compatibleSha256) && compatibleSha256.includes(existingSha256));
}
const safeJson = (value: unknown, fallback: unknown = null) => {
	try {
		return JSON.parse(String(value ?? ''));
	} catch {
		return fallback;
	}
};
const text = (value: unknown, label: string, max: number, empty = false) => {
	if (empty && (value == null || value === '')) return '';
	if (typeof value !== 'string' || !value.trim() || value.length > max)
		throw new Error(`${label} must be a non-empty string (maximum ${max} characters)`);
	return value.trim();
};
const isRecord = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const publicIdPattern = /^D\d{2}$/;
const shaPattern = /^[a-f0-9]{64}$/;
const operationPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const EDITORIAL_SEMANTIC_POLICY_VERSION = 'grounded-semantic-v1';
const semanticTranslationSnapshotMatchesSql = (assessmentAlias = 'si', decisionIdExpression = 'd.id') => `(
  (${assessmentAlias}.translation_revision IS NULL AND NOT EXISTS(
    SELECT 1 FROM architecture_decision_translations current_translation WHERE current_translation.decision_id=${decisionIdExpression} AND current_translation.locale='en'
  ))
  OR EXISTS(
    SELECT 1 FROM architecture_decision_translations current_translation
    WHERE current_translation.decision_id=${decisionIdExpression} AND current_translation.locale='en'
      AND current_translation.source_revision IS ${assessmentAlias}.translation_revision
      AND current_translation.title IS ${assessmentAlias}.translation_title
      AND current_translation.problem IS ${assessmentAlias}.translation_problem
      AND current_translation.conclusion IS ${assessmentAlias}.translation_conclusion
  )
)`;
const delegatedApprovalSnapshotMatchesSql = (proposalAlias = 'p', decisionAlias = 'd') => `EXISTS(
  SELECT 1
  FROM architecture_editorial_delegated_approval_items delegated_item
  JOIN architecture_editorial_semantic_assessment_items semantic_item
    ON semantic_item.operation_id=delegated_item.semantic_operation_id
   AND semantic_item.batch_id=delegated_item.batch_id
   AND semantic_item.decision_id=delegated_item.decision_id
  WHERE delegated_item.operation_id=${proposalAlias}.review_operation_id
    AND delegated_item.batch_id=${proposalAlias}.batch_id
    AND delegated_item.decision_id=${proposalAlias}.decision_id
    AND delegated_item.proposal_sha256=${proposalAlias}.proposal_sha256
    AND delegated_item.result='approved'
    AND semantic_item.result='ready_for_editorial_approval'
    AND semantic_item.proposal_sha256=${proposalAlias}.proposal_sha256
    AND semantic_item.source_revision=${decisionAlias}.revision
    AND semantic_item.source_sha256=${proposalAlias}.source_sha256
    AND ${semanticTranslationSnapshotMatchesSql('semantic_item', `${decisionAlias}.id`)}
)`;
const boundedOperationDetail = (value: string) => Array.from(value).slice(0, 1000).join('');
const pack = reviewPack as any;

export function normalizeEditorialProposal(value: unknown): EditorialProposal {
	if (!isRecord(value) || !isRecord(value.officialRecord) || !isRecord(value.discordCopy))
		throw new Error('An official record and Discord copy proposal are required');
	const officialRecord = value.officialRecord;
	const ptBR = isRecord(officialRecord.ptBR) ? officialRecord.ptBR : null;
	const en = isRecord(officialRecord.en) ? officialRecord.en : null;
	const copy = value.discordCopy;
	if (!ptBR || !en || !Array.isArray(copy.alternatives) || copy.alternatives.length > 20)
		throw new Error('Bilingual official text and mapped Discord alternatives are required');
	const seen = new Set<number>();
	const alternatives = copy.alternatives
		.map((entry: any) => {
			if (
				!isRecord(entry) ||
				!Number.isInteger(entry.sourceIndex) ||
				entry.sourceIndex < 0 ||
				entry.sourceIndex > 19 ||
				seen.has(entry.sourceIndex)
			)
				throw new Error('Each alternative must map to a unique source position');
			seen.add(entry.sourceIndex);
			return { sourceIndex: entry.sourceIndex, title: text(entry.title, 'Alternative title', 200) };
		})
		.sort((left: { sourceIndex: number }, right: { sourceIndex: number }) => left.sourceIndex - right.sourceIndex);
	if (!Array.isArray(value.evidence) || value.evidence.length > 50) throw new Error('Evidence must contain at most 50 references');
	const evidence = value.evidence.map((entry: unknown) => {
		const reference = text(entry, 'Evidence reference', 500);
		let parsed: URL;
		try {
			parsed = new URL(reference);
		} catch {
			throw new Error('Evidence references must be absolute HTTPS links');
		}
		if (parsed.protocol !== 'https:') throw new Error('Evidence references must use HTTPS');
		return reference;
	});
	return {
		officialRecord: {
			ptBR: { title: text(ptBR.title, 'Portuguese title', 200), problem: text(ptBR.problem, 'Portuguese question', 4000) },
			en: { title: text(en.title, 'English title', 200), problem: text(en.problem, 'English question', 4000) },
		},
		discordCopy: {
			title: text(copy.title, 'Discord title', 200),
			question: text(copy.question, 'Discord question', 2000),
			discussion: text(copy.discussion, 'Discord discussion', 4000, true),
			conclusion: text(copy.conclusion, 'Discord conclusion', 2000, true),
			alternatives,
		},
		evidence,
		horizon: text(value.horizon ?? 'Not assigned', 'Implementation horizon', 160),
		formalUnits: text(value.formalUnits ?? 'Not recorded', 'Formal units', 1000, true),
		rationale: text(value.rationale ?? '', 'Editorial rationale', 2000, true),
	};
}

export function sourceAlternativesMatch(snapshot: unknown, current: Array<{ title: string }>): boolean {
	if (typeof snapshot !== 'string') return current.length === 0;
	const segments = snapshot
		.split(/;\s*(?=\*\*)/)
		.map((segment) => segment.trim())
		.filter(Boolean);
	return (
		segments.length === current.length &&
		segments.every((segment, index) => {
			const title = current[index]?.title;
			return Boolean(title) && segment.startsWith(`**${title}** — `);
		})
	);
}

async function currentQuestion(db: D1Database, id: string) {
	const decision = await db
		.prepare(
			`SELECT d.id,d.title,d.problem,d.decision_class AS decisionClass,d.status,d.visibility,d.question_state AS questionState,d.conclusion,d.revision,d.discord_topic_url AS discordTopicUrl,a.canonical_id AS canonicalId
    FROM architecture_decisions d LEFT JOIN decision_identity_associations a ON a.decision_id=d.id
    WHERE d.id=? AND d.visibility='public' AND d.question_state IS NOT NULL`,
		)
		.bind(id)
		.first<any>();
	if (!decision) return null;
	const [alternatives, translation, copy] = await Promise.all([
		db.prepare('SELECT id,title FROM architecture_alternatives WHERE decision_id=? ORDER BY position,id LIMIT 20').bind(id).all<any>(),
		db
			.prepare(
				"SELECT source_revision AS sourceRevision,title,problem,conclusion FROM architecture_decision_translations WHERE decision_id=? AND locale='en'",
			)
			.bind(id)
			.first<any>(),
		db
			.prepare(
				'SELECT source_revision AS sourceRevision,source_sha256 AS sourceSha256,content_json AS contentJson,content_sha256 AS contentSha256,approval_state AS approvalState,reviewed_by AS reviewedBy,reviewed_at AS reviewedAt FROM discord_architecture_publication_copies WHERE decision_id=?',
			)
			.bind(id)
			.first<any>(),
	]);
	const source = {
		id: decision.id,
		title: decision.title,
		problem: decision.problem,
		decisionClass: decision.decisionClass,
		conclusion: decision.conclusion ?? null,
		alternatives: alternatives.results.map((item: any) => ({ id: item.id, title: item.title })),
	};
	return {
		decision,
		alternatives: alternatives.results,
		translation,
		copy: copy ? { ...copy, content: safeJson(copy.contentJson, null) } : null,
		source,
		sourceSha256: await sha256Json(source),
	};
}

async function currentQuestions(db: D1Database, ids: string[]) {
	const unique = [...new Set(ids)];
	if (!unique.length || unique.length > 53) return new Map<string, any>();
	const rows = await db
		.prepare(
			`WITH wanted(value) AS (VALUES ${unique.map(() => '(?)').join(',')})
    SELECT d.id,d.title,d.problem,d.decision_class AS decisionClass,d.status,d.visibility,d.question_state AS questionState,d.conclusion,d.revision,d.discord_topic_url AS discordTopicUrl,a.canonical_id AS canonicalId,
      (SELECT json_group_array(json_object('id',x.id,'title',x.title)) FROM (SELECT id,title FROM architecture_alternatives WHERE decision_id=d.id ORDER BY position,id LIMIT 20) x) AS alternativesJson,
      t.source_revision AS translationRevision,t.title AS englishTitle,t.problem AS englishProblem,t.conclusion AS englishConclusion,
      c.source_revision AS copyRevision,c.source_sha256 AS copySourceSha,c.content_json AS copyJson,c.content_sha256 AS copySha,c.approval_state AS copyApproval,c.reviewed_by AS copyReviewer,c.reviewed_at AS copyReviewedAt
    FROM architecture_decisions d LEFT JOIN decision_identity_associations a ON a.decision_id=d.id
    LEFT JOIN architecture_decision_translations t ON t.decision_id=d.id AND t.locale='en'
    LEFT JOIN discord_architecture_publication_copies c ON c.decision_id=d.id
    WHERE (d.id IN (SELECT value FROM wanted) OR a.canonical_id IN (SELECT value FROM wanted)) AND d.visibility='public' AND d.question_state IS NOT NULL`,
		)
		.bind(...unique)
		.all<any>();
	const result = new Map<string, any>();
	for (const row of rows.results) {
		const alternatives = safeJson(row.alternativesJson, []);
		const decision = { ...row };
		const source = {
			id: row.id,
			title: row.title,
			problem: row.problem,
			decisionClass: row.decisionClass,
			conclusion: row.conclusion ?? null,
			alternatives: alternatives.map((item: any) => ({ id: item.id, title: item.title })),
		};
		const item = {
			decision,
			alternatives,
			translation:
				row.translationRevision == null
					? null
					: {
							sourceRevision: row.translationRevision,
							title: row.englishTitle,
							problem: row.englishProblem,
							conclusion: row.englishConclusion,
						},
			copy:
				row.copyJson == null
					? null
					: {
							sourceRevision: row.copyRevision,
							sourceSha256: row.copySourceSha,
							contentJson: row.copyJson,
							contentSha256: row.copySha,
							approvalState: row.copyApproval,
							reviewedBy: row.copyReviewer,
							reviewedAt: row.copyReviewedAt,
							content: safeJson(row.copyJson, null),
						},
			source,
			sourceSha256: null,
		};
		result.set(row.id, item);
		if (row.canonicalId) result.set(row.canonicalId, item);
	}
	await Promise.all(
		[...result.values()].map(async (current) => {
			current.sourceSha256 = await sha256Json(current.source);
		}),
	);
	return result;
}

function batchItem(entry: any, current: any, batchId: string) {
	const sourceAlternativeCount = current.alternatives.length;
	const previousCount = entry.previousEnglish.alternatives.length;
	const mappingConflict =
		entry.discordCopy.alternatives.length > 0 &&
		(entry.discordCopy.alternatives.length !== sourceAlternativeCount ||
			previousCount !== sourceAlternativeCount ||
			!sourceAlternativesMatch(entry.sourceSnapshot.alternatives, current.alternatives));
	const sourceConflict = current.decision.title !== entry.sourceSnapshot.title || current.decision.problem !== entry.sourceSnapshot.problem;
	const proposal: EditorialProposal = normalizeEditorialProposal({
		officialRecord: entry.officialProposal,
		discordCopy: {
			...entry.discordCopy,
			alternatives: entry.discordCopy.alternatives.map((title: string, sourceIndex: number) => ({ sourceIndex, title })),
		},
		evidence: entry.evidence,
		horizon: entry.horizon || 'Not assigned',
		formalUnits: entry.formalUnits || 'Not recorded',
		rationale: entry.rationale || '',
	});
	return {
		batchId,
		decisionId: current.decision.id,
		sourceRevision: Number(current.decision.revision),
		sourceSha256: current.sourceSha256,
		proposal,
		reviewState: sourceConflict || mappingConflict ? 'stale' : 'pending',
		staleReason: sourceConflict
			? 'The official title or question changed after the semantic pack was prepared.'
			: mappingConflict
				? 'The proposed alternatives no longer map unambiguously to the source alternatives.'
				: '',
	};
}

async function reviewView(db: D1Database) {
	const rows = await db
		.prepare(
			`SELECT p.batch_id AS batchId,b.package_id AS packageId,b.package_sha256 AS packageSha256,b.prepared_as AS preparedAs,b.imported_by AS importedBy,b.imported_at AS importedAt,COALESCE(importer.github_login,importer.name,'Authenticated account') AS importedByLabel,
      p.decision_id AS decisionId,p.source_revision AS sourceRevision,p.source_sha256 AS sourceSha256,p.proposal_json AS proposalJson,p.proposal_sha256 AS proposalSha256,p.prepared_at AS preparedAt,
      p.review_state AS reviewState,p.review_method AS reviewMethod,p.reviewed_at AS reviewedAt,p.review_result AS reviewResult,p.review_rationale AS reviewRationale,p.review_authorization_reference AS reviewAuthorizationReference,p.applied_at AS appliedAt,p.publication_state AS publicationState,p.last_error AS lastError,
      d.id,d.title AS currentTitle,d.problem AS currentProblem,d.decision_class AS decisionClass,d.conclusion,d.revision AS currentRevision,d.question_state AS questionState,d.status AS officialStatus,d.discord_topic_url AS discordTopicUrl,a.canonical_id AS canonicalId,
      (SELECT json_group_array(json_object('id',x.id,'title',x.title)) FROM (SELECT id,title FROM architecture_alternatives WHERE decision_id=d.id ORDER BY position,id LIMIT 20) x) AS alternativesJson,
      t.source_revision AS currentEnglishRevision,t.title AS currentEnglishTitle,t.problem AS currentEnglishProblem,t.conclusion AS currentEnglishConclusion,
      c.content_json AS currentCopyJson,c.content_sha256 AS currentCopySha256,c.approval_state AS currentCopyApproval,
      COALESCE((SELECT o.status FROM discord_event_outbox o WHERE o.entity_type='decision' AND o.entity_id=d.id AND o.destination_key='discussions' ORDER BY o.aggregate_revision DESC,o.created_at DESC LIMIT 1),'not_queued') AS latestOutboxState,
      COALESCE(r.github_login,r.name,'Authorized reviewer') AS reviewerLabel,
      (SELECT ai.result FROM architecture_editorial_automated_review_items ai WHERE ai.batch_id=p.batch_id AND ai.decision_id=p.decision_id AND ai.proposal_sha256=p.proposal_sha256 AND ai.source_revision=p.source_revision AND ai.source_sha256=p.source_sha256 ORDER BY ai.created_at DESC,ai.operation_id DESC LIMIT 1) AS automatedReviewStatus,
      (SELECT op.validator_id FROM architecture_editorial_automated_review_items ai JOIN architecture_editorial_automated_review_operations op ON op.id=ai.operation_id WHERE ai.batch_id=p.batch_id AND ai.decision_id=p.decision_id AND ai.proposal_sha256=p.proposal_sha256 AND ai.source_revision=p.source_revision AND ai.source_sha256=p.source_sha256 ORDER BY ai.created_at DESC,ai.operation_id DESC LIMIT 1) AS automatedReviewValidatorId,
      (SELECT si.result FROM architecture_editorial_semantic_assessment_items si WHERE si.batch_id=p.batch_id AND si.decision_id=p.decision_id AND si.proposal_sha256=p.proposal_sha256 AND si.source_revision=p.source_revision AND si.source_sha256=p.source_sha256 ORDER BY si.created_at DESC,si.operation_id DESC LIMIT 1) AS semanticAssessmentResult,
      (SELECT sop.evaluator_id FROM architecture_editorial_semantic_assessment_items si JOIN architecture_editorial_semantic_assessment_operations sop ON sop.id=si.operation_id WHERE si.batch_id=p.batch_id AND si.decision_id=p.decision_id AND si.proposal_sha256=p.proposal_sha256 AND si.source_revision=p.source_revision AND si.source_sha256=p.source_sha256 ORDER BY si.created_at DESC,si.operation_id DESC LIMIT 1) AS semanticEvaluatorId
    FROM architecture_editorial_review_proposals p JOIN architecture_editorial_review_batches b ON b.id=p.batch_id
    JOIN architecture_decisions d ON d.id=p.decision_id LEFT JOIN decision_identity_associations a ON a.decision_id=d.id
    LEFT JOIN architecture_decision_translations t ON t.decision_id=d.id AND t.locale='en'
    LEFT JOIN discord_architecture_publication_copies c ON c.decision_id=d.id
    LEFT JOIN collaborators r ON r.id=p.reviewed_by
		LEFT JOIN collaborators importer ON importer.id=b.imported_by
    WHERE d.visibility='public' AND d.question_state IS NOT NULL ORDER BY b.imported_at DESC,a.canonical_id,p.decision_id`,
		)
		.all<any>();
	const historyRows = await db
		.prepare(
			`SELECT h.batch_id AS batchId,h.decision_id AS decisionId,h.action,h.source_revision AS sourceRevision,h.source_sha256 AS sourceSha256,h.proposal_sha256 AS proposalSha256,h.actor_id AS actorId,h.actor_label AS actorLabel,h.operation_id AS operationId,h.rationale,h.created_at AS createdAt,p.actor_role AS actorRole,p.origin_kind AS originKind,p.origin_label AS originLabel,p.origin_reference AS originReference FROM architecture_editorial_proposal_history h LEFT JOIN architecture_editorial_proposal_provenance p ON p.history_id=h.id ORDER BY h.created_at DESC,h.id DESC LIMIT 1500`,
		)
		.all<any>();
	const historyByKey = new Map<string, any[]>();
	for (const history of historyRows.results) {
		history.provenanceStatus = history.originKind ? 'recorded' : 'not-recorded-at-the-time';
		const key = `${history.batchId}:${history.decisionId}`;
		const historyItems = historyByKey.get(key) ?? [];
		historyItems.push(history);
		historyByKey.set(key, historyItems);
	}
	const items = await Promise.all(
		rows.results.map(async (row: any) => {
			const alternatives = safeJson(row.alternativesJson, []);
			const source = {
				id: row.decisionId,
				title: row.currentTitle,
				problem: row.currentProblem,
				decisionClass: row.decisionClass,
				conclusion: row.conclusion ?? null,
				alternatives: alternatives.map((entry: any) => ({ id: entry.id, title: entry.title })),
			};
			const currentSourceSha256 = await sha256Json(source);
			const currentTranslation =
				row.currentEnglishRevision == null
					? null
					: {
							sourceRevision: row.currentEnglishRevision,
							title: row.currentEnglishTitle,
							problem: row.currentEnglishProblem,
							conclusion: row.currentEnglishConclusion,
						};
			const currentSourceBundleSha256 = await sha256Json({ source, translation: currentTranslation });
			const proposed = safeJson(row.proposalJson, null);
			const stale = currentSourceSha256 !== row.sourceSha256;
			const currentCopy = safeJson(row.currentCopyJson, null);
			const publicationState = row.appliedAt
				? row.latestOutboxState === 'published'
					? 'published'
					: ['failed', 'blocked', 'disabled'].includes(row.latestOutboxState)
						? 'failed'
						: 'pending'
				: row.publicationState;
			return {
				batchId: row.batchId,
				packageId: row.packageId,
				packageSha256: row.packageSha256,
				preparedAs: row.preparedAs,
				importedBy: row.importedBy,
				importedByLabel: row.importedByLabel,
				preparedAt: row.preparedAt,
				decisionId: row.decisionId,
				canonicalId: row.canonicalId,
				title: row.currentTitle,
				sourceRevision: row.sourceRevision,
				currentRevision: row.currentRevision,
				sourceSha256: row.sourceSha256,
				currentSourceSha256,
				currentSourceBundleSha256,
				stale,
				staleReason: stale ? 'The public source record changed after this proposal was prepared.' : '',
				reviewState: stale && ['pending', 'approved'].includes(row.reviewState) ? 'stale' : row.reviewState,
				reviewResult: row.reviewResult,
				reviewMethod: row.reviewMethod,
				automatedReview: row.automatedReviewStatus
					? { result: row.automatedReviewStatus, validatorId: row.automatedReviewValidatorId }
					: null,
				semanticAssessment: row.semanticAssessmentResult
					? { result: row.semanticAssessmentResult, evaluatorId: row.semanticEvaluatorId }
					: null,
				reviewRationale: row.reviewRationale,
				reviewedAt: row.reviewedAt,
				reviewerLabel: row.reviewedAt ? row.reviewerLabel : '',
				reviewAuthorizationReference: row.reviewAuthorizationReference,
				appliedAt: row.appliedAt,
				publicationState,
				latestOutboxState: row.latestOutboxState,
				lastError: row.lastError,
				officialRecordCurrent: {
					ptBR: { title: row.currentTitle, problem: row.currentProblem },
					en: row.currentEnglishTitle ? { title: row.currentEnglishTitle, problem: row.currentEnglishProblem } : null,
				},
				officialRecordProposed: proposed?.officialRecord ?? null,
				discordCopyCurrent: currentCopy,
				discordCopyProposed: proposed?.discordCopy ?? null,
				alternativeLabels: alternatives.map((entry: any, index: number) => ({ sourceIndex: index, title: entry.title })),
				evidence: proposed?.evidence ?? [],
				horizon: proposed?.horizon ?? 'Not assigned',
				formalUnits: proposed?.formalUnits ?? 'Not recorded',
				rationale: proposed?.rationale ?? '',
				recordUrl: `https://rustkore.dev/architecture.html#question=${encodeURIComponent(row.decisionId)}`,
				discordTopicUrl: row.discordTopicUrl,
				proposalSha256: row.proposalSha256,
				history: (historyByKey.get(`${row.batchId}:${row.decisionId}`) ?? []).reverse(),
			};
		}),
	);
	const counts = {
		total: items.length,
		pending: 0,
		approved: 0,
		rejected: 0,
		changesRequested: 0,
		stale: 0,
		applied: 0,
		published: 0,
		publicationPending: 0,
		publicationFailed: 0,
	};
	for (const item of items) {
		const state = item.reviewState;
		if (state === 'pending') counts.pending++;
		if (state === 'approved') counts.approved++;
		if (state === 'rejected') counts.rejected++;
		if (state === 'changes_requested') counts.changesRequested++;
		if (state === 'stale') counts.stale++;
		if (['applied', 'publication_pending', 'published'].includes(state)) counts.applied++;
		if (item.latestOutboxState === 'published' && item.appliedAt) counts.published++;
		if (item.appliedAt && ['pending', 'processing', 'uncertain'].includes(item.latestOutboxState)) counts.publicationPending++;
		if (item.appliedAt && ['failed', 'blocked', 'disabled'].includes(item.latestOutboxState)) counts.publicationFailed++;
	}
	return { counts, items };
}

export async function architectureEditorialReviewApi(
	request: Request,
	db: D1Database,
	identity: EditorialIdentity | null,
	hooks: EditorialHooks,
): Promise<Response | null> {
	const url = new URL(request.url),
		path = url.pathname;
	if (!path.startsWith('/api/architecture/editorial-review')) return null;
	if (!identity) return response({ error: 'Forbidden' }, 403);
	const canMaintain = await hooks.authorize(identity, 'maintain').then(
		() => true,
		() => false,
	);
	const canReview = await hooks.authorize(identity, 'review').then(
		() => true,
		() => false,
	);
	if (request.method === 'GET' && path === '/api/architecture/editorial-review') {
		if (!canMaintain && !canReview) return response({ error: 'Forbidden' }, 403);
		const view = await reviewView(db);
		return response({ ...view, permissions: { maintain: canMaintain, review: canReview } });
	}
	const semanticOperationMatch = path.match(/^\/api\/architecture\/editorial-review\/semantic-assess\/([0-9a-f-]{36})$/i);
	if (request.method === 'GET' && semanticOperationMatch) {
		if (!canMaintain && !canReview) return response({ error: 'Forbidden' }, 403);
		const operation = await db
			.prepare(
				'SELECT id,actor_id AS operatorId,authorization_reference AS authorizationReference,evaluator_id AS evaluatorId,evaluator_identity_source AS evaluatorIdentitySource,tool_name AS toolName,model_name AS modelName,policy_version AS policyVersion,payload_sha256 AS payloadSha256,created_at AS createdAt FROM architecture_editorial_semantic_assessment_operations WHERE id=?',
			)
			.bind(semanticOperationMatch[1])
			.first<any>();
		if (!operation) return response({ error: 'Semantic assessment not found' }, 404);
		const items = await db
			.prepare(
				"SELECT i.batch_id AS batchId,i.decision_id AS decisionId,i.proposal_sha256 AS proposalSha256,i.source_revision AS sourceRevision,i.source_sha256 AS sourceSha256,i.source_bundle_sha256 AS sourceBundleSha256,i.bilingual_equivalence AS bilingualEquivalence,i.source_fidelity AS sourceFidelity,i.discord_consistency AS discordConsistency,i.human_required AS humanRequired,i.result,i.findings_json AS findingsJson,i.findings_sha256 AS findingsSha256,i.created_at AS createdAt FROM architecture_editorial_semantic_assessment_items i JOIN architecture_decisions d ON d.id=i.decision_id WHERE i.operation_id=? AND d.visibility='public' AND d.question_state IS NOT NULL ORDER BY i.decision_id",
			)
			.bind(semanticOperationMatch[1])
			.all<any>();
		return response({ ...operation, items: items.results.map((item: any) => ({ ...item, findings: safeJson(item.findingsJson, {}) })) });
	}
	const delegatedOperationMatch = path.match(/^\/api\/architecture\/editorial-review\/authorized-automated-approve\/([0-9a-f-]{36})$/i);
	if (request.method === 'GET' && delegatedOperationMatch) {
		if (!canMaintain && !canReview) return response({ error: 'Forbidden' }, 403);
		const operation = await db
			.prepare(
				'SELECT id,semantic_operation_id AS semanticOperationId,actor_id AS operatorId,authorization_reference AS authorizationReference,policy_version AS policyVersion,payload_sha256 AS payloadSha256,created_at AS createdAt FROM architecture_editorial_delegated_approval_operations WHERE id=?',
			)
			.bind(delegatedOperationMatch[1])
			.first<any>();
		if (!operation) return response({ error: 'Delegated approval not found' }, 404);
		const items = await db
			.prepare(
				"SELECT i.batch_id AS batchId,i.decision_id AS decisionId,i.proposal_sha256 AS proposalSha256,i.source_revision AS sourceRevision,i.source_sha256 AS sourceSha256,i.semantic_operation_id AS semanticOperationId,i.result,i.created_at AS createdAt FROM architecture_editorial_delegated_approval_items i JOIN architecture_decisions d ON d.id=i.decision_id WHERE i.operation_id=? AND d.visibility='public' AND d.question_state IS NOT NULL ORDER BY i.decision_id",
			)
			.bind(delegatedOperationMatch[1])
			.all<any>();
		return response({ ...operation, items: items.results });
	}

	if (path === '/api/architecture/editorial-review/import' && request.method === 'POST') {
		if (!canMaintain) return response({ error: 'Forbidden' }, 403);
		try {
			await hooks.requireWrite(request, identity);
			const body = await request.json<any>(),
				authorizationReference = text(body.authorizationReference, 'Authorization reference', 500);
			if (body.packageId !== pack.packageId || !Array.isArray(pack.entries) || pack.entries.length !== 53)
				return response({ error: 'The reviewed public package is unavailable or invalid' }, 409);
			const packageSha256 = await sha256Json(pack),
				existing = await db
					.prepare('SELECT id,package_sha256 AS packageSha256 FROM architecture_editorial_review_batches WHERE package_id=?')
					.bind(pack.packageId)
					.first<any>();
			if (existing && !canResumeEditorialPackageImport(existing.packageSha256, packageSha256, pack.compatiblePackageSha256))
				return response({ error: 'This package ID already exists with different content' }, 409);
			const batchId = existing?.id ?? randomId(),
				timestamp = now();
			if (!existing)
				await db
					.prepare(
						'INSERT INTO architecture_editorial_review_batches(id,package_id,package_sha256,prepared_by,prepared_as,imported_by,imported_at,authorization_reference) VALUES(?,?,?,NULL,?,?,?,?)',
					)
					.bind(batchId, pack.packageId, packageSha256, pack.preparedAs, identity.collaboratorId, timestamp, authorizationReference)
					.run();
			const currentById = await currentQuestions(
				db,
				pack.entries.map((entry: any) => entry.canonicalId),
			);
			const prepared = [];
			for (const entry of pack.entries) {
				if (!publicIdPattern.test(entry.canonicalId)) continue;
				const current = currentById.get(entry.canonicalId);
				if (!current) continue;
				const record = { id: current.decision.id };
				const item = batchItem(entry, current, batchId),
					proposalJson = JSON.stringify(item.proposal),
					proposalSha256 = await sha256Json(item.proposal);
				const state = item.reviewState;
				prepared.push({
					item,
					statements: [
						db
							.prepare(
								`INSERT INTO architecture_editorial_review_proposals(batch_id,decision_id,source_revision,source_sha256,proposal_json,proposal_sha256,prepared_by,prepared_as,prepared_at,review_state,last_error,updated_at)
            VALUES(?,?,?,?,?,?,NULL,?,?,?, ?,?) ON CONFLICT(batch_id,decision_id) DO NOTHING`,
							)
							.bind(
								batchId,
								record.id,
								item.sourceRevision,
								item.sourceSha256,
								proposalJson,
								proposalSha256,
								pack.preparedAs,
								timestamp,
								state,
								item.staleReason,
								timestamp,
							),
						db
							.prepare(
								`INSERT INTO architecture_editorial_proposal_history(id,batch_id,decision_id,action,source_revision,source_sha256,proposal_sha256,actor_id,actor_label,origin_claim,origin_reference,rationale,created_at)
								SELECT ?,?,?,?,?,?, ?,?,?,?,?,?,? WHERE changes()=1`,
							)
							.bind(
								randomId(),
								batchId,
								record.id,
								'imported',
								item.sourceRevision,
								item.sourceSha256,
								proposalSha256,
								identity.collaboratorId,
								identity.githubLogin,
								pack.preparedAs,
								packageSha256,
								item.staleReason,
								timestamp,
							),
					],
				});
			}
			const chunks = [];
			for (let index = 0; index < prepared.length; index += 20) chunks.push(prepared.slice(index, index + 20));
			for (const chunk of chunks) await db.batch(chunk.flatMap((entry: any) => entry.statements));
			const view = await reviewView(db);
			const importedCount = view.items.filter((item: any) => item.batchId === batchId).length;
			return response(
				{ imported: !existing, idempotent: Boolean(existing), batchId, importedCount, expectedCount: 53, ...view },
				importedCount === 53 ? (existing ? 200 : 201) : 207,
			);
		} catch (error) {
			return response(
				{ error: error instanceof Error ? error.message : 'Editorial package import failed' },
				/Forbidden|session|authoriz/i.test(String(error)) ? 403 : 400,
			);
		}
	}

	const proposalMatch = path.match(/^\/api\/architecture\/editorial-review\/([^/]+)\/([^/]+)$/);
	if (proposalMatch && request.method === 'PUT') {
		if (!canMaintain) return response({ error: 'Forbidden' }, 403);
		try {
			await hooks.requireWrite(request, identity);
			const [, batchId, decisionId] = proposalMatch,
				body = await request.json<any>(),
				proposal = normalizeEditorialProposal(body.proposal);
			const current = await currentQuestion(db, decisionId);
			if (
				!current ||
				Number(body.expectedRevision) !== Number(current.decision.revision) ||
				body.expectedSourceSha256 !== current.sourceSha256
			)
				return response({ error: 'The official record changed. Reload and reconcile this proposal before saving.' }, 409);
			const prior = await db
				.prepare('SELECT proposal_sha256 AS proposalSha256 FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=?')
				.bind(batchId, decisionId)
				.first<any>();
			if (!prior || body.expectedProposalSha256 !== prior.proposalSha256)
				return response({ error: 'The proposal changed in another session. Reload before saving.' }, 409);
			const proposalSha256 = await sha256Json(proposal),
				operationId = randomId(),
				timestamp = now();
			const result = await db.batch([
				db
					.prepare(
						`UPDATE architecture_editorial_review_proposals SET source_revision=?,source_sha256=?,proposal_json=?,proposal_sha256=?,prepared_by=?,prepared_as=?,prepared_at=?,review_state='pending',review_method='legacy_unknown',reviewed_by=NULL,reviewed_at=NULL,reviewed_content_sha256=NULL,review_result=NULL,review_rationale='',review_authorization_reference='',review_operation_id=NULL,updated_at=?,last_error='' WHERE batch_id=? AND decision_id=? AND proposal_sha256=? AND EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=? AND d.visibility='public' AND d.revision=?)`,
					)
					.bind(
						current.decision.revision,
						current.sourceSha256,
						JSON.stringify(proposal),
						proposalSha256,
						identity.collaboratorId,
						identity.githubLogin,
						timestamp,
						timestamp,
						batchId,
						decisionId,
						prior.proposalSha256,
						decisionId,
						current.decision.revision,
					),
				db
					.prepare(
						`INSERT INTO architecture_editorial_proposal_history(id,batch_id,decision_id,action,source_revision,source_sha256,proposal_sha256,actor_id,actor_label,operation_id,rationale,created_at)
							SELECT ?,?,?, 'edited',?,?,?,?,?,?,?,? WHERE changes()=1`,
					)
					.bind(
						randomId(),
						batchId,
						decisionId,
						current.decision.revision,
						current.sourceSha256,
						proposalSha256,
						identity.collaboratorId,
						identity.githubLogin,
						operationId,
						text(body.rationale ?? '', 'Edit rationale', 2000, true),
						timestamp,
					),
			]);
			return result[0].meta.changes === 1
				? response({ saved: true, proposalSha256, operationId })
				: response({ error: 'The proposal changed before it could be saved' }, 409);
		} catch (error) {
			return response(
				{ error: error instanceof Error ? error.message : 'Proposal could not be saved' },
				/Forbidden|session|authoriz/i.test(String(error)) ? 403 : 400,
			);
		}
	}

	if (path === '/api/architecture/editorial-review/automated-validate' && request.method === 'POST') {
		if (!canReview) return response({ error: 'Forbidden' }, 403);
		try {
			await hooks.requireWrite(request, identity);
			const body = await request.json<any>(),
				operationId = text(body.operationId, 'Operation ID', 36);
			if (!operationPattern.test(operationId)) return response({ error: 'Operation ID must be a UUID v4' }, 400);
			const authorizationReference = text(body.authorizationReference, 'Authorization reference', 500);
			if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 53)
				return response({ error: 'Select between one and 53 proposals' }, 400);
			const requested = body.items.map((item: any) => ({
				batchId: text(item.batchId, 'Batch ID', 36),
				decisionId: text(item.decisionId, 'Decision ID', 100),
				proposalSha256: text(item.proposalSha256, 'Proposal hash', 64),
			}));
			if (
				requested.some((item: any) => !shaPattern.test(item.proposalSha256)) ||
				new Set(requested.map((item: any) => `${item.batchId}:${item.decisionId}`)).size !== requested.length
			)
				return response({ error: 'Selected proposals must be unique and carry valid hashes' }, 400);
			const payloadSha256 = await sha256Json({
				action: 'automated_validate',
				items: requested,
				authorizationReference,
				validatorId: EDITORIAL_AUTO_VALIDATOR_ID,
				policyVersion: EDITORIAL_AUTO_POLICY_VERSION,
			});
			const priorOperation = await db
				.prepare(
					'SELECT payload_sha256 AS payloadSha256,actor_id AS actorId,authorization_reference AS authorizationReference,validator_id AS validatorId,policy_version AS policyVersion FROM architecture_editorial_automated_review_operations WHERE id=?',
				)
				.bind(operationId)
				.first<any>();
			if (priorOperation) {
				if (priorOperation.payloadSha256 !== payloadSha256)
					return response({ error: 'Operation ID was already used for a different request' }, 409);
				const saved = await db
					.prepare(
						'SELECT batch_id AS batchId,decision_id AS decisionId,proposal_sha256 AS proposalSha256,result,evidence_json AS evidenceJson FROM architecture_editorial_automated_review_items WHERE operation_id=? ORDER BY decision_id',
					)
					.bind(operationId)
					.all<any>();
				const savedByKey = new Map(saved.results.map((item: any) => [`${item.batchId}:${item.decisionId}`, item]));
				const results = requested.map((item: any) => {
					const persisted = savedByKey.get(`${item.batchId}:${item.decisionId}`);
					return persisted
						? {
								...item,
								result: persisted.result,
								evidence: safeJson(persisted.evidenceJson, {}),
							}
						: {
								...item,
								result: 'conflict',
								evidence: { conflict: 'The persisted validation result is incomplete; retry with a new operation ID.' },
							};
				});
				return response({
					operationId,
					validatorId: priorOperation.validatorId,
					policyVersion: priorOperation.policyVersion,
					operatorId: priorOperation.actorId,
					authorizationReference: priorOperation.authorizationReference,
					idempotent: true,
					results,
					officialRecordsChanged: false,
					discordPublished: false,
				});
			}
			const ids = requested.map((item: any) => item.decisionId),
				currentById = await currentQuestions(db, ids),
				proposalRowsResult = await db
					.prepare(
						`SELECT batch_id AS batchId,decision_id AS decisionId,source_revision AS sourceRevision,source_sha256 AS sourceSha256,proposal_json AS proposalJson,proposal_sha256 AS proposalSha256,review_state AS reviewState FROM architecture_editorial_review_proposals WHERE decision_id IN (${ids.map(() => '?').join(',')})`,
					)
					.bind(...ids)
					.all<any>(),
				proposalByKey = new Map(proposalRowsResult.results.map((row: any) => [`${row.batchId}:${row.decisionId}`, row]));
			const timestamp = now(),
				operationStatement = db
					.prepare(
						'INSERT INTO architecture_editorial_automated_review_operations(id,actor_id,authorization_reference,validator_id,policy_version,payload_sha256,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
					)
					.bind(
						operationId,
						identity.collaboratorId,
						authorizationReference,
						EDITORIAL_AUTO_VALIDATOR_ID,
						EDITORIAL_AUTO_POLICY_VERSION,
						payloadSha256,
						timestamp,
					);
			const results = [];
			const statements: any[] = [operationStatement];
			const guardedResults: Array<{ result: 'validated' | 'requires_human' | 'conflict'; evidence: any }> = [];
			for (const item of requested) {
				const current = currentById.get(item.decisionId),
					row = proposalByKey.get(`${item.batchId}:${item.decisionId}`);
				let result: 'validated' | 'requires_human' | 'conflict', evidence: any;
				if (
					!current ||
					!row ||
					row.reviewState !== 'pending' ||
					row.proposalSha256 !== item.proposalSha256 ||
					Number(row.sourceRevision) !== Number(current.decision.revision) ||
					row.sourceSha256 !== current.sourceSha256
				) {
					result = 'conflict';
					evidence = { conflict: 'Proposal or official source changed; reload before automated validation.' };
				} else {
					const proposal = normalizeEditorialProposal(safeJson(row.proposalJson));
					const validation = validateSourceExactEditorialProposal({
						proposal,
						current: {
							revision: Number(current.decision.revision),
							ptBR: { title: current.decision.title, problem: current.decision.problem },
							en: current.translation,
							alternatives: current.alternatives,
						},
					});
					result = validation.result;
					evidence = validation;
				}
				const evidenceJson = JSON.stringify(evidence),
					evidenceSha256 = await sha256Json(evidence);
				guardedResults.push({ result, evidence });
				statements.push(
					db
						.prepare(
							`INSERT INTO architecture_editorial_automated_review_items(operation_id,batch_id,decision_id,proposal_sha256,source_revision,source_sha256,result,evidence_json,evidence_sha256,created_at)
							 SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_automated_review_operations WHERE id=? AND payload_sha256=?)
							 AND (? <> 'validated' OR EXISTS(
							   SELECT 1 FROM architecture_editorial_review_proposals p JOIN architecture_decisions d ON d.id=p.decision_id
							   WHERE p.batch_id=? AND p.decision_id=? AND p.review_state='pending' AND p.proposal_sha256=?
							     AND p.source_revision=d.revision AND p.source_sha256=? AND d.visibility='public' AND d.question_state IS NOT NULL
							 )) ON CONFLICT(operation_id,batch_id,decision_id) DO NOTHING`,
						)
						.bind(
							operationId,
							item.batchId,
							item.decisionId,
							item.proposalSha256,
							Number(current?.decision.revision ?? row?.sourceRevision ?? 1),
							current?.sourceSha256 ?? row?.sourceSha256 ?? '0'.repeat(64),
							result,
							evidenceJson,
							evidenceSha256,
							timestamp,
							operationId,
							payloadSha256,
							result,
							item.batchId,
							item.decisionId,
							item.proposalSha256,
							row?.sourceSha256 ?? '0'.repeat(64),
						),
				);
				results.push({ ...item, result, evidence });
			}
			for (let start = 0; start < statements.length; start += 100) {
				const saved = await db.batch(statements.slice(start, start + 100));
				const operationOwner = await db
					.prepare('SELECT payload_sha256 AS payloadSha256 FROM architecture_editorial_automated_review_operations WHERE id=?')
					.bind(operationId)
					.first<any>();
				if (operationOwner?.payloadSha256 !== payloadSha256)
					return response({ error: 'Operation ID was already used for a different request' }, 409);
				for (let index = 0; index < saved.length; index++) {
					const resultIndex = start + index - 1;
					if (resultIndex >= 0 && guardedResults[resultIndex]?.result === 'validated' && saved[index].meta.changes !== 1) {
						const existing = await db
							.prepare(
								'SELECT proposal_sha256 AS proposalSha256,result,evidence_json AS evidenceJson FROM architecture_editorial_automated_review_items WHERE operation_id=? AND batch_id=? AND decision_id=?',
							)
							.bind(operationId, requested[resultIndex].batchId, requested[resultIndex].decisionId)
							.first<any>();
						if (existing?.proposalSha256 === requested[resultIndex].proposalSha256) {
							results[resultIndex].result = existing.result;
							results[resultIndex].evidence = safeJson(existing.evidenceJson, {});
						} else {
							results[resultIndex].result = 'conflict';
							results[resultIndex].evidence = {
								conflict: 'The proposal or public source changed during validation; no automated approval was recorded.',
							};
							const evidenceJson = JSON.stringify(results[resultIndex].evidence);
							await db
								.prepare(
									'INSERT INTO architecture_editorial_automated_review_items(operation_id,batch_id,decision_id,proposal_sha256,source_revision,source_sha256,result,evidence_json,evidence_sha256,created_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(operation_id,batch_id,decision_id) DO NOTHING',
								)
								.bind(
									operationId,
									requested[resultIndex].batchId,
									requested[resultIndex].decisionId,
									requested[resultIndex].proposalSha256,
									1,
									'0'.repeat(64),
									'conflict',
									evidenceJson,
									await sha256Json(results[resultIndex].evidence),
									timestamp,
								)
								.run();
						}
					}
				}
			}
			const persistedOperation = await db
				.prepare('SELECT payload_sha256 AS payloadSha256 FROM architecture_editorial_automated_review_operations WHERE id=?')
				.bind(operationId)
				.first<any>();
			if (persistedOperation?.payloadSha256 !== payloadSha256)
				return response({ error: 'Operation ID was already used for a different request' }, 409);
			return response({
				operationId,
				validatorId: EDITORIAL_AUTO_VALIDATOR_ID,
				policyVersion: EDITORIAL_AUTO_POLICY_VERSION,
				operatorId: identity.collaboratorId,
				authorizationReference,
				results,
				officialRecordsChanged: false,
				discordPublished: false,
			});
		} catch (error) {
			return response(
				{ error: error instanceof Error ? error.message : 'Automated editorial validation failed' },
				/Forbidden|session|authoriz/i.test(String(error)) ? 403 : 400,
			);
		}
	}

	if (path === '/api/architecture/editorial-review/semantic-assess' && request.method === 'POST') {
		if (!canReview) return response({ error: 'Forbidden' }, 403);
		let recovery: {
			operationId: string;
			payloadSha256: string;
			authorizationReference: string;
			evaluatorId: string;
			toolName: string;
			modelName: string;
		} | null = null;
		try {
			await hooks.requireWrite(request, identity);
			const body = await request.json<any>(),
				operationId = text(body.operationId, 'Operation ID', 36),
				authorizationReference = text(body.authorizationReference, 'Authorization reference', 500),
				evaluatorId = text(body.evaluatorId, 'Evaluator identity', 120),
				toolName = text(body.toolName, 'Evaluation tool', 120),
				modelName = text(body.modelName ?? '', 'Model name', 120, true);
			if (!operationPattern.test(operationId)) return response({ error: 'Operation ID must be a UUID v4' }, 400);
			if (body.policyVersion !== EDITORIAL_SEMANTIC_POLICY_VERSION)
				return response({ error: 'Unsupported semantic assessment policy version' }, 400);
			if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 53)
				return response({ error: 'Select between one and 53 proposals' }, 400);
			const requested = body.items.map((item: any) => {
				if (
					!isRecord(item) ||
					!isRecord(item.assessment) ||
					!Array.isArray(item.assessment.sources) ||
					!Array.isArray(item.assessment.findings)
				)
					throw new Error('Each item requires a structured assessment, source list, and findings list');
				const assessment = item.assessment;
				const sources = assessment.sources.map((source: any) => {
					if (!isRecord(source)) throw new Error('Assessment sources must be structured records');
					const reference = text(source.reference, 'Source reference', 1000),
						revision = text(source.revision, 'Source revision', 120),
						sha256 = text(source.sha256, 'Source hash', 64);
					let url: URL;
					try {
						url = new URL(reference);
					} catch {
						throw new Error('Assessment source references must be HTTPS URLs');
					}
					if (url.protocol !== 'https:' || !shaPattern.test(sha256))
						throw new Error('Assessment sources need HTTPS references and SHA-256 hashes');
					return { reference, revision, sha256, role: text(source.role, 'Source role', 120) };
				});
				const findings = assessment.findings.map((finding: any) => {
					if (!isRecord(finding)) throw new Error('Assessment findings must be structured records');
					return {
						claim: text(finding.claim, 'Assessment claim', 500),
						evidence: text(finding.evidence, 'Assessment evidence', 2000),
						references: Array.isArray(finding.references)
							? finding.references.map((ref: any) => text(ref, 'Finding source reference', 1000))
							: [],
					};
				});
				const humanReasons = Array.isArray(assessment.humanReasons)
					? assessment.humanReasons.map((reason: any) => text(reason, 'Human review reason', 500))
					: [];
				if (!sources.length || sources.length > 30 || findings.length > 100 || humanReasons.length > 30)
					throw new Error('Assessment source, finding, or human-reason count is outside the supported range');
				const bilingualEquivalence = text(assessment.bilingualEquivalence, 'Bilingual equivalence', 20),
					sourceFidelity = text(assessment.sourceFidelity, 'Source fidelity', 20),
					discordConsistency = text(assessment.discordConsistency, 'Discord consistency', 20);
				if (
					!['equivalent', 'different', 'uncertain'].includes(bilingualEquivalence) ||
					!['faithful', 'divergent', 'uncertain'].includes(sourceFidelity) ||
					!['consistent', 'inconsistent', 'uncertain'].includes(discordConsistency)
				)
					throw new Error('Assessment classifications are invalid');
				return {
					batchId: text(item.batchId, 'Batch ID', 36),
					decisionId: text(item.decisionId, 'Decision ID', 100),
					proposalSha256: text(item.proposalSha256, 'Proposal hash', 64),
					sourceBundleSha256: text(item.sourceBundleSha256, 'Evaluated source bundle hash', 64),
					assessment: { bilingualEquivalence, sourceFidelity, discordConsistency, humanReasons, sources, findings },
				};
			});
			if (
				requested.some((item: any) => !shaPattern.test(item.proposalSha256) || !shaPattern.test(item.sourceBundleSha256)) ||
				new Set(requested.map((item: any) => `${item.batchId}:${item.decisionId}`)).size !== requested.length
			)
				return response({ error: 'Selected proposals must be unique and carry valid hashes' }, 400);
			const payloadSha256 = await sha256Json({
				action: 'semantic_assessment',
				requested,
				authorizationReference,
				evaluatorId,
				toolName,
				modelName,
				policyVersion: EDITORIAL_SEMANTIC_POLICY_VERSION,
			});
			recovery = { operationId, payloadSha256, authorizationReference, evaluatorId, toolName, modelName };
			const prior = await db
				.prepare(
					'SELECT payload_sha256 AS payloadSha256,actor_id AS actorId FROM architecture_editorial_semantic_assessment_operations WHERE id=?',
				)
				.bind(operationId)
				.first<any>();
			if (prior) {
				if (prior.payloadSha256 !== payloadSha256) return response({ error: 'Operation ID was already used for a different request' }, 409);
				const saved = await db
					.prepare(
						'SELECT batch_id AS batchId,decision_id AS decisionId,proposal_sha256 AS proposalSha256,source_revision AS sourceRevision,source_sha256 AS sourceSha256,source_bundle_sha256 AS sourceBundleSha256,result,findings_json AS findingsJson,findings_sha256 AS findingsSha256 FROM architecture_editorial_semantic_assessment_items WHERE operation_id=? ORDER BY decision_id',
					)
					.bind(operationId)
					.all<any>();
				return response({
					operationId,
					operatorId: prior.actorId,
					evaluatorId,
					evaluatorIdentitySource: 'operator_asserted',
					toolName,
					modelName,
					policyVersion: EDITORIAL_SEMANTIC_POLICY_VERSION,
					authorizationReference,
					idempotent: true,
					results: saved.results.map(({ findingsJson, ...item }: any) => ({ ...item, findings: safeJson(findingsJson, {}) })),
					officialRecordsChanged: false,
					discordPublished: false,
				});
			}
			const ids = requested.map((item: any) => item.decisionId),
				currentById = await currentQuestions(db, ids),
				proposals = await db
					.prepare(
						`SELECT batch_id AS batchId,decision_id AS decisionId,source_revision AS sourceRevision,source_sha256 AS sourceSha256,proposal_sha256 AS proposalSha256,review_state AS reviewState FROM architecture_editorial_review_proposals WHERE decision_id IN (${ids.map(() => '?').join(',')})`,
					)
					.bind(...ids)
					.all<any>(),
				proposalByKey = new Map(proposals.results.map((row: any) => [`${row.batchId}:${row.decisionId}`, row]));
			const timestamp = now();
			const statements: any[] = [
				db
					.prepare(
						"INSERT INTO architecture_editorial_semantic_assessment_operations(id,actor_id,authorization_reference,evaluator_id,evaluator_identity_source,tool_name,model_name,policy_version,payload_sha256,created_at) VALUES(?,?,?,?,'operator_asserted',?,?,?,?,?)",
					)
					.bind(
						operationId,
						identity.collaboratorId,
						authorizationReference,
						evaluatorId,
						toolName,
						modelName,
						EDITORIAL_SEMANTIC_POLICY_VERSION,
						payloadSha256,
						timestamp,
					),
			];
			const results: any[] = [];
			for (const item of requested) {
				const current = currentById.get(item.decisionId),
					row = proposalByKey.get(`${item.batchId}:${item.decisionId}`);
				let result: 'ready_for_editorial_approval' | 'requires_human' | 'conflict' = 'requires_human',
					sourceBundleSha256 = item.sourceBundleSha256,
					currentSourceBundleSha256 = '',
					sourceBundleMatches = false;
				if (
					!current ||
					!row ||
					row.reviewState !== 'pending' ||
					row.proposalSha256 !== item.proposalSha256 ||
					Number(row.sourceRevision) !== Number(current.decision.revision) ||
					row.sourceSha256 !== current.sourceSha256
				)
					result = 'conflict';
				else {
					currentSourceBundleSha256 = await sha256Json({ source: current.source, translation: current.translation ?? null });
					sourceBundleMatches = item.sourceBundleSha256 === currentSourceBundleSha256;
					const assessment = item.assessment;
					if (!sourceBundleMatches) result = 'conflict';
					else if (
						assessment.bilingualEquivalence === 'equivalent' &&
						assessment.sourceFidelity === 'faithful' &&
						assessment.discordConsistency === 'consistent' &&
						assessment.humanReasons.length === 0 &&
						assessment.findings.length > 0
					)
						result = 'ready_for_editorial_approval';
				}
				const findings = {
					assessment: item.assessment,
					semanticAssessment: true,
					deterministicProof: false,
					sourceSnapshotMatch: sourceBundleMatches,
					currentSourceBundleSha256,
					humanReasons:
						result === 'conflict' && currentSourceBundleSha256
							? ['The evaluated source bundle no longer matches current official content.']
							: result === 'requires_human'
								? item.assessment.humanReasons.length
									? item.assessment.humanReasons
									: ['Assessment does not establish equivalence, source fidelity, and Discord consistency without ambiguity.']
								: [],
					sourceBundleSha256,
				};
				const findingsSha256 = await sha256Json(findings);
				statements.push(
					db
						.prepare(
							'INSERT INTO architecture_editorial_semantic_assessment_items(operation_id,batch_id,decision_id,proposal_sha256,source_revision,source_sha256,source_bundle_sha256,translation_revision,translation_title,translation_problem,translation_conclusion,bilingual_equivalence,source_fidelity,discord_consistency,human_required,result,findings_json,findings_sha256,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
						)
						.bind(
							operationId,
							item.batchId,
							item.decisionId,
							item.proposalSha256,
							Number(current?.decision.revision ?? row?.sourceRevision ?? 1),
							current?.sourceSha256 ?? row?.sourceSha256 ?? '0'.repeat(64),
							sourceBundleSha256,
							sourceBundleMatches ? (current?.translation?.sourceRevision ?? null) : null,
							sourceBundleMatches ? (current?.translation?.title ?? null) : null,
							sourceBundleMatches ? (current?.translation?.problem ?? null) : null,
							sourceBundleMatches ? (current?.translation?.conclusion ?? null) : null,
							item.assessment.bilingualEquivalence,
							item.assessment.sourceFidelity,
							item.assessment.discordConsistency,
							result === 'requires_human' ? 1 : 0,
							result,
							JSON.stringify(findings),
							findingsSha256,
							timestamp,
						),
				);
				results.push({
					batchId: item.batchId,
					decisionId: item.decisionId,
					proposalSha256: item.proposalSha256,
					sourceRevision: current?.decision.revision ?? null,
					sourceSha256: current?.sourceSha256 ?? null,
					sourceBundleSha256,
					result,
					findingsSha256,
					findings,
				});
			}
			await db.batch(statements);
			return response({
				operationId,
				operatorId: identity.collaboratorId,
				evaluatorId,
				evaluatorIdentitySource: 'operator_asserted',
				toolName,
				modelName,
				policyVersion: EDITORIAL_SEMANTIC_POLICY_VERSION,
				authorizationReference,
				results,
				officialRecordsChanged: false,
				discordPublished: false,
			});
		} catch (error) {
			if (recovery) {
				const prior = await db
					.prepare(
						'SELECT payload_sha256 AS payloadSha256,actor_id AS actorId FROM architecture_editorial_semantic_assessment_operations WHERE id=?',
					)
					.bind(recovery.operationId)
					.first<any>();
				if (prior?.payloadSha256 === recovery.payloadSha256) {
					const saved = await db
						.prepare(
							'SELECT batch_id AS batchId,decision_id AS decisionId,proposal_sha256 AS proposalSha256,source_revision AS sourceRevision,source_sha256 AS sourceSha256,source_bundle_sha256 AS sourceBundleSha256,result,findings_json AS findingsJson,findings_sha256 AS findingsSha256 FROM architecture_editorial_semantic_assessment_items WHERE operation_id=? ORDER BY decision_id',
						)
						.bind(recovery.operationId)
						.all<any>();
					return response({
						operationId: recovery.operationId,
						operatorId: prior.actorId,
						evaluatorId: recovery.evaluatorId,
						evaluatorIdentitySource: 'operator_asserted',
						toolName: recovery.toolName,
						modelName: recovery.modelName,
						policyVersion: EDITORIAL_SEMANTIC_POLICY_VERSION,
						authorizationReference: recovery.authorizationReference,
						idempotent: true,
						results: saved.results.map(({ findingsJson, ...item }: any) => ({ ...item, findings: safeJson(findingsJson, {}) })),
						officialRecordsChanged: false,
						discordPublished: false,
					});
				}
			}
			return response(
				{ error: error instanceof Error ? error.message : 'Semantic assessment could not be recorded' },
				/Forbidden|session|authoriz/i.test(String(error)) ? 403 : 400,
			);
		}
	}

	if (path === '/api/architecture/editorial-review/authorized-automated-approve' && request.method === 'POST') {
		if (!canMaintain) return response({ error: 'Forbidden' }, 403);
		let recovery: { operationId: string; semanticOperationId: string; authorizationReference: string; payloadSha256: string } | null = null;
		try {
			await hooks.requireWrite(request, identity);
			const body = await request.json<any>(),
				operationId = text(body.operationId, 'Operation ID', 36),
				semanticOperationId = text(body.semanticOperationId, 'Semantic operation ID', 36),
				authorizationReference = text(body.authorizationReference, 'Authorization reference', 500);
			if (!operationPattern.test(operationId) || !operationPattern.test(semanticOperationId))
				return response({ error: 'Operation IDs must be UUID v4 values' }, 400);
			if (!Array.isArray(body.items) || !body.items.length || body.items.length > 53)
				return response({ error: 'Select between one and 53 proposals' }, 400);
			const requested = body.items.map((item: any) => ({
				batchId: text(item.batchId, 'Batch ID', 36),
				decisionId: text(item.decisionId, 'Decision ID', 100),
				proposalSha256: text(item.proposalSha256, 'Proposal hash', 64),
			}));
			if (
				requested.some((item: any) => !shaPattern.test(item.proposalSha256)) ||
				new Set(requested.map((item: any) => `${item.batchId}:${item.decisionId}`)).size !== requested.length
			)
				return response({ error: 'Selected proposals must be unique and carry valid hashes' }, 400);
			const payloadSha256 = await sha256Json({
				action: 'authorized_automated_approval',
				semanticOperationId,
				items: requested,
				authorizationReference,
				policyVersion: EDITORIAL_SEMANTIC_POLICY_VERSION,
			});
			recovery = { operationId, semanticOperationId, authorizationReference, payloadSha256 };
			const prior = await db
				.prepare(
					'SELECT payload_sha256 AS payloadSha256,actor_id AS actorId FROM architecture_editorial_delegated_approval_operations WHERE id=?',
				)
				.bind(operationId)
				.first<any>();
			if (prior && prior.payloadSha256 !== payloadSha256)
				return response({ error: 'Operation ID was already used for a different request' }, 409);
			if (prior) {
				const saved = await db
					.prepare(
						'SELECT batch_id AS batchId,decision_id AS decisionId,proposal_sha256 AS proposalSha256,result FROM architecture_editorial_delegated_approval_items WHERE operation_id=? ORDER BY decision_id',
					)
					.bind(operationId)
					.all<any>();
				return response({
					operationId,
					semanticOperationId,
					operatorId: prior.actorId,
					authorizationReference,
					idempotent: true,
					results: saved.results,
					officialRecordsChanged: false,
					discordPublished: false,
				});
			}
			const semanticOp = await db
				.prepare('SELECT policy_version AS policyVersion FROM architecture_editorial_semantic_assessment_operations WHERE id=?')
				.bind(semanticOperationId)
				.first<any>();
			if (!semanticOp || semanticOp.policyVersion !== EDITORIAL_SEMANTIC_POLICY_VERSION)
				return response({ error: 'The semantic assessment operation or policy is unavailable' }, 409);
			const ids = requested.map((item: any) => item.decisionId),
				currentById = await currentQuestions(db, ids),
				rows = await db
					.prepare(
						`SELECT batch_id AS batchId,decision_id AS decisionId,source_revision AS sourceRevision,source_sha256 AS sourceSha256,proposal_sha256 AS proposalSha256,review_state AS reviewState FROM architecture_editorial_review_proposals WHERE decision_id IN (${ids.map(() => '?').join(',')})`,
					)
					.bind(...ids)
					.all<any>(),
				byKey = new Map(rows.results.map((row: any) => [`${row.batchId}:${row.decisionId}`, row]));
			const assessments = await db
					.prepare(
						`SELECT batch_id AS batchId,decision_id AS decisionId,proposal_sha256 AS proposalSha256,source_revision AS sourceRevision,source_sha256 AS sourceSha256,source_bundle_sha256 AS sourceBundleSha256,result FROM architecture_editorial_semantic_assessment_items WHERE operation_id=? AND decision_id IN (${ids.map(() => '?').join(',')})`,
					)
					.bind(semanticOperationId, ...ids)
					.all<any>(),
				assessmentByKey = new Map(assessments.results.map((row: any) => [`${row.batchId}:${row.decisionId}`, row]));
			if (requested.some((item: any) => !assessmentByKey.has(`${item.batchId}:${item.decisionId}`)))
				return response({ error: 'Every selected proposal needs an item in the selected semantic assessment' }, 409);
			const timestamp = now(),
				statements: any[] = [
					db
						.prepare(
							'INSERT INTO architecture_editorial_delegated_approval_operations(id,semantic_operation_id,actor_id,authorization_reference,policy_version,payload_sha256,created_at) VALUES(?,?,?,?,?,?,?)',
						)
						.bind(
							operationId,
							semanticOperationId,
							identity.collaboratorId,
							authorizationReference,
							EDITORIAL_SEMANTIC_POLICY_VERSION,
							payloadSha256,
							timestamp,
						),
				],
				results: any[] = [];
			for (const item of requested) {
				const current = currentById.get(item.decisionId),
					row = byKey.get(`${item.batchId}:${item.decisionId}`),
					assessment = assessmentByKey.get(`${item.batchId}:${item.decisionId}`);
				const currentBundleSha256 = current ? await sha256Json({ source: current.source, translation: current.translation ?? null }) : '';
				const valid = Boolean(
					current &&
					row &&
					assessment &&
					row.reviewState === 'pending' &&
					row.proposalSha256 === item.proposalSha256 &&
					assessment.proposalSha256 === item.proposalSha256 &&
					assessment.result === 'ready_for_editorial_approval' &&
					Number(row.sourceRevision) === Number(current.decision.revision) &&
					row.sourceSha256 === current.sourceSha256 &&
					Number(assessment.sourceRevision) === Number(current.decision.revision) &&
					assessment.sourceSha256 === current.sourceSha256 &&
					assessment.sourceBundleSha256 === currentBundleSha256,
				);
				const result = valid ? 'approved' : 'conflict';
				if (valid) {
					const rationale = `Authorized automated editorial approval; semantic assessment ${semanticOperationId}.`;
					statements.push(
						db
							.prepare(
								`UPDATE architecture_editorial_review_proposals SET review_state='approved',reviewed_by=?,reviewed_at=?,reviewed_content_sha256=proposal_sha256,review_result='approved',review_method='authorized_automation',review_rationale=?,review_operation_id=?,review_authorization_reference=?,updated_at=? WHERE batch_id=? AND decision_id=? AND proposal_sha256=? AND review_state='pending' AND source_revision=? AND source_sha256=? AND EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=? AND d.visibility='public' AND d.revision=?) AND EXISTS(SELECT 1 FROM architecture_editorial_semantic_assessment_items si WHERE si.operation_id=? AND si.batch_id=? AND si.decision_id=? AND si.proposal_sha256=? AND si.source_bundle_sha256=? AND si.result='ready_for_editorial_approval' AND ${semanticTranslationSnapshotMatchesSql('si', 'si.decision_id')}) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)`,
							)
							.bind(
								identity.collaboratorId,
								timestamp,
								rationale,
								operationId,
								authorizationReference,
								timestamp,
								item.batchId,
								item.decisionId,
								item.proposalSha256,
								current.decision.revision,
								current.sourceSha256,
								item.decisionId,
								current.decision.revision,
								semanticOperationId,
								item.batchId,
								item.decisionId,
								item.proposalSha256,
								assessment.sourceBundleSha256,
								identity.sessionHash,
								identity.collaboratorId,
							),
					);
					statements.push(
						db
							.prepare(
								"INSERT INTO architecture_editorial_proposal_history(id,batch_id,decision_id,action,source_revision,source_sha256,proposal_sha256,actor_id,actor_label,operation_id,rationale,created_at) SELECT ?,?,?, 'approved',?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=? AND review_state='approved' AND review_operation_id=? AND proposal_sha256=?)",
							)
							.bind(
								randomId(),
								item.batchId,
								item.decisionId,
								current.decision.revision,
								current.sourceSha256,
								item.proposalSha256,
								identity.collaboratorId,
								identity.githubLogin,
								operationId,
								rationale,
								timestamp,
								item.batchId,
								item.decisionId,
								operationId,
								item.proposalSha256,
							),
					);
				}
				statements.push(
					db
						.prepare(
							"INSERT INTO architecture_editorial_delegated_approval_items(operation_id,batch_id,decision_id,proposal_sha256,source_revision,source_sha256,semantic_operation_id,result,created_at) VALUES(?,?,?,?,?,?,?,CASE WHEN ?='approved' AND EXISTS(SELECT 1 FROM architecture_editorial_review_proposals WHERE batch_id=? AND decision_id=? AND review_state='approved' AND review_operation_id=? AND proposal_sha256=?) THEN 'approved' ELSE 'conflict' END,?)",
						)
						.bind(
							operationId,
							item.batchId,
							item.decisionId,
							item.proposalSha256,
							Number(current?.decision.revision ?? row?.sourceRevision ?? 1),
							current?.sourceSha256 ?? row?.sourceSha256 ?? '0'.repeat(64),
							semanticOperationId,
							result,
							item.batchId,
							item.decisionId,
							operationId,
							item.proposalSha256,
							timestamp,
						),
				);
				results.push({ ...item, result });
			}
			await db.batch(statements);
			const persisted = await db
				.prepare(
					'SELECT batch_id AS batchId,decision_id AS decisionId,proposal_sha256 AS proposalSha256,result FROM architecture_editorial_delegated_approval_items WHERE operation_id=? ORDER BY decision_id',
				)
				.bind(operationId)
				.all<any>();
			return response({
				operationId,
				semanticOperationId,
				operatorId: identity.collaboratorId,
				authorizationReference,
				results: persisted.results,
				officialRecordsChanged: false,
				discordPublished: false,
			});
		} catch (error) {
			if (recovery) {
				const prior = await db
					.prepare(
						'SELECT payload_sha256 AS payloadSha256,actor_id AS actorId FROM architecture_editorial_delegated_approval_operations WHERE id=?',
					)
					.bind(recovery.operationId)
					.first<any>();
				if (prior?.payloadSha256 === recovery.payloadSha256) {
					const saved = await db
						.prepare(
							'SELECT batch_id AS batchId,decision_id AS decisionId,proposal_sha256 AS proposalSha256,result FROM architecture_editorial_delegated_approval_items WHERE operation_id=? ORDER BY decision_id',
						)
						.bind(recovery.operationId)
						.all<any>();
					return response({
						operationId: recovery.operationId,
						semanticOperationId: recovery.semanticOperationId,
						operatorId: prior.actorId,
						authorizationReference: recovery.authorizationReference,
						idempotent: true,
						results: saved.results,
						officialRecordsChanged: false,
						discordPublished: false,
					});
				}
			}
			return response(
				{ error: error instanceof Error ? error.message : 'Delegated editorial approval failed' },
				/Forbidden|session|authoriz/i.test(String(error)) ? 403 : 400,
			);
		}
	}

	const actionMatch = path.match(/^\/api\/architecture\/editorial-review\/(approve|reject|request-changes|apply)$/);
	if (actionMatch && request.method === 'POST') {
		const action = actionMatch[1];
		if (action === 'apply' ? !canMaintain : !canReview) return response({ error: 'Forbidden' }, 403);
		try {
			await hooks.requireWrite(request, identity);
			const body = await request.json<any>(),
				operationId = text(body.operationId, 'Operation ID', 36);
			if (!operationPattern.test(operationId)) return response({ error: 'Operation ID must be a UUID v4' }, 400);
			const authorizationReference = text(body.authorizationReference, 'Authorization reference', 500);
			if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 53)
				return response({ error: 'Select between one and 53 proposals' }, 400);
			const requested = body.items.map((item: any) => ({
				batchId: text(item.batchId, 'Batch ID', 36),
				decisionId: text(item.decisionId, 'Decision ID', 100),
				proposalSha256: text(item.proposalSha256, 'Proposal hash', 64),
				rationale: text(item.rationale ?? body.rationale ?? '', 'Review rationale', 2000, true),
			}));
			if (
				requested.some((item: any) => !shaPattern.test(item.proposalSha256)) ||
				new Set(requested.map((item: any) => `${item.batchId}:${item.decisionId}`)).size !== requested.length
			)
				return response({ error: 'Selected proposals must be unique and carry valid hashes' }, 400);
			const payloadSha256 = await sha256Json({ action, items: requested, authorizationReference, rationale: body.rationale ?? '' });
			const priorOperation = await db
				.prepare('SELECT payload_sha256 AS payloadSha256 FROM architecture_editorial_review_operations WHERE id=?')
				.bind(operationId)
				.first<any>();
			let priorResults: any[] = [];
			if (priorOperation) {
				if (priorOperation.payloadSha256 !== payloadSha256)
					return response({ error: 'Operation ID was already used for a different request' }, 409);
				const saved = await db
					.prepare(
						'SELECT batch_id AS batchId,decision_id AS decisionId,proposal_sha256 AS proposalSha256,result,detail FROM architecture_editorial_review_operation_items WHERE operation_id=? ORDER BY decision_id',
					)
					.bind(operationId)
					.all<any>();
				priorResults = saved.results;
			}
			if (!priorOperation)
				await db
					.prepare(
						'INSERT INTO architecture_editorial_review_operations(id,action,reviewer_id,authorization_reference,payload_sha256,created_at,actor_id,actor_role,actor_origin,approval_mode) VALUES(?,?,?,?,?,?,?,?,?,?)',
					)
					.bind(
						operationId,
						action === 'request-changes' ? 'request_changes' : action,
						identity.collaboratorId,
						authorizationReference,
						payloadSha256,
						now(),
						identity.collaboratorId,
						action === 'apply' ? 'applier' : 'reviewer',
						'authenticated_session',
						action === 'approve' ? 'human' : 'not_an_approval',
					)
					.run();
			const completedKeys = new Set(priorResults.map((entry: any) => `${entry.batchId}:${entry.decisionId}`));
			const remaining = requested.filter((item: any) => !completedKeys.has(`${item.batchId}:${item.decisionId}`));
			if (!remaining.length) return response({ operationId, idempotent: true, results: priorResults });
			const ids = remaining.map((item: any) => item.decisionId),
				currentById = await currentQuestions(db, ids),
				proposalRowsResult = await db
					.prepare(
						`SELECT p.batch_id AS batchId,p.decision_id AS decisionId,p.source_revision AS sourceRevision,p.source_sha256 AS sourceSha256,p.proposal_json AS proposalJson,p.proposal_sha256 AS proposalSha256,p.review_state AS reviewState,p.reviewed_content_sha256 AS reviewedContentSha256,p.reviewed_by AS reviewedBy,p.reviewed_at AS reviewedAt,p.review_authorization_reference AS reviewAuthorizationReference,p.review_method AS reviewMethod,p.review_operation_id AS reviewOperationId,(SELECT si.source_bundle_sha256 FROM architecture_editorial_delegated_approval_items dai JOIN architecture_editorial_semantic_assessment_items si ON si.operation_id=dai.semantic_operation_id AND si.batch_id=dai.batch_id AND si.decision_id=dai.decision_id WHERE dai.operation_id=p.review_operation_id AND dai.batch_id=p.batch_id AND dai.decision_id=p.decision_id AND dai.proposal_sha256=p.proposal_sha256 AND dai.result='approved' LIMIT 1) AS approvedSourceBundleSha256 FROM architecture_editorial_review_proposals p WHERE p.decision_id IN (${ids.map(() => '?').join(',')})`,
					)
					.bind(...ids)
					.all<any>();
			const proposalByKey = new Map(proposalRowsResult.results.map((row: any) => [`${row.batchId}:${row.decisionId}`, row]));
			const results: any[] = [],
				valid: any[] = [],
				conflicts: any[] = [];
			for (const item of remaining) {
				const proposalRow = proposalByKey.get(`${item.batchId}:${item.decisionId}`),
					current = currentById.get(item.decisionId);
				const sourceChanged = Boolean(
					proposalRow &&
					(!current ||
						proposalRow.sourceSha256 !== current.sourceSha256 ||
						Number(proposalRow.sourceRevision) !== Number(current.decision.revision) ||
						(proposalRow.reviewMethod === 'authorized_automation' &&
							proposalRow.approvedSourceBundleSha256 !==
								(await sha256Json({ source: current.source, translation: current.translation ?? null })))),
				);
				if (!proposalRow || !current || proposalRow.proposalSha256 !== item.proposalSha256 || sourceChanged) {
					conflicts.push({
						item,
						stale: sourceChanged,
						proposalRow,
						current,
						detail: sourceChanged
							? 'The official source changed after this proposal was prepared; reload and reconcile this item.'
							: 'The proposal changed after it was selected; reload and review the current content.',
					});
					continue;
				}
				try {
					if (action === 'apply') {
						if (
							proposalRow.reviewState !== 'approved' ||
							proposalRow.reviewedContentSha256 !== proposalRow.proposalSha256 ||
							!proposalRow.reviewedBy
						)
							throw new Error('Only a current, approved proposal can be applied');
						const proposal = normalizeEditorialProposal(safeJson(proposalRow.proposalJson));
						if (proposal.discordCopy.alternatives.some((alt) => alt.sourceIndex >= current.alternatives.length))
							throw new Error('An alternative mapping no longer exists on the official record');
						valid.push({ item, proposalRow, current, proposal });
					} else if (proposalRow.reviewState !== 'pending') throw new Error('Only a pending proposal can be reviewed');
					else valid.push({ item, proposalRow, current, proposal: normalizeEditorialProposal(safeJson(proposalRow.proposalJson)) });
				} catch (error) {
					conflicts.push({
						item,
						stale: false,
						proposalRow,
						current,
						detail: error instanceof Error ? error.message : 'This proposal cannot be processed',
					});
				}
			}

			const recordConflictResults = async (chunk: any[]) => {
				const timestamp = now(),
					statements: any[] = [];
				for (const { item, detail, stale, proposalRow, current } of chunk) {
					if (stale)
						statements.push(
							db
								.prepare(
									`UPDATE architecture_editorial_review_proposals SET review_state='stale',last_error=?,updated_at=? WHERE batch_id=? AND decision_id=? AND review_state IN ('pending','approved') AND proposal_sha256=? AND (source_revision<>? OR source_sha256<>? OR NOT EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=? AND d.visibility='public' AND d.revision=?) OR (review_method='authorized_automation' AND NOT EXISTS(SELECT 1 FROM architecture_decisions d WHERE d.id=architecture_editorial_review_proposals.decision_id AND ${delegatedApprovalSnapshotMatchesSql('architecture_editorial_review_proposals', 'd')})))`,
								)
								.bind(
									detail,
									timestamp,
									item.batchId,
									item.decisionId,
									proposalRow?.proposalSha256 ?? null,
									current?.decision.revision ?? null,
									current?.sourceSha256 ?? null,
									item.decisionId,
									current?.decision.revision ?? null,
								),
						);
					statements.push(
						db
							.prepare(
								'INSERT INTO architecture_editorial_review_operation_items(operation_id,batch_id,decision_id,proposal_sha256,result,detail,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(operation_id,batch_id,decision_id) DO NOTHING',
							)
							.bind(operationId, item.batchId, item.decisionId, item.proposalSha256, 'conflict', boundedOperationDetail(detail), timestamp),
					);
					const row = proposalRow ?? proposalByKey.get(`${item.batchId}:${item.decisionId}`);
					if (stale && row)
						statements.push(
							db
								.prepare(
									"INSERT INTO architecture_editorial_proposal_history(id,batch_id,decision_id,action,source_revision,source_sha256,proposal_sha256,actor_id,actor_label,operation_id,rationale,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_proposals p WHERE p.batch_id=? AND p.decision_id=? AND p.review_state='stale' AND p.last_error=? AND p.updated_at=?)",
								)
								.bind(
									randomId(),
									item.batchId,
									item.decisionId,
									'stale',
									row.sourceRevision,
									row.sourceSha256,
									item.proposalSha256,
									identity.collaboratorId,
									identity.githubLogin,
									operationId,
									detail,
									timestamp,
									item.batchId,
									item.decisionId,
									detail,
									timestamp,
								),
						);
					results.push({ ...item, result: 'conflict', detail });
				}
				for (let start = 0; start < statements.length; start += 45) await db.batch(statements.slice(start, start + 45));
			};
			for (let start = 0; start < conflicts.length; start += 5) await recordConflictResults(conflicts.slice(start, start + 5));

			const validChunkSize = action === 'apply' ? 4 : 8;
			for (let start = 0; start < valid.length; start += validChunkSize) {
				const chunk = valid.slice(start, start + validChunkSize),
					statements: any[] = [],
					timestamp = now();
				for (const { item, proposalRow, current, proposal } of chunk) {
					if (action === 'apply') {
						const changedPt =
							current.decision.title !== proposal.officialRecord.ptBR.title ||
							current.decision.problem !== proposal.officialRecord.ptBR.problem;
						const nextRevision = Number(current.decision.revision) + (changedPt ? 1 : 0);
						const sourceAfterSha = await sha256Json({
							...current.source,
							title: proposal.officialRecord.ptBR.title,
							problem: proposal.officialRecord.ptBR.problem,
						});
						const discordCopy = {
							...proposal.discordCopy,
							alternatives: proposal.discordCopy.alternatives.map((alt: { sourceIndex: number; title: string }) => ({
								id: current.alternatives[alt.sourceIndex].id,
								title: alt.title,
							})),
						};
						const copySha = await sha256Json(discordCopy),
							historyId = randomId(),
							publicationReviewHistoryId = randomId(),
							finalState = changedPt ? 'question_updated' : 'publication_copy_approved';
						statements.push(
							db
								.prepare(
									`INSERT INTO architecture_editorial_review_assertions(operation_id,batch_id,decision_id,assertion_ok) SELECT ?,?,?,CASE WHEN EXISTS(SELECT 1 FROM architecture_editorial_review_proposals p JOIN architecture_decisions d ON d.id=p.decision_id WHERE p.batch_id=? AND p.decision_id=? AND p.proposal_sha256=? AND p.review_state='approved' AND p.reviewed_content_sha256=p.proposal_sha256 AND p.source_revision=d.revision AND p.source_sha256=? AND d.visibility='public' AND d.question_state IS NOT NULL AND d.revision=? AND (p.review_method<>'authorized_automation' OR ${delegatedApprovalSnapshotMatchesSql('p', 'd')}) AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)) THEN 1 ELSE 0 END`,
								)
								.bind(
									operationId,
									item.batchId,
									item.decisionId,
									item.batchId,
									item.decisionId,
									item.proposalSha256,
									current.sourceSha256,
									current.decision.revision,
									identity.sessionHash,
									identity.collaboratorId,
								),
							db
								.prepare(
									"UPDATE architecture_decisions SET title=?,problem=?,revision=revision+?,updated_at=? WHERE id=? AND visibility='public' AND question_state IS NOT NULL AND revision=? AND EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)",
								)
								.bind(
									proposal.officialRecord.ptBR.title,
									proposal.officialRecord.ptBR.problem,
									changedPt ? 1 : 0,
									timestamp,
									item.decisionId,
									current.decision.revision,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									"INSERT INTO discord_architecture_publication_review_history(id,decision_id,action,source_revision,source_sha256,content_sha256,content_json,actor_id,created_at,authorization_reference) SELECT ?,?,'approved',?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)",
								)
								.bind(
									publicationReviewHistoryId,
									item.decisionId,
									nextRevision,
									sourceAfterSha,
									copySha,
									JSON.stringify(discordCopy),
									proposalRow.reviewedBy,
									proposalRow.reviewedAt,
									proposalRow.reviewAuthorizationReference,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									"INSERT INTO architecture_decision_translations(decision_id,locale,source_revision,title,problem,conclusion,updated_by,updated_at) SELECT ?,'en',?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1) ON CONFLICT(decision_id,locale) DO UPDATE SET source_revision=excluded.source_revision,title=excluded.title,problem=excluded.problem,conclusion=excluded.conclusion,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
								)
								.bind(
									item.decisionId,
									nextRevision,
									proposal.officialRecord.en.title,
									proposal.officialRecord.en.problem,
									current.decision.conclusion,
									identity.collaboratorId,
									timestamp,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									"INSERT INTO discord_architecture_publication_copies(decision_id,source_revision,source_sha256,content_json,content_sha256,approval_state,updated_by,reviewed_by,reviewed_at,created_at,updated_at) SELECT ?,?,?,?,?, 'approved',?,?,?, ?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1) ON CONFLICT(decision_id) DO UPDATE SET source_revision=excluded.source_revision,source_sha256=excluded.source_sha256,content_json=excluded.content_json,content_sha256=excluded.content_sha256,approval_state='approved',updated_by=excluded.updated_by,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,updated_at=excluded.updated_at",
								)
								.bind(
									item.decisionId,
									nextRevision,
									sourceAfterSha,
									JSON.stringify(discordCopy),
									copySha,
									identity.collaboratorId,
									proposalRow.reviewedBy,
									proposalRow.reviewedAt,
									timestamp,
									timestamp,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									"INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,created_at,visibility) SELECT ?,'decision',d.id,?,?,?,'Editorial copy applied; no decision or question state is changed',?,?,'public' FROM architecture_decisions d WHERE d.id=? AND d.visibility='public' AND EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)",
								)
								.bind(
									historyId,
									nextRevision,
									identity.collaboratorId,
									finalState,
									JSON.stringify({
										title: proposal.officialRecord.ptBR.title,
										problem: proposal.officialRecord.ptBR.problem,
										discordPublicationHash: copySha,
									}),
									timestamp,
									item.decisionId,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									"UPDATE architecture_editorial_review_proposals SET review_state='applied',applied_by=?,applied_at=?,publication_state='pending',last_error='',updated_at=? WHERE batch_id=? AND decision_id=? AND proposal_sha256=? AND review_state='approved' AND EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)",
								)
								.bind(
									identity.collaboratorId,
									timestamp,
									timestamp,
									item.batchId,
									item.decisionId,
									item.proposalSha256,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									"INSERT INTO discord_event_outbox(id,source_history_id,entity_type,entity_id,decision_id,destination_key,aggregate_revision,notification_required,snapshot_completed,notification_completed,status,next_attempt_at,created_at,updated_at) SELECT ?,h.id,'decision',d.id,d.id,'discussions',COALESCE((SELECT MAX(o.aggregate_revision)+1 FROM discord_event_outbox o WHERE o.entity_type='decision' AND o.entity_id=d.id AND o.destination_key='discussions'),1),0,0,1,'pending',unixepoch(),unixepoch(),unixepoch() FROM architecture_history h JOIN architecture_decisions d ON d.id=? WHERE h.id=? AND h.visibility='public' AND d.visibility='public' AND d.status<>'draft' AND EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1) ON CONFLICT(source_history_id) DO NOTHING",
								)
								.bind(historyId, item.decisionId, historyId, operationId, item.batchId, item.decisionId),
							db
								.prepare(
									'INSERT INTO architecture_editorial_review_operation_items(operation_id,batch_id,decision_id,proposal_sha256,result,detail,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)',
								)
								.bind(
									operationId,
									item.batchId,
									item.decisionId,
									item.proposalSha256,
									'applied',
									'Applied; publication is pending in the existing outbox.',
									timestamp,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									'INSERT INTO architecture_editorial_proposal_history(id,batch_id,decision_id,action,source_revision,source_sha256,proposal_sha256,actor_id,actor_label,operation_id,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)',
								)
								.bind(
									randomId(),
									item.batchId,
									item.decisionId,
									'applied',
									nextRevision,
									sourceAfterSha,
									item.proposalSha256,
									identity.collaboratorId,
									identity.githubLogin,
									operationId,
									timestamp,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare('DELETE FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=?')
								.bind(operationId, item.batchId, item.decisionId),
						);
					} else {
						const reviewResult = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'changes_requested';
						const rationale = item.rationale,
							detail = boundedOperationDetail(rationale || 'Editorial copy approved for separate application.');
						statements.push(
							db
								.prepare(
									"INSERT INTO architecture_editorial_review_assertions(operation_id,batch_id,decision_id,assertion_ok) SELECT ?,?,?,CASE WHEN EXISTS(SELECT 1 FROM architecture_editorial_review_proposals p JOIN architecture_decisions d ON d.id=p.decision_id WHERE p.batch_id=? AND p.decision_id=? AND p.proposal_sha256=? AND p.review_state='pending' AND p.source_revision=d.revision AND p.source_sha256=? AND d.visibility='public' AND EXISTS(SELECT 1 FROM web_sessions s JOIN collaborators c ON c.id=s.collaborator_id WHERE s.session_hash=? AND c.id=? AND s.expires_at>unixepoch() AND c.suspended_at IS NULL)) THEN 1 ELSE 0 END",
								)
								.bind(
									operationId,
									item.batchId,
									item.decisionId,
									item.batchId,
									item.decisionId,
									item.proposalSha256,
									current.sourceSha256,
									identity.sessionHash,
									identity.collaboratorId,
								),
							db
								.prepare(
									"UPDATE architecture_editorial_review_proposals SET review_state=?,reviewed_by=?,reviewed_at=?,reviewed_content_sha256=proposal_sha256,review_result=?,review_method='human',review_rationale=?,review_operation_id=?,review_authorization_reference=?,updated_at=? WHERE batch_id=? AND decision_id=? AND proposal_sha256=? AND review_state='pending' AND EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)",
								)
								.bind(
									reviewResult,
									identity.collaboratorId,
									timestamp,
									reviewResult,
									rationale,
									operationId,
									authorizationReference,
									timestamp,
									item.batchId,
									item.decisionId,
									item.proposalSha256,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									'INSERT INTO architecture_editorial_review_operation_items(operation_id,batch_id,decision_id,proposal_sha256,result,detail,created_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)',
								)
								.bind(
									operationId,
									item.batchId,
									item.decisionId,
									item.proposalSha256,
									reviewResult,
									detail,
									timestamp,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare(
									'INSERT INTO architecture_editorial_proposal_history(id,batch_id,decision_id,action,source_revision,source_sha256,proposal_sha256,actor_id,actor_label,operation_id,rationale,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=? AND assertion_ok=1)',
								)
								.bind(
									randomId(),
									item.batchId,
									item.decisionId,
									reviewResult,
									current.decision.revision,
									current.sourceSha256,
									item.proposalSha256,
									identity.collaboratorId,
									identity.githubLogin,
									operationId,
									rationale,
									timestamp,
									operationId,
									item.batchId,
									item.decisionId,
								),
							db
								.prepare('DELETE FROM architecture_editorial_review_assertions WHERE operation_id=? AND batch_id=? AND decision_id=?')
								.bind(operationId, item.batchId, item.decisionId),
						);
					}
				}
				try {
					const chunkResult = await db.batch(statements);
					for (let index = 0; index < chunk.length; index++) {
						if (chunkResult[index * (action === 'apply' ? 11 : 5) + 1].meta.changes !== 1)
							throw new Error('The batch operation assertion did not hold');
					}
					for (const { item } of chunk)
						results.push({
							...item,
							result:
								action === 'apply' ? 'applied' : action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'changes_requested',
							detail:
								action === 'apply'
									? 'Applied; publication is pending in the existing outbox.'
									: 'Review recorded for the exact selected content.',
						});
				} catch (error) {
					const detail = error instanceof Error ? error.message : 'The batch transaction failed; no item in this group was changed.';
					const failed = chunk.map(({ item }: any) => ({ item, detail })),
						fallback: any[] = [];
					for (const { item } of failed) {
						fallback.push(
							db
								.prepare(
									'INSERT INTO architecture_editorial_review_operation_items(operation_id,batch_id,decision_id,proposal_sha256,result,detail,created_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(operation_id,batch_id,decision_id) DO NOTHING',
								)
								.bind(operationId, item.batchId, item.decisionId, item.proposalSha256, 'conflict', boundedOperationDetail(detail), now()),
						);
						results.push({ ...item, result: 'conflict', detail });
					}
					for (let index = 0; index < fallback.length; index += 20) await db.batch(fallback.slice(index, index + 20));
				}
			}
			return response({
				operationId,
				action,
				idempotent: Boolean(priorOperation),
				results: [...priorResults, ...results],
				counts: (await reviewView(db)).counts,
			});
		} catch (error) {
			return response(
				{ error: error instanceof Error ? error.message : 'Editorial review operation failed' },
				/Forbidden|session|authoriz/i.test(String(error)) ? 403 : 400,
			);
		}
	}
	return response({ error: 'Method not allowed' }, 405);
}
