import Link from 'next/link';

/** The guided canonical scenario (TRD §16 D-01…D-11), as instructions mapped to screens. */
export const DEMO_STEPS: { id: string; role: string; text: string; href: string; link: string }[] = [
  { id: 'D-01', role: 'Technician', text: 'Choose FACP-02 and type the 16:12 claim: "FACP-02 Zone 3 fault cleared, detectors operational, ready for handover."', href: '/capture/?asset=FACP-02', link: 'Capture' },
  { id: 'D-02', role: 'Technician', text: 'Press "Prepare on-device AI", wait until it is ready, then extract. The tag shows the SDK’s actual source.', href: '/capture/?asset=FACP-02', link: 'Capture' },
  { id: 'D-03', role: 'Technician', text: 'Confirm the claim and submit. It appears in the timeline verbatim, with its author.', href: '/assets/FACP-02/', link: 'FACP-02' },
  { id: 'D-04', role: 'Supervisor', text: 'Record the 16:18 inspection with bypass ON. FACP-02 fails with two linked sources.', href: '/capture/?asset=FACP-02&type=INSPECTION_RECORD', link: 'Capture' },
  { id: 'D-05', role: 'Supervisor', text: 'Select the two records, give consent and run cloud reconciliation. The check does not change.', href: '/assets/FACP-02/#reconcile', link: 'Reconcile' },
  { id: 'D-06', role: 'Shift lead', text: 'Create a handover, assign FACP-02 to yourself and acknowledge it: "Open action accepted", not verified.', href: '/handovers/', link: 'Handovers' },
  { id: 'D-07', role: 'Technician', text: 'Go offline and capture a follow-up note. It stays "On this device only" and survives a refresh.', href: '/capture/?asset=FACP-02', link: 'Capture' },
  { id: 'D-08', role: 'Technician', text: 'Reconnect. Record bypass OFF at 16:30 and a PASS test at 16:35. FACP-02 becomes eligible for verification.', href: '/capture/?asset=FACP-02&type=INSPECTION_RECORD', link: 'Capture' },
  { id: 'D-09', role: 'Shift lead', text: 'Record documentary verification citing the OFF and PASS records.', href: '/assets/FACP-02/#verify', link: 'FACP-02' },
  { id: 'D-10', role: 'Supervisor', text: 'Create a handover of FACP-02 and finalize "Close verified".', href: '/handovers/', link: 'Handovers' },
  { id: 'D-11', role: 'Technician', text: 'Record a FAIL test at 16:40. FACP-02 reopens; the earlier verification is kept and marked superseded.', href: '/capture/?asset=FACP-02&type=FUNCTIONAL_TEST', link: 'Capture' },
];

export function Guide() {
  return (
    <ol className="mv-card mv-card--flush mv-guide">
      {DEMO_STEPS.map((s) => (
        <li key={s.id} className="mv-list-row">
          <span className="mv-guide__step"><span className="mv-mono mv-guide__id">{s.id}</span><span className="mv-guide__role">{s.role}</span></span>
          <span className="mv-guide__text">{s.text}</span>
          <Link className="mv-btn mv-btn--ghost mv-btn--sm" href={s.href}>{s.link} ↗</Link>
        </li>
      ))}
    </ol>
  );
}
