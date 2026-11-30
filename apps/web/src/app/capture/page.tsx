'use client';
import Link from 'next/link';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLiveQuery } from 'dexie-react-hooks';
import { LIMITS, type BypassStatus, type CandidateClaimV1, type IncomingSourceType, type TestResult } from '@morven/domain';
import { allowedStructuredKeys } from '@morven/policy';
import { Frame, useAnnounce } from '@/components/app/Frame';
import { AiPanel } from '@/components/capture/AiPanel';
import { ClaimEditor, DEFAULT_STATE, reanchor } from '@/components/capture/ClaimEditor';
import { OutboxList } from '@/components/capture/OutboxList';
import { Button, Field, ProvenanceTag, SectionLabel, Segment, SyncState } from '@/components/ui';
import { SITE_ID } from '@/lib/config';
import { useAssetEvents, useAssets, usePolicy, useUploadQuota } from '@/lib/data';
import { hhmm, SITE_TZ_LABEL } from '@/lib/format';
import { compressImage } from '@/lib/image';
import { kib, photoLimits } from '@/lib/quota';
import { addAttachment, flushOutbox, localDb, newClientEventId, queueDraft, saveDraft, type Draft } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { defaultObserved, parseLocal, toLocalInput } from '@/lib/time';

type Kind = 'NOTE' | 'CLAIM' | 'INSPECTION' | 'TEST' | 'CORRECTION';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'NOTE', label: 'Observation' },
  { value: 'CLAIM', label: 'Repair claim' },
  { value: 'INSPECTION', label: 'Inspection' },
  { value: 'TEST', label: 'Functional test' },
  { value: 'CORRECTION', label: 'Correction' },
];
const SOURCE: Record<Kind, IncomingSourceType> = { NOTE: 'HUMAN_NOTE', CLAIM: 'HUMAN_NOTE', INSPECTION: 'INSPECTION_RECORD', TEST: 'FUNCTIONAL_TEST', CORRECTION: 'CORRECTION' };
const KIND_FROM_TYPE: Record<string, Kind> = { HUMAN_NOTE: 'NOTE', INSPECTION_RECORD: 'INSPECTION', FUNCTIONAL_TEST: 'TEST', CORRECTION: 'CORRECTION', CLAIM: 'CLAIM' };

