import { AssetView } from '@/components/asset/AssetView';

// Static export: the three synthetic demo assets are known at build time.
export function generateStaticParams() {
  return [{ assetId: 'FACP-02' }, { assetId: 'GEN-01' }, { assetId: 'DOOR-04' }];
}

export default async function AssetPage({ params }: { params: Promise<{ assetId: string }> }) {
  const { assetId } = await params;
  return <AssetView assetId={decodeURIComponent(assetId)} />;
}
