'use client';
import Link from 'next/link';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Frame } from '@/components/app/Frame';
import { CreateHandover } from '@/components/handover/CreateHandover';
import { HandoverDetail } from '@/components/handover/HandoverDetail';
import { SectionLabel, StatusChip } from '@/components/ui';
import { useAssets, useHandovers } from '@/lib/data';
import { dayTime } from '@/lib/format';
import { useSession } from '@/lib/session';

function List() {
  const { session } = useSession();
  const orgId = session?.orgId ?? null;
  const handovers = useHandovers(orgId);
  const assets = useAssets(orgId);
  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title="Handovers" as="h1" heading="Hand over the shift with the evidence." intro="A handover lists each asset’s current check and names an incoming owner for every piece of open work." />
        <div className="mv-card mv-card--flush">
          {handovers.loading ? <div className="mv-skeleton" /> : handovers.data.length === 0 ? <p className="mv-empty">No handovers yet.</p> : handovers.data.map((h) => (
            <Link key={h.handoverId} href={`/handovers/?id=${h.handoverId}`} className="mv-list-row mv-row-link">
              <span className="mv-grow"><span className="mv-mono">{h.handoverId}</span><br /><span className="mv-small mv-secondary">{h.assetIds.join(', ')} · {h.openActionCount} open action(s) · {dayTime(h.createdAt)}</span></span>
              <StatusChip value={h.status} />
            </Link>
          ))}
        </div>
      </section>
      <section className="mv-section">
        <SectionLabel index={2} title="New handover" heading="Start a handover." />
        <CreateHandover assets={assets.data} />
      </section>
    </div>
  );
}

function Handovers() {
  const id = useSearchParams().get('id');
  return id ? <HandoverDetail id={id} /> : <List />;
}

export default function HandoversPage() {
  return <Frame current="handover"><Suspense fallback={<div className="mv-page"><div className="mv-skeleton" /></div>}><Handovers /></Suspense></Frame>;
}