function CaptureForm() {
  const params = useSearchParams();
  const { session, role, org, online } = useSession();
  const announce = useAnnounce();
  const orgId = session?.orgId ?? null;
  const assets = useAssets(orgId);
  const quota = useUploadQuota(orgId, session?.uid ?? null);
  const limits = photoLimits(org?.demo === true);
  const uploadsLeft = Math.max(0, limits.maxFiles - (quota.data?.count ?? 0));

  const [ceId, setCeId] = useState(() => newClientEventId());
  const [assetId, setAssetId] = useState(params.get('asset') ?? '');
  const [kind, setKind] = useState<Kind>(KIND_FROM_TYPE[params.get('type') ?? ''] ?? 'NOTE');
  // The guided demo pre-fills the canonical evidence via query params (text, observed, bypass, test).
  const [observed, setObserved] = useState(params.get('observed') ?? '');
  const [observedTouched, setObservedTouched] = useState(Boolean(params.get('observed')));
  const [timeUnknown, setTimeUnknown] = useState(false);
  const [text, setText] = useState(params.get('text') ?? '');
  const [bypass, setBypass] = useState<BypassStatus | null>((['ON', 'OFF', 'UNKNOWN'] as const).find((v) => v === params.get('bypass')) ?? null);
  const [testResult, setTestResult] = useState<TestResult | null>((['PASS', 'FAIL', 'NOT_RUN'] as const).find((v) => v === params.get('test')) ?? null);
  const [procedureId, setProcedureId] = useState('');
  const [supersedes, setSupersedes] = useState('');
  const [claims, setClaims] = useState<CandidateClaimV1[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const asset = assets.data.find((a) => a.assetId === assetId) ?? null;
  const policy = usePolicy(orgId, asset?.policyId, asset?.policyVersion);
  const events = useAssetEvents(orgId, assetId || null);
  const allowed = useMemo(() => (policy.data ? allowedStructuredKeys(policy.data) : null), [policy.data]);
  const photos = useLiveQuery(() => localDb().attachments.where('clientEventId').equals(ceId).toArray(), [ceId]) ?? [];
  const current = useLiveQuery(() => localDb().drafts.get(ceId), [ceId]);

  // Default observed time: 5 min after the asset's latest observed record (demo day), editable.
  const latestObserved = events.data.filter((e) => e.observedAt).map((e) => e.observedAt!).sort().at(-1) ?? null;
  useEffect(() => { if (!observedTouched) setObserved(defaultObserved(latestObserved)); }, [latestObserved, observedTouched, assetId]);

  const inspectionKey = allowed?.INSPECTION_RECORD.has('bypassStatus') ?? false;
  const testKey = allowed?.FUNCTIONAL_TEST.has('testResult') ?? false;
  const observedIso = timeUnknown ? null : parseLocal(observed);
  const futureSkew = observedIso && new Date(observedIso).getTime() > Date.now() + LIMITS.futureSkewMinutes * 60_000;

  function structured() {
    if (kind === 'INSPECTION' && inspectionKey && bypass) return { bypassStatus: bypass, ...(procedureId ? { procedureId } : {}) };
    if (kind === 'TEST' && testKey && testResult) return { testResult, ...(procedureId ? { procedureId } : {}) };
    if ((kind === 'INSPECTION' || kind === 'TEST') && procedureId) return { procedureId };
    return null;
  }

  function validate(forSubmit: boolean) {
    const e: Record<string, string> = {};
    if (!assetId) e.asset = 'Choose the asset this record is about.';
    if (forSubmit && (kind === 'INSPECTION' || kind === 'TEST') && assetId && !policy.data) e.structured = 'Still loading this asset’s policy. Try again in a moment.';
    if (!text.trim()) e.text = 'Write what you observed before submitting.';
    if (text.length > LIMITS.originalTextMax) e.text = `Keep the note under ${LIMITS.originalTextMax} characters.`;
    if (!timeUnknown && !observedIso) e.observed = 'Use the form YYYY-MM-DD HH:MM, or tick “Time unknown”.';
    if (forSubmit && kind === 'INSPECTION' && inspectionKey && !bypass) e.structured = 'Record the bypass state you saw.';
    if (forSubmit && kind === 'TEST' && testKey && !testResult) e.structured = 'Record the test result.';
    if (forSubmit && kind === 'CORRECTION' && !supersedes) e.supersedes = 'Choose the record this corrects.';
    if (forSubmit && kind === 'CLAIM' && !claims.some((c) => c.claimType === 'RESTORATION_CLAIM' && c.humanConfirmed)) e.claims = 'Add and confirm the restoration claim, quoting your note.';
    if (claims.some((c) => reanchor(text, c) === null)) e.claims = 'A claim quote no longer matches the note.';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function persist() {
    if (!session) throw new Error('No session');
    const fixed = claims.map((c) => reanchor(text, c)!).filter(Boolean).map((c) => ({ ...c, assetId }));
    return saveDraft({
      clientEventId: ceId, uid: session.uid, orgId: session.orgId, assetId, siteId: SITE_ID,
      sourceType: SOURCE[kind], originalText: text, observedAt: observedIso, observedAtAuthority: observedIso ? 'USER_ENTERED' : 'UNKNOWN',
      structuredFields: structured(), candidateClaims: fixed, supersedesEventId: kind === 'CORRECTION' ? supersedes || null : null, attachmentIds: photos.map((p) => p.key),
    });
  }

  function load(d: Draft) {
    setCeId(d.clientEventId); setAssetId(d.assetId); setText(d.originalText);
    setKind(d.sourceType === 'HUMAN_NOTE' ? (d.candidateClaims.some((c) => c.claimType === 'RESTORATION_CLAIM') ? 'CLAIM' : 'NOTE') : KIND_FROM_TYPE[d.sourceType] ?? 'NOTE');
    setTimeUnknown(!d.observedAt); if (d.observedAt) { setObserved(toLocalInput(d.observedAt)); setObservedTouched(true); }
    setBypass(d.structuredFields?.bypassStatus ?? null); setTestResult(d.structuredFields?.testResult ?? null);
    setProcedureId(d.structuredFields?.procedureId ?? ''); setSupersedes(d.supersedesEventId ?? ''); setClaims(d.candidateClaims);
    setSubmitted(null); setMsg(`Editing ${d.clientEventId}.`); window.scrollTo({ top: 0 });
  }

  function fresh() {
    setCeId(newClientEventId()); setText(''); setClaims([]); setBypass(null); setTestResult(null); setProcedureId(''); setSupersedes('');
    setSubmitted(null); setMsg(null); setErrors({}); setObservedTouched(false); setTimeUnknown(false);
  }

  function addFromSelection() {
    const el = textRef.current;
    if (!el) return;
    const [s, e] = [el.selectionStart, el.selectionEnd];
    if (e <= s) { setErrors({ ...errors, claims: 'Select the exact words in the note first.' }); return; }
    const type = kind === 'CLAIM' ? 'RESTORATION_CLAIM' : 'OTHER';
    setClaims([...claims, { claimType: type, proposedState: DEFAULT_STATE[type], assetId, sourceSpan: { start: s, end: e, exactQuote: text.slice(s, e) }, inferenceSource: 'HUMAN_ENTRY', humanConfirmed: true }]);
  }

  const kindHelp = kind === 'INSPECTION' && asset && !inspectionKey
    ? `${asset.assetId}’s policy has no inspection field. The record is kept as evidence but can’t satisfy a check; record a functional test instead.`
    : kind === 'CORRECTION' ? 'A correction never deletes the original. It supersedes it only if you wrote the original, or a verifier confirms it.' : null;

  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title="Capture" as="h1" heading="Record what you observed." intro="Your note is kept verbatim. It is saved on this device first, then sent when you are online. Nothing is “recorded” until the server accepts it." />
        {params.get('text') ? <p className="mv-info mv-prefill" role="status">Filled in by the guided demo. Check it, then press <b>Submit evidence</b>.</p> : null}
        <div className="mv-capture">
          <form className="mv-card mv-stack mv-capture__form" noValidate onSubmit={(e) => e.preventDefault()} aria-describedby="cap-status">
            <Field label="Asset" error={errors.asset}>{(p) => (
              <select className="mv-input mv-select" value={assetId} onChange={(e) => { setAssetId(e.target.value); setClaims(claims.map((c) => ({ ...c, assetId: e.target.value }))); }} {...p}>
                <option value="">Choose an asset…</option>
                {assets.data.map((a) => <option key={a.assetId} value={a.assetId}>{a.assetId} · {a.name}</option>)}
              </select>
            )}</Field>
            <Field label="Record type" as="group" help={kindHelp}>{(p) => <Segment ariaLabel="Record type" options={KINDS} value={kind} onChange={setKind} describedBy={p['aria-describedby']} />}</Field>
            <Field label={`Observed at · ${SITE_TZ_LABEL}`} error={errors.observed}
              help={timeUnknown ? 'Unknown times never satisfy a check, and failing records with unknown times block passes.' : futureSkew ? 'This is later than now. Times more than 5 minutes in the future are not trusted.' : 'Defaulted to the demo day, after the asset’s latest record. The server adds the recorded time.'}>
              {(p) => <input className="mv-input mv-mono" value={observed} disabled={timeUnknown} onChange={(e) => { setObserved(e.target.value); setObservedTouched(true); }} placeholder="2026-11-22 16:30" {...p} />}
            </Field>
            <label className="mv-check"><input type="checkbox" checked={timeUnknown} onChange={(e) => setTimeUnknown(e.target.checked)} /> Time unknown</label>

            <Field label={`Note · ${text.length}/${LIMITS.originalTextMax}`} error={errors.text}>{(p) => (
              <textarea ref={textRef} className="mv-input" rows={5} maxLength={LIMITS.originalTextMax} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write exactly what you saw or did." {...p} />
            )}</Field>

            {kind === 'INSPECTION' && inspectionKey ? (
              <Field label="Zone bypass" as="group" error={errors.structured}>{(p) => <Segment ariaLabel="Zone bypass" value={bypass} onChange={setBypass} describedBy={p['aria-describedby']} options={[{ value: 'ON', label: 'ON' }, { value: 'OFF', label: 'OFF' }, { value: 'UNKNOWN', label: 'Unknown' }]} />}</Field>
            ) : null}
            {kind === 'TEST' && testKey ? (
              <Field label="Test result" as="group" error={errors.structured}>{(p) => <Segment ariaLabel="Test result" value={testResult} onChange={setTestResult} describedBy={p['aria-describedby']} options={[{ value: 'PASS', label: 'Pass' }, { value: 'FAIL', label: 'Fail' }, { value: 'NOT_RUN', label: 'Not run' }]} />}</Field>
            ) : null}
            {kind === 'INSPECTION' || kind === 'TEST' ? (
              <Field label="Procedure ID · optional">{(p) => <input className="mv-input mv-mono" value={procedureId} maxLength={80} onChange={(e) => setProcedureId(e.target.value)} {...p} />}</Field>
            ) : null}
            {kind === 'CORRECTION' ? (
              <Field label="Corrects record" error={errors.supersedes}>{(p) => (
                <select className="mv-input mv-select" value={supersedes} onChange={(e) => setSupersedes(e.target.value)} {...p}>
                  <option value="">Choose the record…</option>
                  {events.data.map((ev) => <option key={ev.eventId} value={ev.eventId}>{ev.eventId} · {ev.observedAt ? hhmm(ev.observedAt) : 'time unknown'} · {ev.originalText.slice(0, 60)}</option>)}
                </select>
              )}</Field>
            ) : null}

            <Field label={`Photos · ${photos.length}/${LIMITS.attachmentsMax}`} error={photoErr}
              help={`JPEG or PNG. Each is compressed on this device to ${kib(limits.maxBytes)} or less. ${uploadsLeft} of ${limits.maxFiles} photo uploads left for you here. A photo is never a test result.`}>{(p) => (
              <input className="mv-input" type="file" accept="image/jpeg,image/png" multiple disabled={uploadsLeft <= 0} onChange={async (e) => {
                setPhotoErr(null);
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                for (const f of files) {
                  if (photos.length >= LIMITS.attachmentsMax) { setPhotoErr('At most 4 photos per record.'); break; }
                  if (photos.length >= uploadsLeft) { setPhotoErr(`You have no photo uploads left (${limits.maxFiles} per person here). Submit without photos.`); break; }
                  try { const c = await compressImage(f, limits.maxBytes); await addAttachment(ceId, c.blob, c.contentType, f.name, limits.maxBytes); }
                  catch (err) { setPhotoErr((err as Error).message); }
                }
              }} {...p} />
            )}</Field>
            {photos.length ? (
              <ul className="mv-plain-list">
                {photos.map((ph) => (
                  <li key={ph.key} className="mv-spread mv-small">
                    <span className="mv-mono">{ph.fileName}</span>
                    <span>{Math.round(ph.size / 1024)} KiB · {ph.uploaded ? 'uploaded' : 'on this device'}</span>
                    {current?.state === 'LOCAL_ONLY' || !current ? <Button size="sm" variant="ghost" arrow={false} onClick={() => localDb().attachments.delete(ph.key)}>Remove</Button> : null}
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="mv-stack">
              <div className="mv-spread">
                <span className="mv-field__label">Claims</span>
                <Button size="sm" onClick={addFromSelection}>Add claim from selected text</Button>
              </div>
              <ClaimEditor text={text} claims={claims} onChange={setClaims} />
              {errors.claims ? <p className="mv-field__error" role="alert">{errors.claims}</p> : null}
            </div>

            <div className="mv-stack" id="cap-status">
              {!submitted ? (
                <div className="mv-row">
                  <Button variant="secondary" onClick={async () => {
                    if (!validate(false)) return;
                    await persist(); setMsg('Saved on this device. Not yet shared.'); announce('Draft saved on this device.');
                  }}>Save draft</Button>
                  <Button variant="primary" disabledReason={!role ? 'Waiting for your role.' : (kind === 'INSPECTION' || kind === 'TEST') && assetId && !policy.data ? 'Loading this asset’s policy…' : null} onClick={async () => {
                    if (!validate(true) || !session) return;
                    await persist();
                    await queueDraft(ceId);
                    setSubmitted(ceId);
                    setMsg(null);
                    announce(online ? 'Submitting evidence.' : 'Offline. Saved on this device.');
                    if (online) void flushOutbox(session.uid, session.orgId, org?.synthetic !== false, true, org?.demo === true);
                  }}>Submit evidence</Button>
                </div>
              ) : null}
              <div role="status" aria-live="polite" className="mv-stack">
                {current ? <SyncState state={current.state} reasonCode={current.reasonCode} /> : <span className="mv-small mv-muted">Not saved yet.</span>}
                {submitted && current?.state === 'QUEUED' && !online ? <p className="mv-small mv-secondary">You are offline. This record will upload when you reconnect; it is not shared yet.</p> : null}
                {current?.state === 'PROCESSED' && current.eventId ? <p className="mv-small">Accepted as <Link className="mv-mono" href={`/assets/${current.assetId}/#${current.eventId}`}>{current.eventId} ↗</Link>. Checks for {current.assetId} were re-evaluated by the server.</p> : null}
                {current?.state === 'REJECTED' ? <p className="mv-small mv-secondary">The server did not accept this record. See the outbox below to resubmit it as a new record.</p> : null}
                {msg ? <p className="mv-small mv-secondary">{msg}</p> : null}
              </div>
              {submitted ? <div><Button size="sm" onClick={fresh}>Capture another record</Button></div> : null}
            </div>
          </form>

          <div className="mv-stack mv-capture__side">
            <div className="mv-card mv-stack">
              <p className="mv-card__meta">Source note · kept verbatim</p>
              <p className="mv-source">{text || <span className="mv-muted">Your note will appear here exactly as written.</span>}</p>
              <div className="mv-row"><span className="mv-small mv-muted">Record ID</span><span className="mv-mono">{ceId}</span></div>
            </div>
            {session && assetId ? (
              <AiPanel uid={session.uid} text={text} assetId={assetId} observedAt={observedIso}
                beforeRun={async () => { if (validate(false)) await persist(); }}
                onAccept={(c) => setClaims([...claims, c])} />
            ) : (
              <div className="mv-card"><p className="mv-small mv-secondary">Choose an asset to use on-device AI suggestions.</p><ProvenanceTag source={null} /></div>
            )}
          </div>
        </div>
      </section>

      <section className="mv-section" id="outbox" aria-labelledby="outbox-h">
        <SectionLabel index={2} title="Outbox" id="outbox-h" heading="Records on this device." />
        <OutboxList onEdit={load} />
      </section>
    </div>
  );
}

/** Remount the form whenever the query changes, so each pre-filled guide link starts a fresh draft. */
function KeyedCaptureForm() {
  const params = useSearchParams();
  return <CaptureForm key={params.toString()} />;
}

export default function CapturePage() {
  return <Frame current="capture"><Suspense fallback={<div className="mv-page"><div className="mv-skeleton" /></div>}><KeyedCaptureForm /></Suspense></Frame>;
}
