import { ProvenanceTag, StatusChip, SyncState } from '@/components/ui';

/** Bento of product rules, each with a small pane drawn from real UI (after idea-ref "features"). */
export function Principles() {
  return (
    <div className="mv-bento">
      <article className="mv-bento__card mv-bento__card--wide">
        <div className="mv-bento__pane">
          <div className="mv-bento__split">
            <div><p className="mv-card__meta">AI interpretation</p><div className="mv-row"><ProvenanceTag source="ON_DEVICE" /><ProvenanceTag source="IN_CLOUD" /></div><p className="mv-small mv-secondary">“Zone 3 fault cleared” → restoration claim</p></div>
            <span className="mv-bento__neq" aria-hidden="true">≠</span>
            <div><p className="mv-card__meta">Policy result</p><StatusChip value="FAIL" /><p className="mv-small mv-secondary">Only recorded evidence can change this.</p></div>
          </div>
        </div>
        <h3 className="mv-bento__title">AI never approves anything.</h3>
        <p className="mv-bento__body">Models suggest claims and summaries. A deterministic policy decides, and a named person verifies.</p>
      </article>

      <article className="mv-bento__card">
        <div className="mv-bento__pane">
          <svg viewBox="0 0 280 104" className="mv-bento__svg" aria-hidden="true">
            <line x1="10" y1="46" x2="270" y2="46" stroke="var(--line-strong)" />
            <rect x="34" y="40" width="12" height="12" rx="2" fill="none" stroke="var(--unknown-solid)" strokeDasharray="2 2" />
            <text x="40" y="28" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="var(--ink)">14:00?</text>
            <text x="40" y="72" textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fill="var(--ink-muted)">photo taken</text>
            <circle cx="160" cy="46" r="6" fill="var(--pass-solid)" />
            <text x="160" y="28" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="var(--ink)">16:35</text>
            <text x="160" y="72" textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fill="var(--ink-muted)">test PASS</text>
            <path d="M40 78 C 80 104, 220 104, 240 78" fill="none" stroke="var(--line-control)" strokeDasharray="3 3" />
            <rect x="234" y="40" width="12" height="12" rx="2" fill="var(--paper-sunken)" stroke="var(--line-control)" />
            <text x="240" y="28" textAnchor="middle" fontSize="10" fontFamily="var(--font-mono)" fill="var(--ink)">18:00</text>
            <text x="240" y="72" textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fill="var(--ink-muted)">uploaded</text>
          </svg>
        </div>
        <h3 className="mv-bento__title">Observed is not recorded.</h3>
        <p className="mv-bento__body">A late upload of an old photo can’t overturn a later test. Untrusted times stay unknown.</p>
      </article>

      <article className="mv-bento__card">
        <div className="mv-bento__pane mv-bento__stack">
          <SyncState state="LOCAL_ONLY" />
          <SyncState state="QUEUED" />
          <SyncState state="UPLOADING" />
          <SyncState state="STORED" />
          <SyncState state="PROCESSED" />
        </div>
        <h3 className="mv-bento__title">Offline first, honest sync.</h3>
        <p className="mv-bento__body">Notes save on the device. Nothing says “recorded” until the server accepts it, exactly once.</p>
      </article>

      <article className="mv-bento__card">
        <div className="mv-bento__pane">
          <pre className="mv-bento__code">{`FIRE_PANEL_RESTORE v1
├ BYPASS_OFF_CONFIRMATION
│   INSPECTION_RECORD · bypass = OFF
├ POST_REPAIR_FUNCTIONAL_TEST
│   FUNCTIONAL_TEST · result = PASS
└ NO_UNRESOLVED_FAULT_REPORT
  after the claim · within 24 h`}</pre>
        </div>
        <h3 className="mv-bento__title">Policy is data, versioned.</h3>
        <p className="mv-bento__body">Requirements are pinned per asset. Versions are immutable; changes ship as a new version.</p>
      </article>

      <article className="mv-bento__card">
        <div className="mv-bento__pane">
          <ol className="mv-bento__log">
            <li><span className="mv-mono">rev 1</span> handover created · Shift lead</li>
            <li><span className="mv-mono">rev 2</span> action assigned · Shift lead</li>
            <li><span className="mv-mono">rev 3</span> open action accepted · Shift lead</li>
            <li><span className="mv-mono">rev 4</span> transferred, not verified · Supervisor</li>
          </ol>
        </div>
        <h3 className="mv-bento__title">Every decision is kept.</h3>
        <p className="mv-bento__body">Who, in what role, when, and on which evidence. Corrections supersede; nothing is deleted.</p>
      </article>

      <article className="mv-bento__card">
        <div className="mv-bento__pane mv-bento__roles">
          <div className="mv-bento__role"><b>Technician</b><span className="mv-small mv-secondary">records notes, inspections, tests</span></div>
          <div className="mv-bento__role"><b>Shift lead</b><span className="mv-small mv-secondary">assigns, acknowledges, verifies</span></div>
          <div className="mv-bento__role"><b>Supervisor</b><span className="mv-small mv-secondary">finalizes the handover</span></div>
        </div>
        <h3 className="mv-bento__title">Roles come from the server.</h3>
        <p className="mv-bento__body">A request can’t claim a role. Every command checks membership, and the interface explains why a button is blocked.</p>
      </article>

      <article className="mv-bento__card mv-bento__card--wide">
        <div className="mv-bento__pane">
          <svg viewBox="0 0 280 92" className="mv-bento__svg" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <g key={i} transform={`translate(${12 + i * 92} 14)`}>
                <rect width="78" height="64" rx="8" fill="var(--paper-raised)" stroke={i === 0 ? 'var(--cobalt-500)' : 'var(--line-strong)'} strokeWidth={i === 0 ? 1.5 : 1} />
                <text x="39" y="24" textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fill={i === 0 ? 'var(--cobalt-600)' : 'var(--ink-muted)'}>{i === 0 ? 'YOUR DEMO' : 'OTHER ORG'}</text>
                {[0, 1, 2].map((r) => <rect key={r} x="14" y={32 + r * 9} width={50 - r * 10} height="4" rx="2" fill={i === 0 ? 'var(--cobalt-200)' : 'var(--line)'} />)}
                {i > 0 ? <path d="M33 -2 h12 v-3 a6 6 0 0 0 -12 0 z" fill="none" stroke="var(--ink-muted)" /> : null}
              </g>
            ))}
          </svg>
        </div>
        <h3 className="mv-bento__title">Your demo is yours alone.</h3>
        <p className="mv-bento__body">Each visitor gets an isolated synthetic organisation. Rules deny every cross-tenant read and write.</p>
      </article>
    </div>
  );
}
