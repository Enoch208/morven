/**
 * Hybrid AI flow (after idea-ref's connected-tool diagram): local and consented cloud inference
 * both produce candidate claims, a person confirms, the ledger records, the policy decides.
 */
export function HybridFlow() {
  const node = (x: number, y: number, w: number, title: string, sub: string, accent = false) => (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height="62" rx="10" fill="var(--paper-raised)" stroke={accent ? 'var(--cobalt-500)' : 'var(--line-strong)'} strokeWidth={accent ? 1.5 : 1} />
      <text x="14" y="26" fontSize="14" fontWeight="600" fontFamily="var(--font-sans)" fill="var(--ink)">{title}</text>
      <text x="14" y="45" fontSize="10" fontFamily="var(--font-mono)" fill={accent ? 'var(--cobalt-600)' : 'var(--ink-muted)'}>{sub}</text>
    </g>
  );
  const flows = [
    'M190 70 C 260 70, 260 150, 330 150',
    'M190 230 L 214 230',
    'M290 230 C 312 230, 308 150, 330 150',
    'M530 150 L 600 150',
    'M800 150 C 860 150, 860 70, 920 70',
    'M800 150 C 860 150, 860 230, 920 230',
  ];
  return (
    <figure className="mv-flow" aria-label="Hybrid AI flow: on-device or consented cloud inference proposes claims; a person confirms; the ledger records; the deterministic policy decides.">
      <svg viewBox="0 0 1120 300" className="mv-flow__svg" role="img" aria-hidden="true">
        {flows.map((d, i) => (
          <g key={i}>
            <path d={d} fill="none" stroke="var(--line-strong)" strokeWidth="1.5" />
            <path d={d} fill="none" stroke="var(--cobalt-500)" strokeWidth="1.5" className="mv-flow__dash" style={{ animationDelay: `${i * 0.35}s` }} />
          </g>
        ))}
        <g transform="translate(214 218)">
          <rect width="76" height="24" rx="5" fill="var(--paper)" stroke="var(--cobalt-500)" strokeWidth="1.5" />
          <rect x="10" y="10" width="9" height="7" rx="1.5" fill="none" stroke="var(--cobalt-600)" strokeWidth="1.3" />
          <path d="M12 10 v-2.2 a2.5 2.5 0 0 1 5 0 v2.2" fill="none" stroke="var(--cobalt-600)" strokeWidth="1.3" />
          <text x="47" y="16" textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fill="var(--cobalt-600)">CONSENT</text>
        </g>
        {node(10, 39, 180, 'On-device model', 'ONLY_ON_DEVICE · default', true)}
        {node(10, 199, 180, 'Cloud model', 'ONLY_IN_CLOUD')}
        {node(330, 119, 200, 'Candidate claims', 'AI INTERPRETATION')}
        {node(600, 119, 200, 'A person confirms', 'HUMAN_CONFIRMED')}
        {node(920, 39, 190, 'Evidence ledger', 'append-only · recordHash')}
        {node(920, 199, 190, 'Handover check', 'deterministic policy', true)}
      </svg>
      <figcaption className="mv-small mv-secondary">Local-only extraction never falls back to the cloud. The cloud path runs only for records you select and consent to, and its output never changes a check.</figcaption>
    </figure>
  );
}
