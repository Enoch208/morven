'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ulid } from 'ulid';
import { Button, Field } from '@/components/ui';
import { CommandError, api } from '@/lib/api';
import { SITE_ID } from '@/lib/config';
import type { Asset } from '@/lib/data';
import { isLead, useSession } from '@/lib/session';

/** createHandover (SHIFT_LEAD, SUPERVISOR): one open action per outstanding asset. */
export function CreateHandover({ assets }: { assets: Asset[] }) {
  const { session, role, org } = useSession();
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(['FACP-02']);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const key = useRef(`ho_${ulid()}`); // one intent → one key; retries reuse it
  const shifts = org?.shifts;
  return (
    <div className="mv-card mv-stack" style={{ maxWidth: 640 }}>
      <p className="mv-card__meta">Start a handover · {shifts ? `${shifts.outgoing.label} → ${shifts.incoming.label}` : 'shifts not recorded'}</p>
      <Field label="Assets to hand over" as="group">{() => (
        <ul className="mv-plain-list">
          {assets.map((a) => (
            <li key={a.assetId}><label className="mv-check">
              <input type="checkbox" checked={picked.includes(a.assetId)} onChange={(e) => { key.current = `ho_${ulid()}`; setPicked(e.target.checked ? [...picked, a.assetId] : picked.filter((p) => p !== a.assetId)); }} />
              <span><b>{a.assetId}</b> · {a.name}</span>
            </label></li>
          ))}
        </ul>
      )}</Field>
      <div>
        <Button variant="primary" busy={busy} disabledReason={!isLead(role) ? 'A shift lead or supervisor starts a handover. Switch role from the top bar.' : picked.length === 0 ? 'Choose at least one asset.' : !shifts ? 'Shift details are missing.' : null} onClick={async () => {
          if (!session || !shifts) return;
          setBusy(true); setErr(null);
          try {
            const r = await api.createHandover({
              orgId: session.orgId, siteId: SITE_ID, assetIds: picked, outgoingShiftId: shifts.outgoing.shiftId, incomingShiftId: shifts.incoming.shiftId,
              windowStart: shifts.outgoing.start, windowEnd: shifts.incoming.start, idempotencyKey: key.current,
            });
            key.current = `ho_${ulid()}`;
            router.push(`/handovers/?id=${r.handoverId}`);
          } catch (e) { setErr(e instanceof CommandError ? `${e.code ?? e.status}: ${e.message}` : (e as Error).message); }
          finally { setBusy(false); }
        }}>Start handover</Button>
      </div>
      {err ? <p className="mv-alert" role="alert">{err}</p> : null}
    </div>
  );
}
