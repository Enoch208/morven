import type { ReactNode } from 'react';

/** SectionLabel: ▪ [NN] TITLE, optionally followed by a plain-language finding heading. */
export function SectionLabel({ index, title, heading, intro, as: H = 'h2', id }: { index: number; title: string; heading?: ReactNode; intro?: ReactNode; as?: 'h1' | 'h2' | 'h3'; id?: string }) {
  return (
    <header className="mv-section-head">
      <span className="mv-label"><span className="mv-label__index">[{String(index).padStart(2, '0')}]</span>{title}</span>
      {heading ? <H className={H === 'h1' ? 'mv-heading mv-heading--page' : 'mv-heading'} id={id}>{heading}</H> : null}
      {intro ? <p className="mv-section-intro">{intro}</p> : null}
    </header>
  );
}
