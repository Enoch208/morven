'use client';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { REVIEW_DECISION_KINDS, type ReviewDecisionKind } from '@morven/domain';
import { Frame, useAnnounce } from '@/components/app/Frame';
import { Fields } from '@/components/app/EventBits';
import { ArrowIcon, Button, Field, SectionLabel, Segment, SeverityMark, StatusChip } from '@/components/ui';
import { CommandError, api } from '@/lib/api';
import { useAssetEvents, useAssets, useCheckRun, useHandovers, useReviews, type Asset } from '@/lib/data';
import { explain } from '@/lib/explain';
import { dayTime, hhmm, roleWords, sourceWords } from '@/lib/format';
import { ulid } from 'ulid';
import { byAttention, openSeverity } from '@/lib/rank';
import { isLead, useSession } from '@/lib/session';

const KIND_WORDS: Record<ReviewDecisionKind, string> = {
  REQUEST_CLARIFICATION: 'Request clarification', CHALLENGE_EXTRACTION: 'Challenge extraction', CONFIRM_CORRECTION: 'Confirm correction',
  DISMISS_CANDIDATE: 'Dismiss as not applicable', ESCALATE: 'Escalate',
};
const ERR: Record<string, string> = {
  INSUFFICIENT_ROLE: 'Only a shift lead or supervisor can record review decisions. Confirming a correction needs a verifier who did not write it.',
  BAD_SOURCE_REFERENCE: 'Those records don’t fit this decision (for example, confirming a correction needs exactly one correction record on this asset).',
  INVALID_ARGUMENT: 'Check the reason and the selected records.',
};

