import { onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import type { ZodType, ZodTypeDef } from 'zod';
import { enforceAppCheck } from './firebase.js';
import { MorvenError, toHttpsError } from './errors.js';

export type Caller = { uid: string; appCheckVerified: boolean };

/**
 * Wrap an online-only command (TRD §8.3, §13.4): require Auth, enforce App Check on
 * deployed functions, validate the payload with Zod, and map domain errors to typed
 * HttpsErrors. App Check is not authorization; handlers still check membership/role.
 */
export function command<I, O>(
  name: string,
  schema: ZodType<I, ZodTypeDef, unknown>,
  handler: (input: I, caller: Caller) => Promise<O>,
) {
  return onCall({ enforceAppCheck: enforceAppCheck(), cors: true }, async (request: CallableRequest<unknown>) => {
    try {
      if (!request.auth?.uid) throw new MorvenError('EXPIRED_SESSION', 'Sign in again to continue.');
      const parsed = schema.safeParse(request.data);
      if (!parsed.success) {
        throw new MorvenError('INVALID_ARGUMENT', 'Request failed validation.', {
          issues: parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }
      return await handler(parsed.data, { uid: request.auth.uid, appCheckVerified: Boolean(request.app) });
    } catch (err) {
      if (!(err instanceof MorvenError)) logger.error(`${name} failed`, { error: (err as Error)?.message });
      else logger.info(`${name} rejected`, { code: err.code });
      throw toHttpsError(err);
    }
  });
}
