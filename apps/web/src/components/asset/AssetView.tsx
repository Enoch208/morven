'use client';
import Link from 'next/link';
import type { CheckResult, EvidenceEvent } from '@morven/domain';
import { Frame } from '@/components/app/Frame';
import { ClaimTags, Fields, Photos } from '@/components/app/EventBits';
import { ConflictCallout, EvidenceTimeline, SectionLabel, SeverityMark, StatusChip, type TimelineItem } from '@/components/ui';
import { useAsset, useAssetEvents, useCheckRuns, usePolicy, useReviews, useVerifications, type Asset } from '@/lib/data';
import { CONFLICT_CODES, CONFLICT_WORDS, effectiveCorrections, explain, nodeFor, requirementText } from '@/lib/explain';
import { dayTime, hhmm, roleWords, sourceWords } from '@/lib/format';
import { checkPending } from '@/lib/rank';
import { isLead, useSession } from '@/lib/session';
import { ReconcilePanel } from './ReconcilePanel';
import { VerifyPanel } from './VerifyPanel';

function quoteOf(e: EvidenceEvent | undefined) {
  if (!e) return 'Record not found';
  const f = e.structuredFields;
  if (f?.bypassStatus) return <>{sourceWords(e.sourceType)} · bypass <b>{f.bypassStatus}</b></>;
  if (f?.testResult) return <>{sourceWords(e.sourceType)} · test <b>{f.testResult}</b></>;
  return `“${e.originalText.length > 80 ? `${e.originalText.slice(0, 80)}…` : e.originalText}”`;
}

function Conflict({ asset, results, events }: { asset: Asset; results: CheckResult[]; events: EvidenceEvent[] }) {
  const r = results.find((x) => CONFLICT_CODES.has(x.explanationCode) && x.conflictingEvidenceIds.length >= 2);
  if (!r) return null;
  const byId = new Map(events.map((e) => [e.eventId, e]));
  const sources = r.conflictingEvidenceIds.slice(0, 2).map((id) => {
    const e = byId.get(id);
    return { eventId: id, time: e?.observedAt ? hhmm(e.observedAt)! : 'time unknown', role: e ? e.authorRole : 'UNKNOWN', quote: quoteOf(e), href: `/assets/${asset.assetId}/#${id}` };
  });
  const [a, b] = sources;
  return (
    <ConflictCallout kind={CONFLICT_WORDS[r.explanationCode] ?? 'Conflict'} label={`Conflict on ${asset.assetId}`}
      title={`The ${a!.time} record is contradicted by the ${b!.time} record.`}
      body={`${explain(r.explanationCode)} ${asset.assetId} can’t count as restored while this stands.`} sources={sources} />
  );
}

function Requirement({ r, policyText, assetId }: { r: CheckResult; policyText: string; assetId: string }) {
  const links = [...r.qualifyingEvidenceIds.map((id) => ['qualifying', id] as const), ...r.conflictingEvidenceIds.map((id) => ['conflicting', id] as const), ...r.contextEvidenceIds.map((id) => ['context', id] as const)];
  return (
    <li className="mv-req">
      <div className="mv-spread"><span className="mv-mono">{r.ruleId}</span><span className="mv-row"><SeverityMark severity={r.severity} /><StatusChip value={r.outcome} /></span></div>
      <p className="mv-small" style={{ margin: 0 }}>{policyText}</p>
      <p className="mv-small mv-secondary" style={{ margin: 0 }}>{explain(r.explanationCode)}</p>
      {links.length ? <p className="mv-small" style={{ margin: 0 }}>{links.map(([k, id]) => <span key={k + id}><span className="mv-muted">{k} </span><Link className="mv-mono" href={`/assets/${assetId}/#${id}`}>{id} ↗</Link>{' '}</span>)}</p> : null}
    </li>
  );
}

