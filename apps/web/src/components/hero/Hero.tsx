import type { ReactNode } from 'react';
import { PixelField } from './PixelField';

/**
 * Hero (layout and type after docs/vid-ref/morven_ref; colours and type from the MORVEN design
 * system): mono status pill → oversized Funnel Display headline with one accent phrase →
 * muted subline on the left, actions on the right. Animated pixel field behind, faded under
 * the text.
 */
export function Hero({ pill, pillStrong, lead, accent, tail, sub, actions }: {
  pill: string; pillStrong?: string;
  lead: ReactNode; accent: ReactNode; tail: ReactNode;
  sub: ReactNode; actions: ReactNode;
}) {
  return (
    <section className="mv-hero" aria-labelledby="hero-h" data-pixels-root>
      <PixelField tone="ink" tight count={16} />
      <div className="mv-hero__inner">
        <p className="mv-hero__pill" data-pixels-avoid><span className="mv-hero__dot" aria-hidden="true" /><span className="mv-hero__pill-part">{pill}</span>{pillStrong ? <b className="mv-hero__pill-part">{pillStrong}</b> : null}</p>
        <h1 className="mv-hero__title" id="hero-h" data-pixels-avoid>{lead} <span className="mv-hero__accent">{accent}</span> {tail}</h1>
        <div className="mv-hero__foot">
          <p className="mv-hero__sub" data-pixels-avoid>{sub}</p>
          <div className="mv-hero__actions" data-pixels-avoid>{actions}</div>
        </div>
      </div>
    </section>
  );
}
