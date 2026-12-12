# BOT-M6.1 — Hybrid evidence selection

The Discord HTTP flow keeps the deterministic BOT-M2 query first. If it cannot answer, BOT-M4 retrieves public evidence through the static index and the public C4 read model. When AI is enabled, the provider now returns only an evidence-selection object: `intent`, `evidenceIds`, `presentation`, `needsClarification`, and `knowledgeInsufficient`.

The selection has no text, citation, URL, state, revision, or source fields. The backend validates the exact schema and every ID against the evidence in that request. Evidence may declare `requiredEvidenceIds`; selection fails closed if a required companion is missing. The backend resolves the selected records, keeps each source separate, adds its recorded knowledge state, revision, freshness and limitations, and constructs citation links from the trusted records. Oversized output is rejected as insufficient instead of being truncated.

Question text and excerpts remain untrusted data. The model has no tools. Malformed or incomplete selections do not fall back to free-form generation. The previous text-generation provider remains in the code only for historical compatibility and is not called by the Discord interaction path.

Social acknowledgements and operational/current queries stay deterministic. Selection mode is a presentation hint only; it cannot alter a fact. If a source has no localized factual representation, the backend preserves the source wording and localizes only status labels, wrapper text, limitations and references. This can produce mixed-language replies but avoids model translation of protected technical claims.

The local selector tests use synthetic output and prove the contract boundary, not model comprehension. No real inference is required to run them.
