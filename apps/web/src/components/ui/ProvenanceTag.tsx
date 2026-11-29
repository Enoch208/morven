import type { ClaimInferenceSource } from '@morven/domain';
import { CloudIcon, HumanIcon, OnDeviceIcon } from './icons';

/**
 * ProvenanceTag: where an AI suggestion actually ran. `source` must come only from the SDK's
 * `result.response.inferenceSource` (mapped by lib/ai) or HUMAN_ENTRY for manual claims.
 * null renders "NOT RUN"; `unavailable` renders the real error.
 */
export function ProvenanceTag({ source, unavailable }: { source: ClaimInferenceSource | null; unavailable?: string | null }) {
  if (source === 'ON_DEVICE') return <span className="mv-prov"><OnDeviceIcon />ON_DEVICE</span>;
  if (source === 'IN_CLOUD') return <span className="mv-prov"><CloudIcon />IN_CLOUD</span>;
  if (source === 'HUMAN_ENTRY') return <span className="mv-prov mv-prov--human"><HumanIcon />HUMAN_ENTRY</span>;
  if (unavailable) return <span className="mv-prov mv-prov--none" title={unavailable}>UNAVAILABLE · {unavailable}</span>;
  return <span className="mv-prov mv-prov--none">NOT RUN</span>;
}
