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
};

/** AssetRow: one asset in a list card. The chip shows currentState; the outcome lives on the asset page. */
export function AssetRow({ assetId, name, criticality, currentState, severity, href }: AssetRowProps) {
  return (
    <Link className="mv-asset-row" href={href}>
      <span>
        <span className="mv-asset-row__id">{assetId}</span>
        <br />
        <span className="mv-asset-row__name">{name} · {criticality}</span>
      </span>
      {severity ? <SeverityMark severity={severity} /> : <span />}
      <StatusChip value={currentState} />
    </Link>
  );
}
