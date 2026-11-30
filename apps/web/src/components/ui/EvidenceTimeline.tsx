import Link from 'next/link';
import type { ReactNode } from 'react';
import { cx } from '@/lib/format';

export type TimelineNode = 'claim' | 'fail' | 'pass' | 'unknown' | 'plain';
export type TimelineSpan = { start: number; end: number };

export type TimelineItem = {
  eventId: string;
  /** "16:12" or null when the observed time is unknown. */
  observed: string | null;
  recorded: string | null;
  who: string;
  text: string;
  spans?: TimelineSpan[];
  node: TimelineNode;
  superseded?: { byEventId: string; href: string } | null;
  /** Chips, structured fields, provenance tags and links shown under the text. */
  row?: ReactNode;
  href?: string;
};

/** Highlight exact claim spans in verbatim text (never edits the text). */
function highlight(text: string, spans: TimelineSpan[] = []) {
  const ok = spans.filter((s) => s.start >= 0 && s.end <= text.length && s.end > s.start).sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let at = 0;
  ok.forEach((s, i) => {
    if (s.start < at) return;
    if (s.start > at) out.push(text.slice(at, s.start));
    out.push(<mark key={i}>{text.slice(s.start, s.end)}</mark>);
    at = s.end;
  });
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** EvidenceTimeline: the canonical ledger for one asset, ordered by observedAt. */
export function EvidenceTimeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="mv-timeline">
      {items.map((it) => (
        <li key={it.eventId} id={it.eventId} className={cx('mv-tl', it.superseded && 'mv-tl--superseded')}>
          <span className="mv-tl__time">
            {it.observed ?? <span title="Observed time unknown">??:??</span>}
            <small>rec {it.recorded ?? 'not recorded'}</small>
          </span>
          <span className="mv-tl__rail"><span className={cx('mv-tl__node', it.node !== 'claim' && it.node !== 'plain' && `mv-tl__node--${it.node}`)} /></span>
          <div className="mv-tl__body">
            <span className="mv-tl__who">{it.who}</span>
            <p className="mv-tl__text">{highlight(it.text, it.spans)}</p>
            <div className="mv-tl__row">
              {it.row}
              {it.superseded ? <Link className="mv-btn mv-btn--ghost mv-btn--sm" href={it.superseded.href}>Superseded by {it.superseded.byEventId} ↗</Link> : null}
              {it.href ? <Link className="mv-btn mv-btn--ghost mv-btn--sm mv-mono" href={it.href}>{it.eventId} ↗</Link> : null}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
