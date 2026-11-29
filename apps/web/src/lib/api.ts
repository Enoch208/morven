'use client';
import { httpsCallableFromURL } from 'firebase/functions';
import type { IngestionResult } from '@morven/domain';
import { API_BASE } from './config';
import { firebase } from './firebase';

/** Typed error from a command: callable status plus MORVEN's details.code (TRD §8.4). */
export class CommandError extends Error {
  constructor(readonly status: string, readonly code: string | null, message: string, readonly details: Record<string, unknown>) {
    super(message);
  }
}

async function call<Req, Res>(name: string, data: Req): Promise<Res> {
  const fn = httpsCallableFromURL<Req, Res>(firebase().functions, `${API_BASE}/api/${name}`);
  try {
    return (await fn(data)).data;
  } catch (e) {
    const err = e as { code?: string; message?: string; details?: Record<string, unknown> };
    const details = (err.details ?? {}) as Record<string, unknown>;
    throw new CommandError(String(err.code ?? 'functions/unknown').replace(/^functions\//, ''), (details.code as string) ?? null, err.message ?? 'Request failed', details);
  }
}

export type DemoRole = 'TECHNICIAN' | 'SHIFT_LEAD' | 'SUPERVISOR';
export type Scenario = 'BASELINE' | 'FACP02_DISCREPANCY';
export type Projection = { checkRunId: string; revision: number; created: boolean } | { skipped: string } | null;

export const api = {
  health: async (): Promise<{ ok: boolean; ms: number }> => {
    const t0 = performance.now();
    const r = await fetch(`${API_BASE}/api/health`);
    const body = (await r.json()) as { result?: { ok?: boolean } };
    return { ok: r.ok && body.result?.ok === true, ms: Math.round(performance.now() - t0) };
  },
  startDemoSession: (d: { role: DemoRole; scenario: Scenario }) => call<typeof d, { sessionId: string; orgId: string; created: boolean }>('startDemoSession', d),
  switchDemoRole: (d: { orgId: string; role: DemoRole }) => call<typeof d, { orgId: string; role: DemoRole }>('switchDemoRole', d),
  requestDemoReset: (d: { sessionId: string; scenario: Scenario }) => call<typeof d, { sessionId: string; orgId: string; scenario: Scenario; status: 'RESET' }>('requestDemoReset', d),
  ingest: (d: { orgId: string; clientEventId: string }) => call<typeof d, IngestionResult & { projection: Projection }>('ingest', d),
  createHandover: (d: { orgId: string; siteId: string; assetIds: string[]; outgoingShiftId: string; incomingShiftId: string; idempotencyKey: string; windowStart?: string | null; windowEnd?: string | null; participantUids?: string[] }) =>
    call<typeof d, { handoverId: string; revision: number; created: boolean }>('createHandover', d),
  assignAction: (d: { orgId: string; handoverId: string; actionId?: string; assetId?: string; assigneeUid: string; expectedRevision: number }) =>
    call<typeof d, { handoverId: string; revision: number; actionId: string }>('assignAction', d),
  acknowledgeAction: (d: { orgId: string; handoverId: string; actionId: string; acceptResponsibility: true; note?: string; expectedRevision: number }) =>
    call<typeof d, { handoverId: string; revision: number; actionId: string; state: 'ACKNOWLEDGED' }>('acknowledgeAction', d),
  finalizeHandover: (d: { orgId: string; handoverId: string; mode: 'CLOSE_VERIFIED' | 'TRANSFER_WITH_OPEN_ACTIONS'; expectedRevision: number; idempotencyKey: string; note?: string }) =>
    call<typeof d, { handoverId: string; revision: number; status: string; outstandingAssetIds?: string[]; replayed: boolean }>('finalizeHandover', d),
  recordVerification: (d: { orgId: string; assetId: string; expectedCheckRunId: string; citedEvidenceIds: string[]; confirmation: true; note?: string }) =>
    call<typeof d, { verificationId: string; assetState: string; replayed: boolean }>('recordVerification', d),
  recordReviewDecision: (d: { orgId: string; assetId: string; kind: string; reason: string; eventIds: string[]; checkRunId?: string; idempotencyKey: string }) =>
    call<typeof d, { reviewId: string; replayed: boolean }>('recordReviewDecision', d),
  exportEvidenceBundle: (d: { orgId: string; handoverId: string }) => call<typeof d, Record<string, unknown>>('exportEvidenceBundle', d),
};
