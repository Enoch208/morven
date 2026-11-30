/**
 * Measured numbers only (docs/BACKEND.md "Test report", 28 Nov 2026). Each mini graphic draws the
 * real data: one square per benchmark case, bars at the measured p50 latencies.
 */
function Squares({ total, filled, tone, ink }: { total: number; filled: number; tone: 'pass' | 'fail' | 'ink'; ink?: boolean }) {
  const cols = 25, s = 8, g = 3;
  const rows = Math.ceil(total / cols);
  // On the ink band, use the design system's on-panel status colours.
  const fill = tone === 'pass' ? (ink ? 'var(--pass-on-panel)' : 'var(--pass-solid)') : tone === 'fail' ? (ink ? 'var(--fail-on-panel)' : 'var(--fail-solid)') : (ink ? 'var(--panel-text)' : 'var(--ink)');
  return (
    <svg className="mv-proof__viz" viewBox={`0 0 ${cols * (s + g)} ${rows * (s + g)}`} preserveAspectRatio="xMinYMid meet" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <rect key={i} x={(i % cols) * (s + g)} y={Math.floor(i / cols) * (s + g)} width={s} height={s} rx={1.5}
          fill={i < filled ? fill : 'none'} stroke={i < filled ? 'none' : ink ? 'var(--panel-muted)' : 'var(--line-control)'} strokeWidth={1} />
      ))}
    </svg>
  );
}

function Bars({ items, ink }: { items: { label: string; ms: number }[]; ink?: boolean }) {
  const max = Math.max(...items.map((i) => i.ms));
  return (
    <svg className="mv-proof__viz" viewBox="0 0 160 42" preserveAspectRatio="xMinYMid meet" aria-hidden="true">
      {items.map((it, i) => (
        <g key={it.label}>
          <rect x={0} y={i * 14} width={(it.ms / max) * 70} height={9} rx={1.5} fill={i === items.length - 1 ? (ink ? 'var(--cobalt-on-ink)' : 'var(--cobalt-500)') : ink ? 'var(--panel-muted)' : 'var(--line-strong)'} />
          <text x={(it.ms / max) * 70 + 5} y={i * 14 + 8} fontSize="8.5" fontFamily="var(--font-mono)" fill={ink ? 'var(--panel-muted)' : 'var(--ink-muted)'}>{it.label} {it.ms} ms</text>
        </g>
      ))}
    </svg>
  );
}

export function Proof({ ink = false }: { ink?: boolean }) {
  const stats = [
    { value: '0', unit: 'false passes', body: 'The rule engine never marked a failing or unproven case as passing, across all 50 frozen synthetic cases.', viz: <Squares total={50} filled={50} tone="ink" ink={ink} />, cap: '50 cases · each square is one case, all evaluated correctly' },
    { value: '34/34', unit: 'blockers caught', body: 'Every case that should block a handover was blocked. 0 of 14 normal cases were flagged by mistake.', viz: <Squares total={48} filled={34} tone="fail" ink={ink} />, cap: '34 blocking (filled) · 14 normal (outline)' },
    { value: '0', unit: 'invalid citations', body: 'Every reason cites records that exist in the ledger. Nothing is explained with an invented event.', viz: <Squares total={50} filled={50} tone="pass" ink={ink} />, cap: 'Citations checked on all 50 cases' },
    { value: '1.2', unit: 's median ingest', body: 'From a record leaving the device to a re-evaluated check, measured warm against the live API.', viz: <Bars items={[{ label: 'health', ms: 314 }, { label: 'handover', ms: 548 }, { label: 'ingest', ms: 1224 }]} ink={ink} />, cap: 'p50, 20 calls each, client-side wall time' },
  ];
  return (
    <div className={`mv-proof${ink ? ' mv-proof--ink' : ''}`}>
      {stats.map((s) => (
        <div key={s.unit} className="mv-proof__item">
          {s.viz}
          <p className="mv-proof__value">{s.value}<span>{s.unit}</span></p>
          <p className="mv-proof__body">{s.body}</p>
          <p className="mv-proof__cap">{s.cap}</p>
        </div>
      ))}
    </div>
  );
}
