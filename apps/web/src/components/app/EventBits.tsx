'use client';
import { useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import type { EvidenceEvent } from '@morven/domain';
import { Button, ProvenanceTag } from '@/components/ui';
import { firebase } from '@/lib/firebase';

/** Structured fields in mono, with the value coloured by its meaning (word always present). */
export function Fields({ e }: { e: EvidenceEvent }) {
  const f = e.structuredFields;
  if (!f) return null;
  const tone = (v: string) => (v === 'ON' || v === 'FAIL' ? 'var(--fail-solid)' : v === 'OFF' || v === 'PASS' ? 'var(--pass-solid)' : 'var(--unknown-solid)');
  return (
    <>
      {f.bypassStatus ? <span className="mv-mono">bypassStatus: <b style={{ color: tone(f.bypassStatus) }}>{f.bypassStatus}</b></span> : null}
      {f.testResult ? <span className="mv-mono">testResult: <b style={{ color: tone(f.testResult) }}>{f.testResult}</b></span> : null}
      {f.procedureId ? <span className="mv-mono mv-muted">procedure: {f.procedureId}</span> : null}
    </>
  );
}

/** Claim provenance, labelled as AI interpretation and kept out of policy rows. */
export function ClaimTags({ e }: { e: EvidenceEvent }) {
  if (!e.parsedClaims.length) return null;
  return (
    <>
      {e.parsedClaims.map((c) => (
        <span key={c.claimId} className="mv-row" title={`${c.claimType} → ${c.proposedState}${c.humanConfirmed ? ', confirmed by author' : ', not confirmed (ignored by checks)'}`}>
          <span className="mv-small mv-muted">{c.inferenceSource === 'HUMAN_ENTRY' ? 'Claim' : 'AI interpretation'} · {c.claimType.toLowerCase().replace(/_/g, ' ')}{c.humanConfirmed ? '' : ' · unconfirmed'}</span>
          <ProvenanceTag source={c.inferenceSource} />
        </span>
      ))}
    </>
  );
}

/** Evidence photos load on demand (they are Firestore documents on Spark). */
export function Photos({ orgId, e }: { orgId: string; e: EvidenceEvent }) {
  const [urls, setUrls] = useState<{ path: string; url: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!e.attachments.length) return null;
  if (!urls) {
    return (
      <Button size="sm" variant="ghost" arrow={false} onClick={async () => {
        try {
          const out = [];
          for (const a of e.attachments) {
            const file = a.path.split('/').pop()!;
            const snap = await getDoc(doc(firebase().db, `orgs/${orgId}/evidence/${e.clientEventId}/files/${file}`));
            const data = snap.get('data') as { toUint8Array: () => Uint8Array } | undefined;
            if (data) out.push({ path: a.path, url: URL.createObjectURL(new Blob([data.toUint8Array() as BlobPart], { type: a.contentType })) });
          }
          setUrls(out);
        } catch (x) { setErr((x as { code?: string }).code ?? 'error'); }
      }}>{err ? `Photo unavailable (${err})` : `Show ${e.attachments.length} photo${e.attachments.length === 1 ? '' : 's'}`}</Button>
    );
  }
  return (
    <div className="mv-row">
      {urls.map((u) => <img key={u.path} className="mv-photo" style={{ maxWidth: 240 }} src={u.url} alt={`Evidence photo for ${e.eventId}`} />)}
    </div>
  );
}
