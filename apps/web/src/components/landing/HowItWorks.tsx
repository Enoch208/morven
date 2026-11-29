'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { FailIcon, PassIcon, ProvenanceTag, StatusChip, SyncState, TransferIcon, UnknownIcon, VerifiedIcon } from '@/components/ui';

type Step = { id: string; title: string; body: string; pane: ReactNode };

function Req({ code, outcome }: { code: string; outcome: 'FAIL' | 'UNKNOWN' | 'PASS' }) {
  return <div className="mv-hiw__req"><span className="mv-mono">{code}</span><StatusChip value={outcome} /></div>;
}

/** Tiny observed-time axis for the Check and Resolve panes. */
function Axis({ marks }: { marks: { t: string; x: number; tone: 'claim' | 'fail' | 'pass'; label: string }[] }) {
  const color = { claim: 'var(--cobalt-500)', fail: 'var(--fail-solid)', pass: 'var(--pass-solid)' };
  return (
    <svg className="mv-hiw__axis" viewBox="0 0 320 64" aria-hidden="true">
      <line x1="8" y1="30" x2="312" y2="30" stroke="var(--line-strong)" />
      {marks.map((m) => (
        <g key={m.t + m.label}>
          {m.tone === 'claim' ? <circle cx={m.x} cy={30} r={5} fill="var(--paper)" stroke={color.claim} strokeWidth={2} />
            : m.tone === 'fail' ? <rect x={m.x - 5} y={25} width={10} height={10} rx={1.5} fill={color.fail} />
            : <circle cx={m.x} cy={30} r={5} fill={color.pass} />}
          <text x={m.x} y={14} textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="var(--ink)">{m.t}</text>
          <text x={m.x} y={54} textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fill="var(--ink-muted)">{m.label}</text>
        </g>
      ))}
    </svg>
  );
}

const STEPS: Step[] = [
  {
    id: '01', title: 'Capture', body: 'A technician writes what they saw. The note is kept verbatim and saved on the device first, even offline.',
    pane: (
      <div className="mv-card mv-hiw__card">
        <p className="mv-card__meta">FACP-02 · observed 16:12 · WAT</p>
        <p className="mv-hiw__note"><mark>Zone 3 fault cleared</mark>, detectors operational, ready for handover.</p>
        <div className="mv-row"><span className="mv-small mv-muted">AI interpretation</span><ProvenanceTag source="ON_DEVICE" /><span className="mv-mono mv-muted">RESTORATION_CLAIM</span></div>
        <SyncState state="LOCAL_ONLY" />
      </div>
    ),
  },
  {
    id: '02', title: 'Check', body: 'A deterministic policy compares the claim with every later record. A claim alone never passes.',
    pane: (
      <div className="mv-card mv-hiw__card">
        <p className="mv-card__meta">FIRE_PANEL_RESTORE v1 · FACP-02</p>
        <Axis marks={[{ t: '16:12', x: 70, tone: 'claim', label: 'claim' }, { t: '16:18', x: 210, tone: 'fail', label: 'bypass ON' }]} />
        <Req code="BYPASS_OFF_CONFIRMATION" outcome="FAIL" />
        <Req code="POST_REPAIR_FUNCTIONAL_TEST" outcome="UNKNOWN" />
        <Req code="NO_UNRESOLVED_FAULT_REPORT" outcome="PASS" />
      </div>
    ),
  },
  {
    id: '03', title: 'Resolve', body: 'New evidence re-runs the check. A named shift lead records documentary verification, citing the records.',
    pane: (
      <div className="mv-card mv-hiw__card">
        <p className="mv-card__meta">FACP-02 · revision 4</p>
        <Axis marks={[{ t: '16:12', x: 40, tone: 'claim', label: 'claim' }, { t: '16:18', x: 120, tone: 'fail', label: 'bypass ON' }, { t: '16:30', x: 200, tone: 'pass', label: 'bypass OFF' }, { t: '16:35', x: 280, tone: 'pass', label: 'test PASS' }]} />
        <div className="mv-row"><StatusChip value="ELIGIBLE_FOR_HUMAN_VERIFICATION" /><span className="mv-mono mv-muted">→</span><StatusChip value="RECORDED_VERIFIED" /></div>
        <p className="mv-small mv-secondary" style={{ margin: 0 }}>Documentarily verified by Shift lead · 16:52 · cites evt_bypass_off, evt_test_pass</p>
      </div>
    ),
  },
  {
    id: '04', title: 'Hand over', body: 'Open work is transferred to a named owner, or the handover closes verified. The two never look alike.',
    pane: (
      <div className="mv-hiw__outcomes">
        <div className="mv-outcome mv-outcome--transfer">
          <span className="mv-outcome__kind"><TransferIcon />Transfer open work</span>
          <p className="mv-outcome__title">Open action accepted</p>
          <p className="mv-outcome__body">Equipment is <b>not</b> verified.</p>
        </div>
        <div className="mv-outcome mv-outcome--close">
          <span className="mv-outcome__kind"><PassIcon />Close verified</span>
          <p className="mv-outcome__title">All checks passed</p>
          <p className="mv-outcome__body">Every asset documentarily verified.</p>
        </div>
      </div>
    ),
  },
];

/** "How it works" (after idea-ref): numbered steps beside a pane showing that step's real UI. */
export function HowItWorks() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setActive((a) => (a + 1) % STEPS.length), 5000);
    return () => clearInterval(t);
  }, [paused]);
  const icons = [<UnknownIcon key="u" />, <FailIcon key="f" />, <VerifiedIcon key="v" />, <TransferIcon key="t" />];
  return (
    <div className="mv-hiw">
      <ol className="mv-hiw__steps" role="tablist" aria-label="How MORVEN works" aria-orientation="vertical">
        {STEPS.map((s, i) => (
          <li key={s.id}>
            <button type="button" role="tab" id={`hiw-tab-${i}`} aria-selected={i === active} aria-controls="hiw-pane"
              className={`mv-hiw__step${i === active ? ' is-active' : ''}`} onClick={() => { setActive(i); setPaused(true); }}>
              <span className="mv-hiw__num">{s.id} · {s.title}</span>
              <span className="mv-hiw__title">{icons[i]}{s.title}</span>
              {i === active ? <span className="mv-hiw__body">{s.body}</span> : null}
            </button>
          </li>
        ))}
      </ol>
      <div className="mv-hiw__pane" id="hiw-pane" role="tabpanel" aria-labelledby={`hiw-tab-${active}`} aria-live="polite">
        <div key={active} className="mv-hiw__stage">{STEPS[active]!.pane}</div>
      </div>
    </div>
  );
}
