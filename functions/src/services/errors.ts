import type { MorvenErrorCode } from '@morven/domain';

/** Typed domain error; mapped to a callable-protocol error with `details.code` for the UI (TRD §8.4). */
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

/** Callable-protocol error codes (the same set Firebase callables use). */
export type ErrorStatus =
  | 'unauthenticated'
  | 'permission-denied'
  | 'not-found'
  | 'invalid-argument'
  | 'aborted'
  | 'failed-precondition'
  | 'resource-exhausted'
  | 'internal';

const STATUS: Partial<Record<MorvenErrorCode, ErrorStatus>> = {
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

export type PublicError = { status: ErrorStatus; message: string; details: Record<string, unknown> | undefined };

/** Map any thrown value to a client-safe error. Unexpected errors never leak internals or evidence. */
export function toPublicError(err: unknown): PublicError {
  if (err instanceof MorvenError) {
    return { status: STATUS[err.code] ?? 'failed-precondition', message: err.message, details: { code: err.code, ...err.details } };
  }
  return { status: 'internal', message: 'Unexpected server error', details: undefined };
}
