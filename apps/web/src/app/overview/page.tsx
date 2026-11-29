'use client';
import Link from 'next/link';
import { Frame } from '@/components/app/Frame';
import { AssetRow, MetricTile, SectionLabel, StatusChip } from '@/components/ui';
import { useAssets, useHandovers, useRecentEvents } from '@/lib/data';
import { dayTime, hhmm, roleWords, sourceWords } from '@/lib/format';
import { byAttention, checkPending, openSeverity } from '@/lib/rank';
import { useSession } from '@/lib/session';
import { useOutbox } from '@/lib/useOutbox';

function Overview() {
  const { session, org } = useSession();
  const orgId = session?.orgId ?? null;
  const assets = useAssets(orgId);
  const handovers = useHandovers(orgId);
  const recent = useRecentEvents(orgId, 6);
  const { pending } = useOutbox();

  const list = [...assets.data].sort(byAttention);
  const blocked = list.filter((a) => a.checkOutcome === 'FAIL');
  const unknown = list.filter((a) => a.checkOutcome === 'UNKNOWN');
  const open = handovers.data.filter((h) => h.status === 'UNDER_REVIEW' || h.status === 'DRAFT');
  const openActions = open.reduce((n, h) => n + h.openActionCount, 0);
  const loading = assets.loading;

  const finding = loading ? 'Reading the asset register…'
    : blocked.length > 0 ? `${blocked.map((a) => a.assetId).join(', ')} can’t count as restored.`
    : unknown.length > 0 ? `${unknown.length} asset${unknown.length === 1 ? ' has' : 's have'} claims nobody has proved yet.`
    : 'No blocked or unknown checks right now.';

  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title="Overview" as="h1" heading={<>What needs attention<br />before handover?</>} intro={<span aria-live="polite">{finding}</span>} />
        {assets.error ? <p className="mv-alert" role="alert">Couldn’t read assets ({assets.error}).</p> : null}
        <div className="mv-grid-3" aria-busy={loading}>
          <MetricTile label="Blocked assets" value={loading ? null : blocked.length} nullWords="Loading…" blocking href="/review/#blocked" />
          <MetricTile label="Unknown" value={loading ? null : unknown.length} nullWords="Loading…" href="/review/#unknown" />
          <MetricTile label="Open handover actions" value={handovers.loading ? null : open.length === 0 ? null : openActions} nullWords={handovers.loading ? 'Loading…' : 'No open handover'} href="/handovers/" />
        </div>
      </section>

      <section className="mv-section" aria-labelledby="ov-assets">
        <SectionLabel index={2} title="Assets" id="ov-assets" heading="Sorted by what blocks handover first." />
        <div className="mv-card mv-card--flush">
          {loading ? <div className="mv-skeleton" /> : list.length === 0 ? <p className="mv-empty">No assets in this organisation.</p> : list.map((a, i) => (
            <AssetRow key={a.assetId} index={i + 1} meta={`${a.policyId} v${a.policyVersion} · ${a.location}`} assetId={a.assetId} name={a.name} criticality={a.criticality} currentState={a.currentState} severity={openSeverity(a)} href={`/assets/${a.assetId}/`} />
          ))}
        </div>
        {list.some(checkPending) ? <p className="mv-note" role="status">A check is still being computed for {list.filter(checkPending).map((a) => a.assetId).join(', ')}. The state shown may change.</p> : null}
      </section>

      <section className="mv-section" aria-labelledby="ov-shift">
        <SectionLabel index={3} title="Active shift" id="ov-shift" heading={org?.shifts ? `${org.shifts.outgoing.label} → ${org.shifts.incoming.label}` : 'Shifts not recorded'} />
        <div className="mv-grid-2">
          <div className="mv-card">
            <p className="mv-card__meta">Shift window · WAT +01:00</p>
            {org?.shifts ? (
              <dl className="mv-dl">
                <dt>Outgoing</dt><dd><span className="mv-mono">{org.shifts.outgoing.shiftId}</span> · {dayTime(org.shifts.outgoing.start)}–{hhmm(org.shifts.outgoing.end)}</dd>
                <dt>Incoming</dt><dd><span className="mv-mono">{org.shifts.incoming.shiftId}</span> · {dayTime(org.shifts.incoming.start)}–{hhmm(org.shifts.incoming.end)}</dd>
              </dl>
            ) : <p className="mv-muted">Not recorded</p>}
          </div>
          <div className="mv-card">
            <p className="mv-card__meta">Handovers</p>
            {handovers.loading ? <div className="mv-skeleton" /> : handovers.data.length === 0 ? (
              <p className="mv-secondary mv-small">No handover started yet. A shift lead or supervisor starts one from <Link href="/handovers/">Handovers</Link>.</p>
            ) : (
              <ul className="mv-plain-list">
                {handovers.data.slice(0, 3).map((h) => (
                  <li key={h.handoverId} className="mv-spread">
                    <Link href={`/handovers/?id=${h.handoverId}`} className="mv-mono">{h.handoverId}</Link>
                    <StatusChip value={h.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section className="mv-section" aria-labelledby="ov-recent">
        <SectionLabel index={4} title="Recent activity" id="ov-recent" heading="Latest records accepted into the ledger." intro="Times in WAT, +01:00. Observed time first; recorded time is when the server accepted it." />
        <div className="mv-card mv-card--flush">
          {recent.loading ? <div className="mv-skeleton" /> : recent.data.length === 0 ? <p className="mv-empty">Nothing recorded yet.</p> : recent.data.map((e) => (
            <Link key={e.eventId} href={`/assets/${e.assetId}/#${e.eventId}`} className="mv-list-row mv-row-link">
              <span className="mv-mono">{e.observedAt ? hhmm(e.observedAt) : 'Time unknown'} <span className="mv-muted">rec {hhmm(e.recordedAt)}</span></span>
              <span className="mv-grow"><b>{e.assetId}</b> · {roleWords(e.authorRole)} · {sourceWords(e.sourceType)}<br /><span className="mv-secondary mv-small">“{e.originalText.length > 110 ? `${e.originalText.slice(0, 110)}…` : e.originalText}”</span></span>
              <span className="mv-mono mv-muted">{e.eventId} ↗</span>
            </Link>
          ))}
        </div>
        {pending.length > 0 ? <p className="mv-note">{pending.length} record{pending.length === 1 ? '' : 's'} on this device {pending.length === 1 ? 'is' : 'are'} not in the ledger yet. <Link href="/capture/#outbox">Open the outbox</Link>.</p> : null}
      </section>
    </div>
  );
}

export default function OverviewPage() {
  return <Frame current="overview"><Overview /></Frame>;
}
