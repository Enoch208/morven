'use client';
import { useEffect, useMemo, useState } from 'react';
import type { CheckRunSnapshot, EvidenceEvent, VerificationRecord } from '@morven/domain';
import { useAnnounce } from '@/components/app/Frame';
import { Button, Field } from '@/components/ui';
import { CommandError, api } from '@/lib/api';
import type { Asset } from '@/lib/data';
import { hhmm, roleWords, sourceWords } from '@/lib/format';
import { isLead, useSession } from '@/lib/session';

const ERR: Record<string, string> = {
  CONCURRENT_UPDATE: 'Someone added evidence since you opened this. Review the latest check and try again.',
  REQUIRED_EVIDENCE_MISSING: 'The current check is not passing, so it can’t be verified.',
  BAD_SOURCE_REFERENCE: 'Only qualifying records of the current check can be cited.',
  INSUFFICIENT_ROLE: 'Only a shift lead or supervisor can record verification.',
};

/** D-09: documentary verification bound to the current check run, citing qualifying records. */
export function VerifyPanel({ asset, run, verifications, events }: { asset: Asset; run: CheckRunSnapshot | null; verifications: VerificationRecord[]; events: EvidenceEvent[] }) {
  const { session, role } = useSession();
  const announce = useAnnounce();
  const qualifying = useMemo(() => [...new Set(run?.results.flatMap((r) => r.qualifyingEvidenceIds) ?? [])], [run]);
  const [cited, setCited] = useState<string[]>(qualifying);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setCited(qualifying), [qualifying]);
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const eligible = run?.outcome === 'PASS' && asset.currentState === 'ELIGIBLE_FOR_HUMAN_VERIFICATION' && run.checkRunId === asset.latestCheckRunId;

  const reason = !eligible
    ? asset.currentState === 'RECORDED_VERIFIED' ? 'Already verified for the current check.' : `Verification needs a passing current check. Current check: ${run?.outcome ?? 'not evaluated'}.`
    : !isLead(role) ? 'A shift lead or supervisor records verification. Switch role from the top bar.'
    : cited.length === 0 ? 'Cite at least one qualifying record.'
    : !confirm ? 'Tick the confirmation first.' : null;

  return (
    <div className="mv-grid-2">
      <div className="mv-card mv-stack">
        <p className="mv-card__meta">Record verification</p>
        {eligible ? (
          <>
            <Field label="Cite qualifying records" as="group">{() => (
              <ul className="mv-plain-list">
                {qualifying.map((id) => {
                  const e = byId.get(id);
                  return (
                    <li key={id}><label className="mv-check">
                      <input type="checkbox" checked={cited.includes(id)} onChange={(x) => setCited(x.target.checked ? [...cited, id] : cited.filter((c) => c !== id))} />
                      <span><span className="mv-mono">{id}</span>{e ? <> · {hhmm(e.observedAt)} · {roleWords(e.authorRole)} · {sourceWords(e.sourceType)}</> : null}</span>
                    </label></li>
                  );
                })}
              </ul>
            )}</Field>
            <Field label="Note · optional">{(p) => <textarea className="mv-input" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} {...p} />}</Field>
            <label className="mv-check"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> I reviewed these records. This is documentary verification, not a physical safety certification.</label>
          </>
        ) : null}
        <div>
          <Button variant="primary" busy={busy} disabledReason={reason} onClick={async () => {
            if (!session || !run) return;
            setBusy(true); setErr(null);
            try {
              const r = await api.recordVerification({ orgId: session.orgId, assetId: asset.assetId, expectedCheckRunId: run.checkRunId, citedEvidenceIds: cited, confirmation: true, ...(note ? { note } : {}) });
              announce(`${asset.assetId} documentarily verified${r.replayed ? ' (already recorded)' : ''}.`);
              setConfirm(false); setNote('');
            } catch (e) {
              setErr(e instanceof CommandError ? ERR[e.code ?? ''] ?? `${e.code ?? e.status}: ${e.message}` : (e as Error).message);
            } finally { setBusy(false); }
          }}>Record verification</Button>
        </div>
        {err ? <p className="mv-alert" role="alert">{err}</p> : null}
      </div>
      <div className="mv-card mv-stack">
        <p className="mv-card__meta">Verification history</p>
        {verifications.length === 0 ? <p className="mv-small mv-secondary">Not recorded.</p> : (
          <ul className="mv-plain-list">
            {[...verifications].sort((a, b) => b.at.localeCompare(a.at)).map((v) => (
              <li key={v.verificationId} className="mv-small">
                <b>{v.checkRunId === asset.latestCheckRunId ? 'Current' : 'Superseded by newer evidence'}</b> · {roleWords(v.actorRole)} · <span className="mv-mono">{hhmm(v.at)}</span><br />
                <span className="mv-mono mv-muted">{v.verificationId}</span><br />
                Cited: {v.citedEvidenceIds.map((id) => <a key={id} className="mv-mono" href={`#${id}`}>{id} </a>)}
                {v.note ? <><br />“{v.note}”</> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
