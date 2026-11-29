import { StatusChip } from '@/components/ui';

/** The product in 30 seconds: three plain steps on the real FACP-02 example. */
export function Explainer() {
  const steps = [
    { n: '01', t: 'Someone says it’s fixed.', b: 'At 16:12 a technician writes “FACP-02 Zone 3 fault cleared, ready for handover.” Shift handovers run on notes like this.', chip: <StatusChip value="CLAIMED_RESTORED" /> },
    { n: '02', t: 'MORVEN checks the records.', b: 'At 16:18 an inspection found the zone bypass still ON, and no test was recorded. The fire-panel rule needs both, so FACP-02 is flagged.', chip: <StatusChip value="NEEDS_REVIEW" /> },
    { n: '03', t: 'The next shift sees the truth.', b: 'They sign for the open work, or close it once a person verifies the proof. Nothing is shown as safer than the records say.', chip: <StatusChip value="ACKNOWLEDGED_WITH_OPEN_ACTIONS" /> },
  ];
  return (
    <div className="mv-explain">
      <ol className="mv-explain__steps">
        {steps.map((s) => (
          <li key={s.n} className="mv-explain__step">
            <span className="mv-explain__n">{s.n}</span>
            <h3 className="mv-explain__t">{s.t}</h3>
            <p className="mv-explain__b">{s.b}</p>
            <div>{s.chip}</div>
          </li>
        ))}
      </ol>
      <p className="mv-explain__who"><b>Who it’s for:</b> maintenance teams that hand over buildings and plant between shifts: fire alarm panels, backup generators, access-controlled doors. MORVEN supports documentary review; it is not a safety certificate.</p>
    </div>
  );
}
