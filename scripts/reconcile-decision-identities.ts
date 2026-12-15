import { maintenanceBatch } from './maintenance-window';

export type ReviewedIdentity = {
  canonicalId: string;
  visibility: 'public' | 'private';
  // Supply an exact existing ID after review, or explicitly request a new record.
  existingId?: string;
  create?: { title: string; problem: string };
};

async function digest(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

// Operator-only. The reviewed manifest and actor must be authorized separately.
// No title matching, approval, Discord publication, or task release is performed.
export async function reconcileIdentities(db: D1Database, actor: string, entries: ReviewedIdentity[]) {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (!/^D\d{2}$/.test(entry.canonicalId) || ids.has(entry.canonicalId)) throw new Error('Duplicate or invalid canonical ID');
    ids.add(entry.canonicalId);
    if (!['public', 'private'].includes(entry.visibility) || Boolean(entry.existingId) === Boolean(entry.create)) throw new Error('Explicit identity or creation required');
    if (entry.create && (!entry.create.title.trim() || entry.create.title.length > 200 || !entry.create.problem.trim() || entry.create.problem.length > 4000)) throw new Error('Invalid reviewed content');
  }
  // Bounded batches permit safe resumption. Each entry and its history/map are atomic.
  for (const entry of entries) {
    const fingerprint = await digest([entry.canonicalId, entry.visibility, entry.existingId ?? null,
      entry.create ? [entry.create.title, entry.create.problem] : null]);
    const generated = 'decision-' + crypto.randomUUID();
    const statements: D1PreparedStatement[] = [];
    if (entry.create) {
      statements.push(db.prepare(`INSERT INTO architecture_decisions
        (id,title,decision_class,problem,status,visibility,question_state,author_id,owner_id,created_at,updated_at,published_at)
        SELECT ?,?,'C',?,?,?,'open',?,?,unixepoch(),unixepoch(),CASE WHEN ?='public' THEN unixepoch() ELSE NULL END
        WHERE NOT EXISTS(SELECT 1 FROM decision_identity_associations WHERE canonical_id=?)`)
        .bind(generated, entry.create.title, entry.create.problem, entry.visibility === 'public' ? 'discussion' : 'draft',
          entry.visibility, actor, actor, entry.visibility, entry.canonicalId));
      statements.push(db.prepare(`INSERT INTO architecture_history(id,entity_type,entity_id,revision,actor_id,operation,reason,snapshot_json,visibility)
        SELECT ?,'decision',id,revision,?,'identity_imported','Reviewed baseline identity',json_object('canonicalId',?),visibility
        FROM architecture_decisions WHERE id=?`).bind(crypto.randomUUID(), actor, entry.canonicalId, generated));
    }
    // The NOT NULL checks fail on a conflicting mapping, changed manifest, missing
    // target, or visibility mismatch. Existing decision rows are never updated.
    const target = entry.existingId ?? generated;
    statements.push(db.prepare(`INSERT INTO decision_identity_associations(canonical_id,decision_id,source_digest,created_by)
      SELECT ?, CASE WHEN EXISTS(SELECT 1 FROM decision_identity_associations WHERE canonical_id=? AND
        (source_digest<>? OR (? IS NOT NULL AND decision_id<>?))) THEN NULL
        ELSE (SELECT d.id FROM architecture_decisions d WHERE d.visibility=? AND d.id=COALESCE(
          (SELECT decision_id FROM decision_identity_associations WHERE canonical_id=?),?)) END,?,?
      ON CONFLICT(canonical_id) DO NOTHING`)
      .bind(entry.canonicalId, entry.canonicalId, fingerprint, entry.existingId ?? null, entry.existingId ?? null,
        entry.visibility, entry.canonicalId, target, fingerprint, actor));
    await maintenanceBatch(db, statements);
  }
}
