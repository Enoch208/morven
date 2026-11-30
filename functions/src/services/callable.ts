import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import type { Command } from '../commands.js';
import { db, enforceAppCheck, nowIso } from './firebase.js';
import { MorvenError, toPublicError } from './errors.js';
import { logger } from './log.js';

/**
 * Cloud Functions host for a command (Blaze plan only; the Spark deployment uses the
 * HTTP router in `http/router.ts`). Requires Auth, enforces App Check on deployed
 * functions, validates the payload with Zod, and maps domain errors to typed HttpsErrors.
 * App Check is not authorization; handlers still check membership/role.
 */
export function command<I, O>(name: string, cmd: Command<I, O>) {
  return onCall({ enforceAppCheck: enforceAppCheck(), cors: true }, async (request: CallableRequest<unknown>) => {
    try {
      if (!request.auth?.uid) throw new MorvenError('EXPIRED_SESSION', 'Sign in again to continue.');
      const parsed = cmd.schema.safeParse(request.data);
      if (!parsed.success) {
        throw new MorvenError('INVALID_ARGUMENT', 'Request failed validation.', {
          issues: parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message })),
        });
      }
      return await cmd.run(db(), parsed.data, { uid: request.auth.uid, appCheckVerified: Boolean(request.app) }, nowIso);
    } catch (err) {
      if (!(err instanceof MorvenError)) logger.error(`${name} failed`, { error: (err as Error)?.message });
      else logger.info(`${name} rejected`, { code: err.code });
      const e = toPublicError(err);
      throw new HttpsError(e.status, e.message, e.details);
    }
  });
}
