import type { DocumentData } from 'firebase-admin/firestore';
import {
  PolicyVersionSchema,
  type AssetIdentity,
  type AssetProjection,
  type CheckRunSnapshot,
  type EvidenceEvent,
  type PolicyVersion,
} from '@morven/domain';

/**
 * Firestore <-> domain conversion. Domain times are ISO-8601 strings and are stored as
 * such so the recordHash covers exactly what is persisted and observed offsets are kept.
 */

export function toAssetIdentity(orgId: string, data: DocumentData | undefined): AssetIdentity | null {
  if (!data) return null;
  return {
    assetId: data.assetId,
    orgId,
    siteId: data.siteId,
    name: data.name,
    assetType: data.assetType,
    location: data.location,
    accountableTeam: data.accountableTeam,
    criticality: data.criticality,
    policyId: data.policyId,
    policyVersion: data.policyVersion,
    synthetic: data.synthetic === true,
  };
}

export function toProjection(data: DocumentData | undefined): AssetProjection {
  return {
    revision: data?.revision ?? 0,
    evaluatedRevision: data?.evaluatedRevision ?? 0,
    lastCanonicalEventId: data?.lastCanonicalEventId ?? null,
    latestCheckRunId: data?.latestCheckRunId ?? null,
    checkOutcome: data?.checkOutcome ?? null,
    checkSeverity: data?.checkSeverity ?? null,
    unresolvedBlockerCount: data?.unresolvedBlockerCount ?? 0,
    currentState: data?.currentState ?? 'UNVERIFIED',
    humanVerification: data?.humanVerification ?? null,
  };
}

export const initialProjection = (): AssetProjection => toProjection(undefined);

/** Policies are re-validated on read; a malformed stored policy is never evaluated. */
export function toPolicy(data: DocumentData | undefined): PolicyVersion | null {
  if (!data) return null;
  const parsed = PolicyVersionSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

export const toEvent = (data: DocumentData) => data as EvidenceEvent;
export const toCheckRun = (data: DocumentData | undefined) => (data ? (data as CheckRunSnapshot) : null);
