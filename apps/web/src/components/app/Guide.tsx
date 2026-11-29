import Link from 'next/link';
import { roleWords } from '@/lib/format';
import { GUIDE_STEPS } from '@/lib/guide';

/** Homepage list of the guided demo: the same seven steps the in-app guide walks through. */
export function Guide() {
  return (
    <ol className="mv-card mv-card--flush mv-guide">
      {GUIDE_STEPS.map((s) => (
        <li key={s.id} className="mv-list-row">
          <span className="mv-guide__step"><span className="mv-mono mv-guide__id">Step {s.id}</span><span className="mv-guide__role">{roleWords(s.role)}</span></span>
          <span className="mv-guide__text"><b>{s.title}.</b> {s.why}</span>
          <Link className="mv-btn mv-btn--ghost mv-btn--sm" href={s.href}>{s.cta} ↗</Link>
        </li>
      ))}
    </ol>
  );
}
