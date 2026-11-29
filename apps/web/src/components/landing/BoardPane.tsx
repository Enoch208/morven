import { FailIcon, PassIcon, UnknownIcon, ConflictIcon } from '@/components/ui';

/**
 * Framed product illustration under the hero (after docs/vid-ref/idea-ref): a static,
 * synthetic snapshot of the overview drawn with design-system classes. Not live data.
 */
export function BoardPane() {
  const rows: { id: string; name: string; sev: string | null; chip: string; family: string; icon: 'fail' | 'unknown' | 'pass' }[] = [
    { id: 'FACP-02', name: 'Fire alarm control panel 2 · HIGH', sev: 'blocker', chip: 'Needs review', family: 'fail', icon: 'fail' },
    { id: 'DOOR-04', name: 'Access-controlled fire door 4 · MEDIUM', sev: 'blocker', chip: 'Claimed, not verified', family: 'unknown', icon: 'unknown' },
    { id: 'GEN-01', name: 'Backup generator 1 · HIGH', sev: null, chip: 'Eligible for verification', family: 'pass', icon: 'pass' },
  ];
  const Icon = { fail: FailIcon, unknown: UnknownIcon, pass: PassIcon };
  return (
    <figure className="mv-board" aria-label="Illustration of the MORVEN overview with synthetic data">
      <div className="mv-board__chrome" aria-hidden="true">
        <span className="mv-board__dots"><i /><i /><i /></span>
        <span className="mv-board__url">morven-web.vercel.app/overview</span>
        <span className="mv-board__tag">Illustration · synthetic</span>
      </div>
      <div className="mv-board__body" aria-hidden="true">
        <aside className="mv-board__side">
          <p className="mv-board__org"><span className="mv-nav__mark" />North Quay</p>
          {['Overview', 'Handover', 'Assets', 'Capture', 'Review', 'Diagnostics'].map((n, i) => <p key={n} className={`mv-board__nav${i === 0 ? ' is-on' : ''}`}>{n}</p>)}
          <p className="mv-board__sync"><span className="mv-sync mv-sync--processed"><span className="mv-sync__dot" />Outbox clear</span></p>
        </aside>
        <div className="mv-board__main">
          <p className="mv-board__hello">Evening shift · handover at 17:00</p>
          <p className="mv-board__q">What needs attention before handover?</p>
          <div className="mv-board__metrics">
            <div className="mv-metric"><span className="mv-metric__label">Blocked</span><span className="mv-metric__value mv-metric__value--fail">1</span></div>
            <div className="mv-metric"><span className="mv-metric__label">Unknown</span><span className="mv-metric__value">1</span></div>
            <div className="mv-metric"><span className="mv-metric__label">Open actions</span><span className="mv-metric__value">1</span></div>
          </div>
          <div className="mv-board__grid">
            <div className="mv-panel mv-board__conflict">
              <span className="mv-panel__label"><ConflictIcon />Conflict · Claim contradicted</span>
              <p className="mv-panel__title">The 16:12 claim is contradicted by the 16:18 inspection.</p>
              <div className="mv-panel__sources">
                <div className="mv-panel__source"><span className="mv-mono mv-panel__meta">16:12 · TECHNICIAN</span><p className="mv-panel__quote">“Zone 3 fault cleared…”</p><a>evt_claim ↗</a></div>
                <div className="mv-panel__source"><span className="mv-mono mv-panel__meta">16:18 · SUPERVISOR</span><p className="mv-panel__quote">Bypass <b style={{ color: 'var(--fail-on-panel)' }}>ON</b></p><a>evt_inspection ↗</a></div>
              </div>
            </div>
            <div className="mv-card mv-card--flush">
              {rows.map((r) => {
                const I = Icon[r.icon];
                return (
                  <div key={r.id} className="mv-board__row">
                    <span><b className="mv-board__id">{r.id}</b><br /><span className="mv-small mv-secondary">{r.name}</span></span>
                    <span className="mv-row">{r.sev ? <span className={`mv-sev mv-sev--${r.sev}`}>{r.sev}</span> : null}<span className={`mv-chip mv-chip--${r.family}`}><I />{r.chip}</span></span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}

/** The product's rules as a hairline row under the board (replaces the principles bento). */
export function BoardNotes() {
  const notes = [
    { t: 'AI never approves.', b: 'Models suggest claims. A fixed policy decides, and a named person verifies.' },
    { t: 'Observed is not recorded.', b: 'A late upload of an old photo can’t overturn a later test. Untrusted times stay unknown.' },
    { t: 'Offline first.', b: 'Notes save on the device and upload exactly once. Nothing says “recorded” before the server does.' },
    { t: 'Every decision is kept.', b: 'Who, in what role, when, on which evidence. Corrections supersede; nothing is deleted.' },
  ];
  return (
    <ul className="mv-notes">
      {notes.map((n) => <li key={n.t} className="mv-notes__item"><b>{n.t}</b> {n.b}</li>)}
    </ul>
  );
}