/** One discrepancy card: evidence side by side and the review decision form (FR-051). */
function Card({ a }: { a: Asset }) {
  const { session, role } = useSession();
  const announce = useAnnounce();
  const orgId = session?.orgId ?? null;
  const run = useCheckRun(orgId, a.assetId, a.latestCheckRunId);
  const events = useAssetEvents(orgId, a.assetId);
  const reviews = useReviews(orgId, a.assetId);
  const [kind, setKind] = useState<ReviewDecisionKind>('REQUEST_CLARIFICATION');
  const [reason, setReason] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cited = run.data ? [...new Set(run.data.results.flatMap((r) => [...r.conflictingEvidenceIds, ...r.qualifyingEvidenceIds]))] : [];
  const side = events.data.filter((e) => cited.includes(e.eventId)).slice(0, 2);
  const corrections = events.data.filter((e) => e.sourceType === 'CORRECTION');

  const reasonBlock = !isLead(role) ? 'A shift lead or supervisor records review decisions. Switch role from the top bar.'
    : !reason.trim() ? 'Write the reason first.'
    : kind === 'CONFIRM_CORRECTION' && (ids.length !== 1 || !corrections.some((c) => c.eventId === ids[0])) ? 'Select exactly one correction record.'
    : null;

  return (
    <article className="mv-card mv-stack" aria-labelledby={`rv-${a.assetId}`}>
      <div className="mv-spread">
        <div><h3 className="mv-card__title" id={`rv-${a.assetId}`}>{a.assetId}</h3><span className="mv-small mv-secondary">{a.name} · {a.criticality}</span></div>
        <span className="mv-row">{openSeverity(a) ? <SeverityMark severity={openSeverity(a)!} /> : null}<StatusChip value={a.currentState} /></span>
      </div>
      {run.data ? <p className="mv-small" style={{ margin: 0 }}>{explain(run.data.explanationCode)} {run.data.failedRequirements.length ? <>Failing: <span className="mv-mono">{run.data.failedRequirements.join(', ')}</span>. </> : null}{run.data.unknownRequirements.length ? <>Unknown: <span className="mv-mono">{run.data.unknownRequirements.join(', ')}</span>.</> : null}</p> : null}
      {side.length ? (
        <div className="mv-grid-2">
          {side.map((e) => (
            <div key={e.eventId} className="mv-evcard">
              <span className="mv-tl__who">{e.observedAt ? hhmm(e.observedAt) : 'time unknown'} · {roleWords(e.authorRole)} · {sourceWords(e.sourceType)}</span>
              <p className="mv-claim__quote">“{e.originalText}”</p>
              <div className="mv-row"><Fields e={e} />{e.attachments.length ? <span className="mv-small mv-muted">{e.attachments.length} photo(s)</span> : null}{e.supersedesEventId ? <span className="mv-small mv-muted">corrects {e.supersedesEventId}</span> : null}</div>
              <Link className="mv-mono" href={`/assets/${a.assetId}/#${e.eventId}`}>{e.eventId} ↗</Link>
            </div>
          ))}
        </div>
      ) : null}
      <div className="mv-row">
        {a.currentState === 'ELIGIBLE_FOR_HUMAN_VERIFICATION' ? <Link className="mv-btn mv-btn--primary mv-btn--sm" href={`/assets/${a.assetId}/#verify`}>Request verification<span className="mv-btn__arrow"><ArrowIcon /></span></Link> : null}
        <Link className="mv-btn mv-btn--secondary mv-btn--sm" href={`/capture/?asset=${a.assetId}`}>Attach correcting evidence</Link>
        <Link className="mv-btn mv-btn--secondary mv-btn--sm" href="/handovers/">Assign follow-up</Link>
        <Link className="mv-btn mv-btn--ghost mv-btn--sm" href={`/assets/${a.assetId}/`}>Open asset ↗</Link>
      </div>
      <details className="mv-details">
        <summary>Record a review decision</summary>
        <div className="mv-stack" style={{ marginTop: 'var(--space-2)' }}>
          <Field label="Decision">{(p) => (
            <select className="mv-input mv-select" value={kind} onChange={(e) => setKind(e.target.value as ReviewDecisionKind)} {...p}>
              {REVIEW_DECISION_KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
            </select>
          )}</Field>
          {kind === 'DISMISS_CANDIDATE' ? <p className="mv-note">Dismissing never clears a mandatory failing rule. Only recorded evidence changes the check.</p> : null}
          {kind === 'CONFIRM_CORRECTION' ? <p className="mv-info">Makes one correction effective and re-evaluates {a.assetId}. You can’t confirm your own correction.</p> : null}
          <Field label="Reason · required" help="Recorded with your role, the time and the asset’s state.">{(p) => <textarea className="mv-input" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} {...p} />}</Field>
          <Field label="Supporting records" as="group">{() => (
            <ul className="mv-plain-list">
              {events.data.map((e) => (
                <li key={e.eventId}><label className="mv-check">
                  <input type="checkbox" checked={ids.includes(e.eventId)} onChange={(x) => setIds(x.target.checked ? [...ids, e.eventId] : ids.filter((i) => i !== e.eventId))} />
                  <span><span className="mv-mono">{e.eventId}</span> · {sourceWords(e.sourceType)} · {e.observedAt ? hhmm(e.observedAt) : 'time unknown'}</span>
                </label></li>
              ))}
            </ul>
          )}</Field>
          <div>
            <Button variant="secondary" busy={busy} disabledReason={reasonBlock} onClick={async () => {
              if (!orgId) return;
              setBusy(true); setErr(null);
              try {
                await api.recordReviewDecision({ orgId, assetId: a.assetId, kind, reason, eventIds: ids, ...(a.latestCheckRunId ? { checkRunId: a.latestCheckRunId } : {}), idempotencyKey: `rv_${ulid()}` });
                announce(`${KIND_WORDS[kind]} recorded for ${a.assetId}.`);
                setReason(''); setIds([]);
              } catch (e) { setErr(e instanceof CommandError ? ERR[e.code ?? ''] ?? `${e.code ?? e.status}: ${e.message}` : (e as Error).message); }
              finally { setBusy(false); }
            }}>Record decision</Button>
          </div>
          {err ? <p className="mv-alert" role="alert">{err}</p> : null}
        </div>
      </details>
      {reviews.data.length ? (
        <div>
          <p className="mv-card__meta">Decisions on {a.assetId}</p>
          <ul className="mv-plain-list mv-small">
            {[...reviews.data].sort((x, y) => y.at.localeCompare(x.at)).map((r) => (
              <li key={r.reviewId}><b>{KIND_WORDS[r.kind]}</b> · {roleWords(r.actorRole)} · <span className="mv-mono">{dayTime(r.at)}</span> · state before: {r.priorState ?? 'not recorded'}<br />“{r.reason}” {r.eventIds.map((id) => <span key={id} className="mv-mono">{id} </span>)}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

function Review() {
  const q = useSearchParams();
  const focus = q.get('asset');
  const { session } = useSession();
  const orgId = session?.orgId ?? null;
  const assets = useAssets(orgId);
  const handovers = useHandovers(orgId);
  const [sort, setSort] = useState<'severity' | 'recency'>('severity');
  const list = [...assets.data].filter((a) => !focus || a.assetId === focus).sort(sort === 'severity' ? byAttention : (x, y) => y.revision - x.revision);
  const groups: { id: string; title: string; heading: string; items: Asset[] }[] = [
    { id: 'blocked', title: 'Blocked', heading: 'Direct evidence shows a violated condition.', items: list.filter((a) => a.checkOutcome === 'FAIL') },
    { id: 'unknown', title: 'Unknown', heading: 'Required proof is missing or not trustworthy.', items: list.filter((a) => a.checkOutcome === 'UNKNOWN') },
    { id: 'action', title: 'Needs verification', heading: 'Ready for a person to verify the records.', items: list.filter((a) => a.currentState === 'ELIGIBLE_FOR_HUMAN_VERIFICATION') },
    { id: 'resolved', title: 'Recently resolved', heading: 'Documentarily verified or nothing claimed.', items: list.filter((a) => a.currentState === 'RECORDED_VERIFIED' || a.currentState === 'UNVERIFIED') },
  ];
  const openHandovers = handovers.data.filter((h) => h.status === 'UNDER_REVIEW');
  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title="Review queue" as="h1" heading="Discrepancies waiting for a person." intro="Blocked items stay here until recorded evidence changes the check. Nothing disappears because a model failed." />
        <div className="mv-spread">
          <Segment ariaLabel="Sort by" value={sort} onChange={setSort} options={[{ value: 'severity', label: 'Severity' }, { value: 'recency', label: 'Recency' }]} />
          {focus ? <Link href="/review/" className="mv-btn mv-btn--ghost mv-btn--sm">Showing {focus} only · show all ↗</Link> : null}
        </div>
        {openHandovers.length ? <p className="mv-info">{openHandovers.reduce((n, h) => n + h.openActionCount, 0)} open handover action(s) need a named owner. <Link href={`/handovers/?id=${openHandovers[0]!.handoverId}`}>Open the handover</Link>.</p> : null}
      </section>
      {assets.loading ? <div className="mv-skeleton" /> : groups.map((g, i) => (
        <section key={g.id} id={g.id} className="mv-section" aria-labelledby={`g-${g.id}`}>
          <SectionLabel index={i + 2} title={`${g.title} · ${g.items.length}`} id={`g-${g.id}`} heading={g.heading} />
          {g.items.length === 0 ? <p className="mv-empty mv-card">Nothing here.</p> : <div className="mv-stack">{g.items.map((a) => <Card key={a.assetId} a={a} />)}</div>}
        </section>
      ))}
    </div>
  );
}

export default function ReviewPage() {
  return <Frame current="review"><Suspense fallback={<div className="mv-page"><div className="mv-skeleton" /></div>}><Review /></Suspense></Frame>;
}
