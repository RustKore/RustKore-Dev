export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function sha256Json(value) {
  const bytes = new TextEncoder().encode(canonicalJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function architecturePublicationSource(snapshot) {
  return {
    id: snapshot.id,
    title: snapshot.title,
    problem: snapshot.problem,
    decisionClass: snapshot.decisionClass,
    conclusion: snapshot.conclusion ?? null,
    alternatives: snapshot.alternatives.map(({ id, title }) => ({ id, title })),
  };
}

export async function architecturePublicationDigest(snapshot) {
  return sha256Json(architecturePublicationSource(snapshot));
}

export function architecturePublicationIsApproved(snapshot, approvals) {
  const approval = approvals?.decisions?.[snapshot.id];
  const reviewedAt = typeof approval?.reviewed_at === "string" ? new Date(`${approval.reviewed_at}T00:00:00.000Z`) : null;
  return approvals?.version === 1 && typeof approval?.source_sha256 === "string"
    && /^[a-f0-9]{64}$/.test(approval.source_sha256)
    && typeof approval.reviewed_by === "string" && approval.reviewed_by.trim().length > 0
    && typeof approval.reviewed_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(approval.reviewed_at)
    && reviewedAt !== null && Number.isFinite(reviewedAt.getTime()) && reviewedAt.toISOString().slice(0, 10) === approval.reviewed_at
    && approval.source_sha256 === snapshot.sourceSha256;
}
