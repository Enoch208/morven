import type { DocumentData, Firestore, Transaction } from 'firebase-admin/firestore';
import type { Membership, Role } from '@morven/domain';
import { MorvenError } from './errors.js';
import { refs } from './paths.js';

export function toMembership(orgId: string, uid: string, data: DocumentData | undefined): Membership | null {
  if (!data) return null;
  return {
    orgId,
    memberId: uid,
    role: data.role as Role,
    active: data.active === true,
    siteIds: Array.isArray(data.siteIds) ? (data.siteIds as string[]) : [],
    displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
  };
}

/**
 * Resolve the caller's role from server-controlled membership — never from the request
 * payload (TRD §7.1, §13.4). Optionally reads inside a transaction.
 */
export async function requireMember(
  db: Firestore,
  orgId: string,
  uid: string,
  allowed: readonly Role[] | 'ANY',
  tx?: Transaction,
): Promise<Membership> {
  const ref = refs(db).member(orgId, uid);
  const snap = tx ? await tx.get(ref) : await ref.get();
  const m = toMembership(orgId, uid, snap.data());
  if (!m || !m.active) throw new MorvenError('INSUFFICIENT_ROLE', 'You are not an active member of this organization.');
  if (allowed !== 'ANY' && !allowed.includes(m.role))
    throw new MorvenError('INSUFFICIENT_ROLE', 'You can view this record, but your role cannot approve this action.', {
      requiredRoles: allowed,
    });
  return m;
}

/** Site scoping (TRD §13.4): a member with site assignments acts only on those sites; none means all. */
export function requireSite(m: Membership, siteId: string): void {
  if (m.siteIds.length > 0 && !m.siteIds.includes(siteId)) {
    throw new MorvenError('INSUFFICIENT_ROLE', 'You are not assigned to this site.', { siteId });
  }
}
