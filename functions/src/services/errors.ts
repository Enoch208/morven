import { HttpsError, type FunctionsErrorCode } from 'firebase-functions/v2/https';
import type { MorvenErrorCode } from '@morven/domain';

/** Typed domain error; mapped to an HttpsError with `details.code` for the UI (TRD §8.4). */
export class MorvenError extends Error {
  constructor(
    readonly code: MorvenErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'MorvenError';
  }
}

const HTTPS_CODE: Partial<Record<MorvenErrorCode, FunctionsErrorCode>> = {
  INSUFFICIENT_ROLE: 'permission-denied',
  NOT_DEMO_SESSION: 'permission-denied',
  EXPIRED_SESSION: 'unauthenticated',
  NOT_FOUND: 'not-found',
  INVALID_ARGUMENT: 'invalid-argument',
  BAD_SOURCE_REFERENCE: 'invalid-argument',
  CONCURRENT_UPDATE: 'aborted',
  REQUIRED_EVIDENCE_MISSING: 'failed-precondition',
  UNASSIGNED_OPEN_ACTION: 'failed-precondition',
  NON_TRANSFERABLE_BLOCKER: 'failed-precondition',
  ALREADY_FINALIZED: 'failed-precondition',
  RATE_LIMITED: 'resource-exhausted',
};

export function toHttpsError(err: unknown): HttpsError {
  if (err instanceof HttpsError) return err;
  if (err instanceof MorvenError) {
    return new HttpsError(HTTPS_CODE[err.code] ?? 'failed-precondition', err.message, { code: err.code, ...err.details });
  }
  // Never leak internals (or evidence text) in unexpected errors.
  return new HttpsError('internal', 'Unexpected server error');
}
