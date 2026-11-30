'use client';
import { useEffect, useState } from 'react';
import type { CandidateClaimV1 } from '@morven/domain';
import { Button, ProvenanceTag } from '@/components/ui';
import { extractLocal, localCapability, prepareLocalModel, type CapabilityReport, type Suggestion } from '@/lib/ai';

/**
 * Local extraction panel (FR-030/031, PRD §7.3). Shows the browser's real capability, prepares
 * the model only after a click, and labels results with the SDK's actual inferenceSource.
 * Suggestions are editable candidates; the human confirms each one.
 */
export function AiPanel({ uid, text, assetId, observedAt, beforeRun, onAccept }: {
  uid: string; text: string; assetId: string; observedAt: string | null;
  /** Saves the draft before any AI call (A-04 definition of done). */
  beforeRun: () => Promise<void>;
  onAccept: (c: CandidateClaimV1) => void;
}) {
  const [cap, setCap] = useState<CapabilityReport | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState<'prepare' | 'extract' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ suggestions: Suggestion[]; source: CandidateClaimV1['inferenceSource'] | null } | null>(null);
  const [accepted, setAccepted] = useState<Set<number>>(new Set());

  useEffect(() => { void localCapability().then(setCap); }, []);

  const canExtract = cap?.state === 'READY';
  const needsPrepare = cap?.state === 'DOWNLOADABLE' || cap?.state === 'DOWNLOADING';

  return (
    <section className="mv-card mv-stack" aria-labelledby="ai-h">
      <div className="mv-spread">
        <div>
          <p className="mv-card__meta">AI interpretation · optional</p>
          <h3 className="mv-card__title" id="ai-h">Suggest claims on this device</h3>
        </div>
        <ProvenanceTag source={result?.source ?? null} unavailable={cap?.state === 'UNAVAILABLE' ? 'LOCAL_MODEL_UNAVAILABLE' : null} />
      </div>
      <p className="mv-small mv-secondary" role="status">
        <b>On-device model: {cap ? cap.state : 'checking…'}.</b> {cap?.detail} Local-only mode never falls back to the cloud. You can always add claims by hand below.
      </p>
      {progress !== null && busy === 'prepare' ? (
        <div className={`mv-progress${progress <= 0 ? ' mv-progress--indeterminate' : ''}`} role="progressbar" aria-label="Model download" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <div className="mv-progress__bar" style={progress > 0 ? { width: `${Math.round(progress * 100)}%` } : undefined} />
        </div>
      ) : null}
      <div className="mv-row">
        <Button variant="secondary" size="sm" busy={busy === 'prepare'}
          disabledReason={cap?.state === 'UNAVAILABLE' ? 'Not supported in this browser. Continue with manual claims.' : cap?.state === 'READY' ? null : null}
          onClick={async () => {
            setBusy('prepare'); setErr(null); setProgress(0);
            try { await prepareLocalModel((f) => setProgress(f)); setCap(await localCapability()); }
            catch (e) { setErr(`Preparing the model failed: ${(e as Error).message}`); setCap(await localCapability()); }
            finally { setBusy(null); setProgress(null); }
          }}>{busy === 'prepare' ? 'Preparing on-device AI…' : 'Prepare on-device AI'}</Button>
        <Button variant="primary" size="sm" busy={busy === 'extract'}
          disabledReason={!text.trim() ? 'Write the note first.' : !canExtract ? (needsPrepare ? 'Prepare the on-device model first.' : 'On-device model not ready.') : null}
          onClick={async () => {
            setBusy('extract'); setErr(null); setResult(null); setAccepted(new Set());
            try {
              await beforeRun();
              const r = await extractLocal(uid, text, assetId, observedAt);
              setResult({ suggestions: r.suggestions, source: r.source });
            } catch (e) {
              setErr(`${(e as { code?: string }).code ?? 'ERROR'}: ${(e as Error).message}`);
            } finally { setBusy(null); }
          }}>{busy === 'extract' ? 'Extracting…' : 'Extract claims'}</Button>
      </div>
      {err ? <p className="mv-alert" role="alert">{err} Your note is saved on this device.</p> : null}
      {result ? (
        result.suggestions.length === 0 ? <p className="mv-info">The model found no explicit claims in this note.</p> : (
          <ul className="mv-plain-list">
            {result.suggestions.map((s, i) => (
              <li key={i} className="mv-suggestion">
                <span><span className="mv-mono">{s.claimType} → {s.proposedState}</span><br />“{s.quote}”</span>
                {s.problem ? (
                  <span className="mv-small mv-secondary">{s.problem === 'NOT_FOUND' ? 'Quote not found in your note. Not used.' : `Quote appears ${s.occurrences.length} times. Select the exact words and add the claim by hand.`}</span>
                ) : accepted.has(i) ? <span className="mv-small mv-secondary">Added below. Confirm it there.</span> : (
                  <Button size="sm" onClick={() => { onAccept(s.claim!); setAccepted(new Set(accepted).add(i)); }}>Add as candidate</Button>
                )}
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}
