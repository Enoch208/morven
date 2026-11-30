import type { Severity } from '@morven/domain';
import type { Asset } from './data';

const SEV: Record<Severity, number> = { CRITICAL: 4, BLOCKER: 3, WARNING: 2, INFO: 1 };
const OUT: Record<string, number> = { FAIL: 3, UNKNOWN: 2, PASS: 1, NOT_APPLICABLE: 0 };

/** Severity to show next to an asset: only when its latest check is not passing. */
export const openSeverity = (a: Asset): Severity | null =>
  a.checkOutcome === 'FAIL' || a.checkOutcome === 'UNKNOWN' ? a.checkSeverity : null;

/** Sort by outcome, severity, then recency (revision). */
export const byAttention = (a: Asset, b: Asset) =>
  (OUT[b.checkOutcome ?? ''] ?? 0) - (OUT[a.checkOutcome ?? ''] ?? 0) ||
  (SEV[openSeverity(b) ?? 'INFO'] ?? 0) * (openSeverity(b) ? 1 : 0) - (SEV[openSeverity(a) ?? 'INFO'] ?? 0) * (openSeverity(a) ? 1 : 0) ||
  b.revision - a.revision;

/** Projection is behind the ledger: a check is pending. */
export const checkPending = (a: Asset) => a.revision !== a.evaluatedRevision;
