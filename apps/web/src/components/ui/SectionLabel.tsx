import type { ReactNode } from 'react';
import { PixelField } from '@/components/hero/PixelField';

/**
 * SectionLabel: ▪ [NN] TITLE, optionally followed by a plain-language finding heading.
 * As a section header it lays out heading-left / intro-right on desktop (design-system README
 * "Section header"). With `as="h1"` it becomes the page header: display-size headline after the
 * hero treatment, with a compact animated pixel band unless `quiet`.
 */
export function SectionLabel({ index, title, heading, intro, as: H = 'h2', id, quiet = false }: { index: number; title: string; heading?: ReactNode; intro?: ReactNode; as?: 'h1' | 'h2' | 'h3'; id?: string; quiet?: boolean }) {
  const label = <span className="mv-label" data-pixels-avoid><span className="mv-label__index">[{String(index).padStart(2, '0')}]</span>{title}</span>;
  if (H === 'h1') {
    return (
      <header className="mv-pagehead" data-pixels-root>
        {!quiet ? <PixelField className="mv-pixels--band" count={12} /> : null}
        <div className="mv-pagehead__inner">
          {label}
          {heading ? <h1 className="mv-pagehead__title" id={id} data-pixels-avoid>{heading}</h1> : null}
          {intro ? <p className="mv-pagehead__intro" data-pixels-avoid>{intro}</p> : null}
        </div>
      </header>
    );
  }
  return (
    <header className={`mv-section-head${intro ? ' mv-section-head--split' : ''}`}>
      {label}
      {heading ? <H className="mv-heading" id={id}>{heading}</H> : null}
      {intro ? <p className="mv-section-intro">{intro}</p> : null}
    </header>
  );
}
