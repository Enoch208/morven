import Link from 'next/link';
import type { AssetState, Criticality, Severity } from '@morven/domain';
import { SeverityMark, StatusChip } from './StatusChip';

export type AssetRowProps = {
  assetId: string;
  name: string;
  criticality: Criticality;
  currentState: AssetState;
  /** Severity of the latest check when it is not passing; omitted otherwise. */
  severity?: Severity | null;
  href: string;
  /** Optional list position, shown as a mono [NN] index (editorial list style). */
  index?: number;
  /** Optional mono meta line, e.g. policy and location. */
  meta?: string;
};

/** AssetRow: one asset in a list card. The chip shows currentState; the outcome lives on the asset page. */
export function AssetRow({ assetId, name, criticality, currentState, severity, href, index, meta }: AssetRowProps) {
  return (
    <Link className="mv-asset-row" href={href}>
      <span className="mv-asset-row__main">
        {index !== undefined ? <span className="mv-asset-row__index">{String(index).padStart(2, '0')}</span> : null}
        <span>
          <span className="mv-asset-row__id">{assetId}</span>
          <br />
          <span className="mv-asset-row__name">{name} · {criticality}</span>
          {meta ? <><br /><span className="mv-asset-row__meta">{meta}</span></> : null}
        </span>
      </span>
      {severity ? <SeverityMark severity={severity} /> : <span />}
      <StatusChip value={currentState} />
    </Link>
  );
}
