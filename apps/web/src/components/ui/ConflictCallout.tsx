import Link from 'next/link';
import type { ReactNode } from 'react';
import { ConflictIcon } from './icons';

export type ConflictSource = { time: string; role: string; quote: ReactNode; eventId: string; href: string };

/**
 * ConflictCallout: the ink panel shown when records disagree. Never rendered without at least
 * two real sources. Used for CLAIM_CONTRADICTED*, CONTEMPORANEOUS_CONFLICT and
 * LATEST_EVIDENCE_VIOLATES_REQUIREMENT only.
 */
export function ConflictCallout({ kind, title, body, sources, label }: { kind: string; title: ReactNode; body?: ReactNode; sources: ConflictSource[]; label?: string }) {
  if (sources.length < 2) return null;
  return (
    <section className="mv-panel" role="region" aria-label={label ?? 'Conflict'}>
      <span className="mv-panel__label"><ConflictIcon />Conflict · {kind}</span>
      <p className="mv-panel__title">{title}</p>
      {body ? <p className="mv-panel__body">{body}</p> : null}
      <div className="mv-panel__sources">
        {sources.map((s) => (
          <div className="mv-panel__source" key={s.eventId}>
            <span className="mv-mono mv-panel__meta">{s.time} · {s.role}</span>
            <p className="mv-panel__quote">{s.quote}</p>
            <Link href={s.href}>{s.eventId} ↗</Link>
          </div>
        ))}
      </div>
    </section>
  );
}
