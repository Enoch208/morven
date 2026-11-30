'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Button, SyncState } from '@/components/ui';
import { dayTime } from '@/lib/format';
import { deleteLocalDraft, flushOutbox, resubmitAsNew, type Draft } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { useOutbox } from '@/lib/useOutbox';

const REASON_HELP: Record<string, string> = {
  NO_MEMBERSHIP: 'You are not a member of this organisation.',
  BAD_SCHEMA: 'The record was malformed or never staged.',
  INVALID_ASSET: 'The asset does not exist or is not on this site.',
  INVALID_EVIDENCE_PATH: 'A photo path did not belong to this record.',
  MISSING_ATTACHMENT: 'A declared photo was missing. Upload it again in a new record.',
  BAD_CLAIM_SPAN: 'A claim quote did not match the note exactly.',
  TOO_LARGE: 'The record was over the size limits.',
  POLICY_REJECTED: 'This asset’s policy does not accept these fields from your role, or the record reused an existing ID.',
  RATE_LIMITED: 'Daily submission limit reached (500 a day).',
  STAGING_DENIED: 'The database refused the record (rules). Check the limits and resubmit.',
  ATTACHMENT_DENIED: 'The database refused a photo. Photos must be JPEG or PNG and within the size limit (200 KiB in the demo). Resubmit as a new record.',
  UPLOAD_QUOTA_EXCEEDED: 'You have used all your photo uploads for this organisation (12 per person in the demo). Resubmit as a new record without photos.',
};

/** Outbox (TRD §12.4): every local record with its sync state and the safe next step. */
export function OutboxList({ onEdit }: { onEdit: (d: Draft) => void }) {
  const { session, org, online } = useSession();
  const { drafts } = useOutbox();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sorted = [...drafts].sort((a, b) => b.createdOnDeviceAt.localeCompare(a.createdOnDeviceAt));
  return (
    <div className="mv-stack">
      <div className="mv-spread">
        <p className="mv-small mv-secondary">Stored in this browser only until recorded. Clearing site data or a private window deletes unsent drafts.</p>
        <Button size="sm" busy={busy} disabledReason={!online ? 'Offline. Drafts will upload when you reconnect.' : null} onClick={async () => {
          if (!session) return;
          setBusy(true);
          try { await flushOutbox(session.uid, session.orgId, org?.synthetic !== false, true, org?.demo === true); } finally { setBusy(false); }
        }}>Retry now</Button>
      </div>
      {err ? <p className="mv-alert" role="alert">{err}</p> : null}
      <div className="mv-card mv-card--flush">
        {sorted.length === 0 ? <p className="mv-empty">No records on this device.</p> : sorted.map((d) => (
          <div key={d.clientEventId} className="mv-list-row">
            <span className="mv-grow">
              <b>{d.assetId}</b> · <span className="mv-small mv-secondary">{d.sourceType} · saved {dayTime(d.createdOnDeviceAt)}</span><br />
              <span className="mv-small">“{d.originalText.length > 90 ? `${d.originalText.slice(0, 90)}…` : d.originalText}”</span><br />
              <span className="mv-mono mv-muted">{d.clientEventId}</span>
              {d.state === 'REJECTED' && d.reasonCode ? <><br /><span className="mv-small mv-secondary">{REASON_HELP[d.reasonCode] ?? 'The server rejected this record.'}</span></> : null}
              {d.lastErrorCode && d.state !== 'PROCESSED' && d.state !== 'REJECTED' ? <><br /><span className="mv-small mv-secondary">Last attempt: <span className="mv-mono">{d.lastErrorCode}</span>. Retrying automatically.</span></> : null}
            </span>
            <span className="mv-stack" style={{ alignItems: 'flex-end', gap: 'var(--space-1)' }}>
              <SyncState state={d.state} reasonCode={d.reasonCode} />
              {d.state === 'PROCESSED' && d.eventId ? <Link className="mv-btn mv-btn--ghost mv-btn--sm" href={`/assets/${d.assetId}/#${d.eventId}`}>{d.eventId} ↗</Link> : null}
              {d.state === 'LOCAL_ONLY' ? <span className="mv-row"><Button size="sm" onClick={() => onEdit(d)}>Edit</Button><Button size="sm" variant="ghost" arrow={false} onClick={async () => { try { await deleteLocalDraft(d.clientEventId); } catch (e) { setErr((e as Error).message); } }}>Discard</Button></span> : null}
              {d.state === 'REJECTED' && !d.resubmittedAs ? <Button size="sm" onClick={async () => { try { onEdit(await resubmitAsNew(d.clientEventId)); } catch (e) { setErr((e as Error).message); } }}>Resubmit as new record</Button> : null}
              {d.state === 'REJECTED' && d.resubmittedAs ? <span className="mv-small mv-muted">Resubmitted as <span className="mv-mono">{d.resubmittedAs}</span></span> : null}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