function View({ assetId }: { assetId: string }) {
  const { session, role } = useSession();
  const orgId = session?.orgId ?? null;
  const asset = useAsset(orgId, assetId);
  const a = asset.data;
  const policy = usePolicy(orgId, a?.policyId, a?.policyVersion);
  const events = useAssetEvents(orgId, assetId);
  const runs = useCheckRuns(orgId, assetId);
  const verifications = useVerifications(orgId, assetId);
  const reviews = useReviews(orgId, assetId);

  if (asset.loading) return <div className="mv-page"><div className="mv-skeleton" /></div>;
  if (!a) return <div className="mv-page"><p className="mv-alert" role="alert">{asset.error === 'permission-denied' ? 'You don’t have access to this asset.' : `No asset ${assetId} in this organisation.`}</p></div>;

  const current = runs.data.find((r) => r.checkRunId === a.latestCheckRunId) ?? null;
  const { effective, pending } = effectiveCorrections(events.data, policy.data, reviews.data);
  const items: TimelineItem[] = events.data.map((e) => ({
    eventId: e.eventId,
    observed: e.observedAt && e.observedAtAuthority !== 'UNKNOWN' ? hhmm(e.observedAt) : null,
    recorded: hhmm(e.recordedAt),
    who: `${roleWords(e.authorRole)} · ${sourceWords(e.sourceType)}${e.synthetic ? ' · synthetic' : ''}`,
    text: e.originalText,
    spans: e.parsedClaims.map((c) => c.sourceSpan),
    node: nodeFor(e),
    superseded: effective.has(e.eventId) ? { byEventId: effective.get(e.eventId)!, href: `#${effective.get(e.eventId)}` } : null,
    row: (
      <>
        <Fields e={e} />
        <ClaimTags e={e} />
        {pending.has(e.eventId) ? <span className="mv-small mv-secondary">Correction <a href={`#${pending.get(e.eventId)}`} className="mv-mono">{pending.get(e.eventId)}</a> pending review</span> : null}
        {e.supersedesEventId ? <span className="mv-small mv-secondary">Corrects <a className="mv-mono" href={`#${e.supersedesEventId}`}>{e.supersedesEventId}</a></span> : null}
        {orgId ? <Photos orgId={orgId} e={e} /> : null}
        <span className="mv-mono mv-muted" title={`recordHash ${e.recordHash}`}>{e.eventId} · rev {e.assetRevision}</span>
      </>
    ),
  }));
  const groups = (['FAIL', 'UNKNOWN', 'PASS', 'NOT_APPLICABLE'] as const).map((o) => [o, current?.results.filter((r) => r.outcome === o) ?? []] as const).filter(([, rs]) => rs.length);
  const ver = verifications.data.find((v) => v.checkRunId === a.latestCheckRunId) ?? null;
  const latestVer = [...verifications.data].sort((x, y) => y.at.localeCompare(x.at))[0] ?? null;

  const next: string[] = [];
  if (a.currentState === 'NEEDS_REVIEW') next.push('Record the missing or corrected evidence, or transfer the open work at handover.');
  if (a.currentState === 'CLAIMED_RESTORED') next.push('A claim is waiting for qualifying evidence.');
  if (a.currentState === 'ELIGIBLE_FOR_HUMAN_VERIFICATION') next.push(isLead(role) ? 'Record documentary verification below.' : 'A shift lead or supervisor records documentary verification.');
  if (a.currentState === 'RECORDED_VERIFIED') next.push('Nothing outstanding. Any new record reopens the check.');

  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title={`${a.assetId} · ${a.criticality}`} as="h1" heading={a.name}
          intro={<>{a.location} · {a.accountableTeam}. Policy <span className="mv-mono">{a.policyId} v{a.policyVersion}</span>.{policy.data ? <> <span className="mv-small mv-muted">{policy.data.demoPolicyNotice}</span></> : null}</>} />
        {checkPending(a) ? <p className="mv-note" role="status">The server is still evaluating revision {a.revision}. The check shown is for revision {a.evaluatedRevision}.</p> : null}
        {current ? <Conflict asset={a} results={current.results} events={events.data} /> : null}
      </section>

      <section className="mv-section mv-asset-cols" aria-label="Asset truth view">
        <div className="mv-stack">
          <SectionLabel index={2} title="Current state" />
          <div className="mv-card mv-stack">
            <StatusChip value={a.currentState} />
            <dl className="mv-dl">
              <dt>Check</dt><dd>{a.checkOutcome ? <span className="mv-row"><StatusChip value={a.checkOutcome} />{a.checkSeverity && a.checkOutcome !== 'PASS' && a.checkOutcome !== 'NOT_APPLICABLE' ? <SeverityMark severity={a.checkSeverity} /> : null}</span> : 'Not evaluated'}</dd>
              <dt>Blockers</dt><dd>{a.unresolvedBlockerCount}</dd>
              <dt>Revision</dt><dd className="mv-mono">{a.revision} (evaluated {a.evaluatedRevision})</dd>
              <dt>Verified</dt><dd>{ver ? <>Documentarily verified by {roleWords(ver.actorRole)} · <span className="mv-mono">{hhmm(ver.at)}</span></> : latestVer ? <>Earlier verification <span className="mv-mono">{latestVer.verificationId}</span> is <b>superseded</b> by newer evidence.</> : 'Not recorded'}</dd>
            </dl>
            <div>
              <p className="mv-card__meta">Next actions</p>
              <ul className="mv-small" style={{ margin: 0, paddingLeft: 'var(--space-2)' }}>{next.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
            <div className="mv-row">
              <Link className="mv-btn mv-btn--secondary mv-btn--sm" href={`/capture/?asset=${a.assetId}`}>Attach evidence</Link>
              <Link className="mv-btn mv-btn--ghost mv-btn--sm" href={`/review/?asset=${a.assetId}`}>Review actions ↗</Link>
            </div>
          </div>
        </div>

        <div className="mv-stack">
          <SectionLabel index={3} title="Evidence timeline" />
          <p className="mv-small mv-secondary" style={{ marginTop: 0 }}>Ordered by observed time. Times in WAT, +01:00; “rec” is when the server accepted the record. ??:?? means the observed time is unknown.</p>
          {events.loading ? <div className="mv-skeleton" /> : events.error ? <p className="mv-alert">Couldn’t read the ledger ({events.error}).</p> : items.length === 0 ? <p className="mv-empty">No records for this asset yet.</p> : <EvidenceTimeline items={items} />}
        </div>

        <div className="mv-stack">
          <SectionLabel index={4} title="Handover checks" />
          {!current ? <p className="mv-empty">{runs.loading ? 'Loading…' : 'Not evaluated yet.'}</p> : (
            <div className="mv-card mv-stack">
              <div className="mv-spread"><StatusChip value={current.outcome} /><Link className="mv-btn mv-btn--ghost mv-btn--sm" href={`/checks/?asset=${a.assetId}&run=${current.checkRunId}`}>Inspect reasoning ↗</Link></div>
              <p className="mv-small" style={{ margin: 0 }}>{explain(current.explanationCode)}</p>
              {groups.map(([o, rs]) => (
                <div key={o}>
                  <p className="mv-card__meta">{o === 'NOT_APPLICABLE' ? 'Not applicable' : o.charAt(0) + o.slice(1).toLowerCase()} · {rs.length}</p>
                  <ul className="mv-plain-list">{rs.map((r) => <Requirement key={r.ruleId} r={r} assetId={a.assetId} policyText={requirementText(policy.data, r.ruleId)} />)}</ul>
                </div>
              ))}
              <p className="mv-mono mv-muted" style={{ margin: 0 }}>{current.checkRunId} · {dayTime(current.computedAt)}</p>
            </div>
          )}
        </div>
      </section>

      <section className="mv-section" aria-labelledby="hist-h">
        <SectionLabel index={5} title="Check history" id="hist-h" heading="Every evaluation is kept." intro="Only the latest run is current. Earlier runs are superseded, never deleted." />
        <div className="mv-card mv-card--flush">
          {runs.data.map((r) => (
            <Link key={r.checkRunId} href={`/checks/?asset=${a.assetId}&run=${r.checkRunId}`} className="mv-list-row mv-row-link">
              <span className="mv-mono">{r.checkRunId}</span>
              <span className="mv-row">{r.checkRunId === a.latestCheckRunId ? <span className="mv-small"><b>Current</b></span> : <span className="mv-small mv-muted">SUPERSEDED</span>}<StatusChip value={r.outcome} /><span className="mv-mono mv-muted">{dayTime(r.computedAt)}</span></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mv-section" id="verify" aria-labelledby="ver-h">
        <SectionLabel index={6} title="Documentary verification" id="ver-h" heading={ver ? 'Documentarily verified against the current check.' : 'Not verified for the current check.'} />
        <VerifyPanel asset={a} run={current} verifications={verifications.data} events={events.data} />
      </section>

      <section className="mv-section" id="reconcile" aria-labelledby="rec-h">
        <SectionLabel index={7} title="Cloud reconciliation" id="rec-h" heading="Ask a cloud model to compare selected records." intro="Optional. Only the records you select are sent, and only after you consent. The result is an AI interpretation; it never changes a check." />
        <ReconcilePanel asset={a} events={events.data} />
      </section>
    </div>
  );
}

export function AssetView({ assetId }: { assetId: string }) {
  return <Frame current="assets"><View assetId={assetId} /></Frame>;
}
