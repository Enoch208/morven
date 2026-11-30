'use client';
import { useState } from 'react';
import { ASSET_STATES, CHECK_OUTCOMES, HANDOVER_STATUS, SEVERITIES, SYNC_STATES } from '@morven/domain';
import {
  AppShell, AssetRow, Button, ConflictCallout, EvidenceTimeline, Field, HandoverOutcome, MetricTile,
  ProvenanceTag, SectionLabel, Segment, SeverityMark, StatusChip, SyncState,
} from '@/components/ui';

/** /dev/ui — every design-system component in all its states (mirrors gallery.html). */
export default function DevUi() {
  const [kind, setKind] = useState<'NOTE' | 'INSPECTION' | 'TEST' | 'CORRECTION'>('INSPECTION');
  return (
    <AppShell current="overview" end={<><SyncState state="QUEUED" words="2 queued" /><ProvenanceTag source={null} /><Button size="sm">Shift lead ▾</Button></>}>
      <div className="mv-page">
        <section className="mv-section">
          <SectionLabel index={1} title="Buttons" heading="Button" as="h1" quiet />
          <div className="mv-row">
            <Button variant="primary">Record verification</Button>
            <Button variant="secondary">Request clarification</Button>
            <Button variant="ghost" arrow="arrow">View source</Button>
            <Button variant="primary" size="sm">Ingest</Button>
            <Button variant="primary" size="lg">Submit evidence</Button>
            <Button variant="secondary" busy>Sending…</Button>
          </div>
          <div style={{ marginTop: 'var(--space-3)' }}>
            <Button variant="primary" arrow="check" disabledReason="FACP-02 still fails BYPASS_OFF_CONFIRMATION. Resolve it or transfer open work.">Finalize: all checks passed</Button>
          </div>
        </section>

        <section className="mv-section">
          <SectionLabel index={2} title="Status" heading="StatusChip and severity" />
          <div className="mv-stack">
            <div className="mv-row">{CHECK_OUTCOMES.map((v) => <StatusChip key={v} value={v} />)}</div>
            <div className="mv-row">{ASSET_STATES.map((v) => <StatusChip key={v} value={v} />)}</div>
            <div className="mv-row">{HANDOVER_STATUS.map((v) => <StatusChip key={v} value={v} />)}</div>
            <div className="mv-row" style={{ gap: 'var(--space-3)' }}>{SEVERITIES.map((s) => <SeverityMark key={s} severity={s} />)}</div>
          </div>
        </section>

        <section className="mv-section">
          <SectionLabel index={3} title="Provenance" heading="ProvenanceTag" />
          <div className="mv-row">
            <ProvenanceTag source="ON_DEVICE" />
            <ProvenanceTag source="IN_CLOUD" />
            <ProvenanceTag source="HUMAN_ENTRY" />
            <ProvenanceTag source={null} />
            <ProvenanceTag source={null} unavailable="LOCAL_MODEL_UNAVAILABLE" />
          </div>
          <p className="mv-mono mv-muted">Requested: local-only · Actual: <span style={{ color: 'var(--cobalt-600)' }}>ON_DEVICE</span></p>
        </section>

        <section className="mv-section">
          <SectionLabel index={4} title="Sync" heading="SyncState" />
          <div className="mv-grid-3">{SYNC_STATES.map((s) => <SyncState key={s} state={s} reasonCode={s === 'REJECTED' ? 'MISSING_ATTACHMENT' : null} />)}</div>
        </section>

        <section className="mv-section">
          <SectionLabel index={5} title="Current checks" heading="FACP-02 can't count as restored yet." intro="A later inspection contradicts the 16:12 claim, and no qualifying test was recorded." />
        </section>

        <section className="mv-section">
          <SectionLabel index={6} title="Metrics" heading="MetricTile" />
          <div className="mv-grid-3">
            <MetricTile label="Blocked assets" value={1} blocking />
            <MetricTile label="Unknown" value={1} />
            <MetricTile label="Last cloud run" value={null} nullWords="Not run yet" />
          </div>
        </section>

        <section className="mv-section">
          <SectionLabel index={7} title="Assets" heading="AssetRow" />
          <div className="mv-card mv-card--flush">
            <AssetRow assetId="FACP-02" name="Fire alarm control panel 2" criticality="HIGH" currentState="NEEDS_REVIEW" severity="BLOCKER" href="#" />
            <AssetRow assetId="GEN-01" name="Backup generator 1" criticality="HIGH" currentState="ELIGIBLE_FOR_HUMAN_VERIFICATION" href="#" />
            <AssetRow assetId="DOOR-04" name="Access-controlled fire door 4" criticality="MEDIUM" currentState="CLAIMED_RESTORED" severity="WARNING" href="#" />
          </div>
        </section>

        <section className="mv-section">
          <SectionLabel index={8} title="Conflict" heading="ConflictCallout" />
          <ConflictCallout
            kind="Claim contradicted"
            label="Conflict on FACP-02"
            title="The 16:12 claim is contradicted by the 16:18 inspection."
            body="Bypass was recorded ON six minutes after the fault was reported cleared, and no functional test followed."
            sources={[
              { time: '16:12', role: 'TECHNICIAN', quote: '"FACP-02 Zone 3 fault cleared…"', eventId: 'evt_claim', href: '#' },
              { time: '16:18', role: 'SUPERVISOR', quote: <>Inspection · bypass <b style={{ color: 'var(--fail-on-panel)' }}>ON</b></>, eventId: 'evt_inspection', href: '#' },
            ]}
          />
        </section>

        <section className="mv-section">
          <SectionLabel index={9} title="Timeline" heading="EvidenceTimeline" intro="Times in WAT, +01:00." />
          <EvidenceTimeline
            items={[
              { eventId: 'evt_claim', observed: '16:12', recorded: '16:13', who: 'Technician · Human note', text: 'FACP-02 Zone 3 fault cleared, detectors operational, ready for handover.', spans: [{ start: 0, end: 28 }], node: 'claim', href: '#', row: <><StatusChip value="CLAIMED_RESTORED" /><span className="mv-small mv-muted">AI interpretation</span><ProvenanceTag source="ON_DEVICE" /></> },
              { eventId: 'evt_inspection', observed: '16:18', recorded: '16:18', who: 'Supervisor · Inspection record', text: 'Panel shows Zone 3 bypass still active. No test recorded.', node: 'fail', row: <span className="mv-mono">bypassStatus: <b style={{ color: 'var(--fail-solid)' }}>ON</b></span> },
              { eventId: 'evt_old', observed: '16:20', recorded: '16:21', who: 'Technician · Inspection record', text: 'Bypass off (entered on the wrong panel).', node: 'unknown', superseded: { byEventId: 'evt_fix', href: '#' } },
              { eventId: 'evt_test', observed: '16:35', recorded: '16:41', who: 'Technician · Functional test', text: 'Zone 3 detector test completed.', node: 'pass', row: <span className="mv-mono">testResult: <b style={{ color: 'var(--pass-solid)' }}>PASS</b></span> },
              { eventId: 'evt_untimed', observed: null, recorded: '18:00', who: 'Technician · Human note', text: 'Photo from earlier, time unknown.', node: 'unknown' },
            ]}
          />
        </section>

        <section className="mv-section">
          <SectionLabel index={10} title="Handover" heading="HandoverOutcome" />
          <HandoverOutcome
            transfer={{ title: 'Hand FACP-02 to the evening shift', body: <>Accepts responsibility for 1 open action. Equipment is <b>not</b> verified.</>, actionLabel: 'Acknowledge and transfer' }}
            close={{ title: 'Finalize: all checks passed', body: 'Needs every asset documentarily verified against its current check.', actionLabel: 'Finalize', disabledReason: 'Blocked: FACP-02 fails BYPASS_OFF_CONFIRMATION.' }}
          />
        </section>

        <section className="mv-section">
          <SectionLabel index={11} title="Forms" heading="Field and Segment" />
          <div className="mv-stack" style={{ maxWidth: 520, gap: 'var(--space-3)' }}>
            <Field label="Record type" as="group">{() => <Segment ariaLabel="Record type" value={kind} onChange={setKind} options={[{ value: 'NOTE', label: 'Note' }, { value: 'INSPECTION', label: 'Inspection' }, { value: 'TEST', label: 'Test' }, { value: 'CORRECTION', label: 'Correction' }]} />}</Field>
            <Field label="Observed at · WAT +01:00" help="Defaulted to the demo day. Recorded time is added by the server.">{(p) => <input className="mv-input mv-mono" defaultValue="2026-11-22 16:30" {...p} />}</Field>
            <Field label="Note" error="Write what you observed before submitting.">{(p) => <textarea className="mv-input" {...p} />}</Field>
            <Field label="Source note (immutable)">{(p) => <textarea className="mv-input" readOnly value="FACP-02 Zone 3 fault cleared, detectors operational, ready for handover." {...p} />}</Field>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
