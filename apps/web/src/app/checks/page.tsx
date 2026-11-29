'use client';
import Link from 'next/link';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Frame } from '@/components/app/Frame';
import { Fields } from '@/components/app/EventBits';
import { SectionLabel, SeverityMark, StatusChip } from '@/components/ui';
import { useAsset, useCheckRun, useEventsById, usePolicy } from '@/lib/data';
import { explain, requirementText } from '@/lib/explain';
import { dayTime, hhmm, roleWords, sourceWords } from '@/lib/format';
import { useSession } from '@/lib/session';

/** /checks?asset=&run= (A-06): one versioned check run, every requirement, every cited record. */
function Check() {
  const q = useSearchParams();
  const assetId = q.get('asset');
  const runId = q.get('run');
  const { session } = useSession();
  const orgId = session?.orgId ?? null;
  const asset = useAsset(orgId, assetId);
  const run = useCheckRun(orgId, assetId, runId);
  const policy = usePolicy(orgId, run.data?.policyId, run.data?.policyVersion);
  const ids = run.data ? [...new Set([...(run.data.restorationClaimEventId ? [run.data.restorationClaimEventId] : []), ...run.data.results.flatMap((r) => [...r.qualifyingEvidenceIds, ...r.conflictingEvidenceIds, ...r.contextEvidenceIds])])] : [];
  const events = useEventsById(orgId, ids);

  if (!assetId || !runId) return <div className="mv-page"><p className="mv-alert">Open a check from an asset page.</p></div>;
  if (run.loading) return <div className="mv-page"><div className="mv-skeleton" /></div>;
  if (!run.data) return <div className="mv-page"><p className="mv-alert" role="alert">Check run <span className="mv-mono">{runId}</span> was not found{run.error ? ` (${run.error})` : ''}.</p></div>;
  const r = run.data;
  const current = asset.data?.latestCheckRunId === r.checkRunId;

  const evCard = (id: string, kind: string) => {
    const e = events.data[id];
    return (
      <li key={kind + id} className="mv-evcard">
        <div className="mv-spread"><span className="mv-small mv-muted">{kind}</span><Link className="mv-mono" href={`/assets/${assetId}/#${id}`}>{id} ↗</Link></div>
        {e ? (
          <>
            <span className="mv-tl__who">{roleWords(e.authorRole)} · {sourceWords(e.sourceType)} · observed {e.observedAt && e.observedAtAuthority !== 'UNKNOWN' ? hhmm(e.observedAt) : 'unknown'} · rec {hhmm(e.recordedAt)}</span>
            <p className="mv-claim__quote">“{e.originalText}”</p>
            <div className="mv-row"><Fields e={e} /></div>
          </>
        ) : <p className="mv-small mv-muted">{events.loading ? 'Loading…' : 'Record not found in the ledger.'}</p>}
      </li>
    );
  };

  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title={`Check · ${assetId}`} as="h1" quiet heading={<>{r.policyId} v{r.policyVersion}</>}
          intro={<>Evaluated against asset revision {r.evaluatedAgainstAssetRevision} at {dayTime(r.computedAt)}. {explain(r.explanationCode)}</>} />
        <div className="mv-row">
          <StatusChip value={r.outcome} />
          {r.outcome === 'FAIL' || r.outcome === 'UNKNOWN' ? <SeverityMark severity={r.severity} /> : null}
          {current ? <span className="mv-small"><b>Current check</b></span> : <span className="mv-note">SUPERSEDED: newer evidence produced a later check run. This run is kept for the record.</span>}
          <Link className="mv-btn mv-btn--ghost mv-btn--sm" href={`/assets/${assetId}/`}>Back to {assetId} ↗</Link>
        </div>
        <p className="mv-mono mv-muted">{r.checkRunId}</p>
        {r.restorationClaimEventId ? <p className="mv-small">Anchored on the repair claim <Link className="mv-mono" href={`/assets/${assetId}/#${r.restorationClaimEventId}`}>{r.restorationClaimEventId} ↗</Link>. Evidence must be observed after it and within {policy.data?.maxAgeHours ?? 24} hours.</p> : <p className="mv-small">No repair claim anchors this check.</p>}
      </section>

      {r.results.map((res, i) => (
        <section key={res.ruleId} className="mv-section" aria-labelledby={`req-${i}`}>
          <SectionLabel index={i + 2} title={res.ruleId} id={`req-${i}`} heading={requirementText(policy.data, res.ruleId)} />
          <div className="mv-card mv-stack">
            <div className="mv-row"><StatusChip value={res.outcome} /><SeverityMark severity={res.severity} /></div>
            <p style={{ margin: 0 }}>{explain(res.explanationCode)}</p>
            {res.missingRequirementCodes.length ? <p className="mv-small mv-secondary" style={{ margin: 0 }}>Missing: <span className="mv-mono">{res.missingRequirementCodes.join(', ')}</span></p> : null}
            {res.qualifyingEvidenceIds.length + res.conflictingEvidenceIds.length + res.contextEvidenceIds.length === 0 ? <p className="mv-small mv-muted" style={{ margin: 0 }}>No records cited.</p> : (
              <ul className="mv-plain-list">
                {res.qualifyingEvidenceIds.map((id) => evCard(id, 'Qualifying'))}
                {res.conflictingEvidenceIds.map((id) => evCard(id, 'Conflicting'))}
                {res.contextEvidenceIds.map((id) => evCard(id, 'Context'))}
              </ul>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

export default function ChecksPage() {
  return <Frame current="assets"><Suspense fallback={<div className="mv-page"><div className="mv-skeleton" /></div>}><Check /></Suspense></Frame>;
}
