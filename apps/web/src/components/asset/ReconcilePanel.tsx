'use client';
import { useEffect, useRef, useState } from 'react';
import type { EvidenceEvent } from '@morven/domain';
import { Button, ProvenanceTag } from '@/components/ui';
import { CLOUD_MODEL, grantConsent, reconcileInCloud, type ReconcileResult } from '@/lib/ai';
import type { Asset } from '@/lib/data';
import { hhmm, roleWords, sourceWords } from '@/lib/format';
import { useSession } from '@/lib/session';

/**
 * D-05 / FR-032 / FR-034: consented ONLY_IN_CLOUD reconciliation of selected records. Consent is
 * bound to the exact event IDs shown; the result is labelled as AI interpretation and never
 * touches the policy result.
 */
export function ReconcilePanel({ asset, events }: { asset: Asset; events: EvidenceEvent[] }) {
  const { session, role, online } = useSession();
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<ReconcileResult | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (confirming) dialogRef.current?.focus(); }, [confirming]);
  const chosen = events.filter((e) => selected.includes(e.eventId));

  return (
    <div className="mv-grid-2">
      <div className="mv-card mv-stack">
        <p className="mv-card__meta">Select records to send</p>
        <ul className="mv-plain-list">
          {events.map((e) => (
            <li key={e.eventId}><label className="mv-check">
              <input type="checkbox" checked={selected.includes(e.eventId)} onChange={(x) => { setConfirming(false); setSelected(x.target.checked ? [...selected, e.eventId] : selected.filter((s) => s !== e.eventId)); }} />
              <span><span className="mv-mono">{e.eventId}</span> · {e.observedAt ? hhmm(e.observedAt) : 'time unknown'} · {sourceWords(e.sourceType)}</span>
            </label></li>
          ))}
        </ul>
        <div>
          <Button variant="secondary" disabledReason={!online ? 'Offline. Nothing can be sent to the cloud.' : selected.length < 2 ? 'Select at least two records.' : null} onClick={() => setConfirming(true)}>Review what will be sent</Button>
        </div>
        {confirming ? (
          <div className="mv-consent" role="dialog" aria-modal="false" aria-labelledby="consent-h" tabIndex={-1} ref={dialogRef}>
            <h4 id="consent-h" className="mv-card__title">Send {chosen.length} records to a cloud model?</h4>
            <p className="mv-small">Firebase AI Logic will send the verbatim text, observed time, record type and author role of only these records to <span className="mv-mono">{CLOUD_MODEL}</span> (Gemini, in the cloud). Nothing else is sent. Consent applies to this request only.</p>
            <ul className="mv-small">{chosen.map((e) => <li key={e.eventId}><span className="mv-mono">{e.eventId}</span> · {roleWords(e.authorRole)} · “{e.originalText.slice(0, 70)}{e.originalText.length > 70 ? '…' : ''}”</li>)}</ul>
            <div className="mv-row">
              <Button variant="primary" busy={busy} onClick={async () => {
                if (!session) return;
                setBusy(true); setErr(null); setResult(null);
                try {
                  const consent = await grantConsent(session.uid, session.orgId, chosen.map((e) => e.eventId), role ?? 'UNKNOWN');
                  const r = await reconcileInCloud(session.uid, consent, chosen.map((e) => ({ eventId: e.eventId, observedAt: e.observedAt, text: e.originalText, sourceType: e.sourceType, authorRole: e.authorRole })));
                  setResult(r); setConfirming(false);
                } catch (e) {
                  setErr(`${(e as { code?: string }).code ?? 'ERROR'}: ${(e as Error).message}`);
                } finally { setBusy(false); }
              }}>Send with my consent</Button>
              <Button variant="ghost" arrow={false} onClick={() => setConfirming(false)}>Cancel</Button>
            </div>
          </div>
        ) : null}
        {err ? <p className="mv-alert" role="alert">Cloud reconciliation did not run. {err}</p> : null}
      </div>
      <div className="mv-card mv-stack" aria-live="polite">
        <div className="mv-spread"><p className="mv-card__meta">AI interpretation · not a check result</p><ProvenanceTag source={result?.source ?? null} /></div>
        {!result ? <p className="mv-small mv-secondary">Not run.</p> : (
          <>
            <p className="mv-small mv-muted">Sent to cloud model with your consent: {result.audit.usedInputEventIds.join(', ')}</p>
            {result.narrative ? <p style={{ margin: 0 }}>{result.narrative}</p> : null}
            <ul className="mv-plain-list">
              {result.discrepancies.map((d, i) => (
                <li key={i} className="mv-small">
                  {d.summary}<br />
                  {d.citedEventIds.map((id) => <a key={id} className="mv-mono" href={`#${id}`}>{id} </a>)}
                  {d.removedIds.length ? <span className="mv-field__error">Removed citations not in the input: {d.removedIds.join(', ')}</span> : null}
                </li>
              ))}
            </ul>
            <p className="mv-small mv-muted">The Handover Check for {asset.assetId} is unchanged: only recorded evidence can change it.</p>
          </>
        )}
      </div>
    </div>
  );
}
