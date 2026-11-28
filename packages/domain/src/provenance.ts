/**
 * Source-span and canonical serialization helpers (TRD §8.1 limit note, §9.5, §7.2).
 * Pure: safe for both browser and Cloud Functions.
 */

/** True only if originalText.slice(start, end) === exactQuote (UTF-16 offsets). */
export function isExactSpan(
  originalText: string,
  span: { start: number; end: number; exactQuote: string },
): boolean {
  if (span.start < 0 || span.end > originalText.length || span.end <= span.start) return false;
  return originalText.slice(span.start, span.end) === span.exactQuote;
}

export type QuoteLocation =
  | { status: 'UNIQUE'; start: number; end: number; exactQuote: string }
  | { status: 'AMBIGUOUS'; occurrences: number }
  | { status: 'NOT_FOUND' };

/**
 * Deterministically derive offsets for a model-provided quote. Multiple occurrences
 * require human disambiguation rather than a silent first-match (TRD §9.5 step 3).
 */
export function locateQuote(originalText: string, quote: string): QuoteLocation {
  if (!quote) return { status: 'NOT_FOUND' };
  const first = originalText.indexOf(quote);
  if (first === -1) return { status: 'NOT_FOUND' };
  let occurrences = 1;
  let from = first + 1;
  while (from <= originalText.length) {
    const next = originalText.indexOf(quote, from);
    if (next === -1) break;
    occurrences += 1;
    from = next + 1;
  }
  if (occurrences > 1) return { status: 'AMBIGUOUS', occurrences };
  return { status: 'UNIQUE', start: first, end: first + quote.length, exactQuote: quote };
}

/**
 * Deterministic canonical JSON: object keys sorted, undefined dropped, no whitespace.
 * Used for recordHash / payload hashes. Not a cryptographic tamper-proofing guarantee.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error('canonicalJson: non-finite number');
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : normalize(v)));
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const v = (value as Record<string, unknown>)[key];
    if (v !== undefined) out[key] = normalize(v);
  }
  return out;
}

/** Canonical attachment path: orgs/{orgId}/evidence/{clientEventId}/{imageId}.{jpg|png} */
export const ATTACHMENT_PATH_RE =
  /^orgs\/([A-Za-z0-9_-]{6,80})\/evidence\/([A-Za-z0-9_-]{6,80})\/([A-Za-z0-9_-]{1,80})\.(jpg|png)$/;

export function parseAttachmentPath(
  path: string,
): { orgId: string; clientEventId: string; imageId: string; ext: 'jpg' | 'png' } | null {
  const m = ATTACHMENT_PATH_RE.exec(path);
  if (!m) return null;
  return { orgId: m[1]!, clientEventId: m[2]!, imageId: m[3]!, ext: m[4] as 'jpg' | 'png' };
}

/**
 * Firestore document that holds an attachment's bytes (Spark plan: no Cloud Storage).
 * The logical attachment path stays the evidence reference in events and exports; its
 * bytes live at orgs/{orgId}/evidence/{clientEventId}/files/{imageId}.{ext}.
 */
export function attachmentDocPath(path: string): string | null {
  const p = parseAttachmentPath(path);
  return p ? `orgs/${p.orgId}/evidence/${p.clientEventId}/files/${p.imageId}.${p.ext}` : null;
}

export const canonicalEventId = (clientEventId: string) => `evt_${clientEventId}`;

/**
 * Split model-cited evidence IDs into those that exist in the permitted input set and
 * those that do not (TRD §9.3, §9.7 "Hallucinated test ID"). Invented IDs are never
 * displayed as citations.
 */
export function partitionCitations(
  citedIds: readonly string[],
  permittedIds: readonly string[],
): { valid: string[]; rejected: string[] } {
  const allowed = new Set(permittedIds);
  const valid: string[] = [];
  const rejected: string[] = [];
  for (const id of citedIds) (allowed.has(id) ? valid : rejected).push(id);
  return { valid: [...new Set(valid)], rejected: [...new Set(rejected)] };
}
