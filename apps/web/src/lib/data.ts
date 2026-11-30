'use client';
import { useEffect, useState } from 'react';
import {
  collection, doc, getDoc, limit as qlimit, onSnapshot, orderBy, query, where,
  type DocumentData, type Query,
} from 'firebase/firestore';
import type {
  AssetIdentity, AssetProjection, CheckRunSnapshot, DecisionEvent, EvidenceEvent, Handover, HandoverAction,
  PolicyVersion, ProcessingRecord, ReviewDecision, VerificationRecord,
} from '@morven/domain';
import { firebase } from './firebase';

export type Asset = AssetIdentity & AssetProjection;
export type Loadable<T> = { data: T; loading: boolean; error: string | null };

/**
 * Small live-read hooks. Each listens only to what a screen needs (Spark quota: ~50k reads/day
 * for the whole project), never to a whole unbounded collection.
 */
function useDoc<T>(path: string | null): Loadable<T | null> {
  const [s, set] = useState<Loadable<T | null>>({ data: null, loading: Boolean(path), error: null });
  useEffect(() => {
    if (!path) { set({ data: null, loading: false, error: null }); return; }
    set((p) => ({ ...p, loading: true }));
    return onSnapshot(doc(firebase().db, path), (snap) => set({ data: snap.exists() ? (snap.data() as T) : null, loading: false, error: null }), (e) => set({ data: null, loading: false, error: e.code }));
  }, [path]);
  return s;
}

function useQuery<T>(key: string | null, build: () => Query<DocumentData>): Loadable<T[]> {
  const [s, set] = useState<Loadable<T[]>>({ data: [], loading: Boolean(key), error: null });
  useEffect(() => {
    if (!key) { set({ data: [], loading: false, error: null }); return; }
    set((p) => ({ ...p, loading: true }));
    return onSnapshot(build(), (snap) => set({ data: snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T), loading: false, error: null }), (e) => set({ data: [], loading: false, error: e.code }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return s;
}

const col = (path: string) => collection(firebase().db, path);

export const useAssets = (orgId: string | null) =>
  useQuery<Asset>(orgId && `assets:${orgId}`, () => query(col(`orgs/${orgId}/assets`)));
export const useAsset = (orgId: string | null, assetId: string | null) =>
  useDoc<Asset>(orgId && assetId ? `orgs/${orgId}/assets/${assetId}` : null);
export const usePolicy = (orgId: string | null, policyId: string | null | undefined, version: number | null | undefined) =>
  useDoc<PolicyVersion>(orgId && policyId && version ? `orgs/${orgId}/policyVersions/${policyId}_v${version}` : null);
export const usePolicies = (orgId: string | null) =>
  useQuery<PolicyVersion & { id: string }>(orgId && `policies:${orgId}`, () => query(col(`orgs/${orgId}/policyVersions`)));
export const useAssetEvents = (orgId: string | null, assetId: string | null) =>
  useQuery<EvidenceEvent>(orgId && assetId && `events:${orgId}:${assetId}`, () => query(col(`orgs/${orgId}/events`), where('assetId', '==', assetId), orderBy('observedAt', 'asc')));
export const useRecentEvents = (orgId: string | null, n = 6) =>
  useQuery<EvidenceEvent>(orgId && `recent:${orgId}:${n}`, () => query(col(`orgs/${orgId}/events`), orderBy('recordedAt', 'desc'), qlimit(n)));
export const useCheckRuns = (orgId: string | null, assetId: string | null) =>
  useQuery<CheckRunSnapshot>(orgId && assetId && `runs:${orgId}:${assetId}`, () => query(col(`orgs/${orgId}/assets/${assetId}/checkRuns`), orderBy('computedAt', 'desc'), qlimit(20)));
export const useCheckRun = (orgId: string | null, assetId: string | null, runId: string | null) =>
  useDoc<CheckRunSnapshot>(orgId && assetId && runId ? `orgs/${orgId}/assets/${assetId}/checkRuns/${runId}` : null);
export const useVerifications = (orgId: string | null, assetId: string | null) =>
  useQuery<VerificationRecord>(orgId && assetId && `ver:${orgId}:${assetId}`, () => query(col(`orgs/${orgId}/assets/${assetId}/verifications`)));
export const useReviews = (orgId: string | null, assetId: string | null) =>
  useQuery<ReviewDecision>(orgId && assetId && `rev:${orgId}:${assetId}`, () => query(col(`orgs/${orgId}/assets/${assetId}/reviews`)));
export const useHandovers = (orgId: string | null) =>
  useQuery<Handover>(orgId && `ho:${orgId}`, () => query(col(`orgs/${orgId}/handovers`), orderBy('createdAt', 'desc'), qlimit(20)));
export const useHandover = (orgId: string | null, id: string | null) =>
  useDoc<Handover>(orgId && id ? `orgs/${orgId}/handovers/${id}` : null);
export const useActions = (orgId: string | null, id: string | null) =>
  useQuery<HandoverAction>(orgId && id && `act:${orgId}:${id}`, () => query(col(`orgs/${orgId}/handovers/${id}/actions`)));
export const useDecisions = (orgId: string | null, id: string | null) =>
  useQuery<DecisionEvent>(orgId && id && `dec:${orgId}:${id}`, () => query(col(`orgs/${orgId}/handovers/${id}/decisions`), orderBy('handoverRevision', 'asc')));
export const useMembers = (orgId: string | null, enabled: boolean) =>
  useQuery<{ id: string; role: string; displayName?: string; active: boolean; synthetic?: boolean }>(orgId && enabled ? `members:${orgId}` : null, () => query(col(`orgs/${orgId}/members`)));
export const useProcessing = (orgId: string | null, clientEventId: string | null) =>
  useDoc<ProcessingRecord>(orgId && clientEventId ? `orgs/${orgId}/processing/${clientEventId}` : null);

/** One-off reads of cited events (check page, review cards). */
export function useEventsById(orgId: string | null, ids: string[]): Loadable<Record<string, EvidenceEvent>> {
  const key = orgId ? ids.slice().sort().join(',') : '';
  const [s, set] = useState<Loadable<Record<string, EvidenceEvent>>>({ data: {}, loading: Boolean(key), error: null });
  useEffect(() => {
    if (!orgId || !key) { set({ data: {}, loading: false, error: null }); return; }
    let live = true;
    Promise.all(key.split(',').map((id) => getDoc(doc(firebase().db, `orgs/${orgId}/events/${id}`))))
      .then((snaps) => live && set({ data: Object.fromEntries(snaps.filter((x) => x.exists()).map((x) => [x.id, x.data() as EvidenceEvent])), loading: false, error: null }))
      .catch((e) => live && set({ data: {}, loading: false, error: e.code ?? 'error' }));
    return () => { live = false; };
  }, [orgId, key]);
  return s;
}

/** Whether a check run is the asset's current one (FR-044: others are superseded). */
export const isCurrentRun = (asset: Asset | null, runId: string) => asset?.latestCheckRunId === runId;

/** The signed-in member's own photo upload counter (upload-quota rules); null until first upload. */
export const useUploadQuota = (orgId: string | null, uid: string | null) =>
  useDoc<{ count: number; lastFile: string }>(orgId && uid ? `orgs/${orgId}/uploadQuota/${uid}` : null);
