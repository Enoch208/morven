'use client';
import { Frame } from '@/components/app/Frame';
import { AssetRow, SectionLabel } from '@/components/ui';
import { useAssets } from '@/lib/data';
import { byAttention, openSeverity } from '@/lib/rank';
import { useSession } from '@/lib/session';

function Assets() {
  const { session } = useSession();
  const assets = useAssets(session?.orgId ?? null);
  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title="Assets" as="h1" heading="Asset register." intro="Each asset is checked against its own pinned policy version. The chip shows the current documentary state." />
        <div className="mv-card mv-card--flush">
          {assets.loading ? <div className="mv-skeleton" /> : assets.error ? <p className="mv-alert">Couldn’t read assets ({assets.error}).</p> :
            [...assets.data].sort(byAttention).map((a, i) => <AssetRow key={a.assetId} index={i + 1} meta={`${a.policyId} v${a.policyVersion} · ${a.location} · ${a.accountableTeam}`} assetId={a.assetId} name={a.name} criticality={a.criticality} currentState={a.currentState} severity={openSeverity(a)} href={`/assets/${a.assetId}/`} />)}
        </div>
      </section>
    </div>
  );
}
export default function AssetsPage() { return <Frame current="assets"><Assets /></Frame>; }
