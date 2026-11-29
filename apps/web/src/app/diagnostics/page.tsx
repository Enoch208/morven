'use client';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { SDK_VERSION } from 'firebase/app';
import { Frame } from '@/components/app/Frame';
import { Button, ProvenanceTag, SectionLabel } from '@/components/ui';
import { localCapability, type CapabilityReport } from '@/lib/ai';
import { api } from '@/lib/api';
import { API_BASE, RECAPTCHA_SITE_KEY } from '@/lib/config';
import { probeAppCheck } from '@/lib/firebase';
import { dayTime } from '@/lib/format';
import { localDb } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { useOutbox } from '@/lib/useOutbox';

function browserLabel() {
  const uad = (navigator as Navigator & { userAgentData?: { brands: { brand: string; version: string }[]; platform: string; mobile: boolean } }).userAgentData;
  if (uad) return `${uad.brands.filter((b) => !/Not.?A.?Brand/i.test(b.brand)).map((b) => `${b.brand} ${b.version}`).join(', ')} · ${uad.platform}${uad.mobile ? ' · mobile' : ''}`;
  return navigator.userAgent;
}

/** /diagnostics (A-08, PRD 7.7): real capability, consent mode, actual inference source, sync state. */
function Diagnostics() {
  const { session, org, online, role } = useSession();
  const { pending, drafts } = useOutbox();
  const [cap, setCap] = useState<CapabilityReport | null>(null);
  const [browser, setBrowser] = useState('');
  const [health, setHealth] = useState<string>('Not checked');
  const [clearMsg, setClearMsg] = useState<string | null>(null);
  useEffect(() => { setBrowser(browserLabel()); void localCapability().then(setCap); }, []);
  const audits = useLiveQuery(async () => (session ? (await localDb().inference.where('uid').equals(session.uid).sortBy('startedAt')).reverse().slice(0, 10) : []), [session?.uid]) ?? [];
  const lastSync = useLiveQuery(async () => (session ? (await localDb().syncLog.where('clientEventId').anyOf(drafts.map((d) => d.clientEventId)).toArray()).filter((l) => l.to === 'PROCESSED').sort((a, b) => b.at.localeCompare(a.at))[0] ?? null : null), [session?.uid, drafts.length]);
  const consents = useLiveQuery(async () => (session ? await localDb().consentRecords.where('uid').equals(session.uid).count() : 0), [session?.uid]) ?? 0;
  const lastOk = audits.find((a) => a.status === 'SUCCEEDED');
  const [appCheck, setAppCheck] = useState(RECAPTCHA_SITE_KEY ? 'Checking…' : 'Not configured (no reCAPTCHA site key)');
  useEffect(() => { if (RECAPTCHA_SITE_KEY) void probeAppCheck().then((r) => setAppCheck(`reCAPTCHA Enterprise · ${r}`)); }, []);

  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title="Diagnostics" as="h1" heading="What actually ran, and where." intro="Inference sources come only from the SDK’s reported result. Tokens, prompts and note text are never shown here." />
        <div className="mv-panel mv-panel--diag" role="region" aria-label="Hybrid diagnostics">
          <span className="mv-panel__label" style={{ color: 'var(--cobalt-on-ink)' }}>Hybrid AI</span>
          <dl className="mv-dl">
            <dt>Browser</dt><dd>{browser || 'Detecting…'}</dd>
            <dt>On-device model</dt><dd><b>{cap?.state ?? 'Checking…'}</b>{cap ? ` · ${cap.detail}` : ''}</dd>
            <dt>Consent mode</dt><dd>Local extraction: ONLY_ON_DEVICE (never falls back to cloud). Cloud: per-action consent for selected records ({org?.cloudAiPolicy ?? 'PER_ACTION_CONSENT'}). Consent records on this device: {consents}.</dd>
            <dt>Last inference</dt><dd>{lastOk ? <>Requested: {lastOk.requestedMode === 'ONLY_ON_DEVICE' ? 'local-only' : 'cloud'} · Actual: <span style={{ color: 'var(--cobalt-on-ink)' }}>{lastOk.actualSource}</span> · {lastOk.operation} · {dayTime(lastOk.startedAt)}</> : 'Not run'}</dd>
            <dt>Model config</dt><dd className="mv-mono">{lastOk ? `${lastOk.modelConfigurationLabel} · ${lastOk.promptTemplateVersion}` : 'Not run'} · firebase@{SDK_VERSION}</dd>
          </dl>
          <span className="mv-panel__label" style={{ color: 'var(--cobalt-on-ink)' }}>Sync</span>
          <dl className="mv-dl">
            <dt>Connection</dt><dd>{online ? 'Online' : 'Offline · drafts are saved on this device'}</dd>
            <dt>Outbox</dt><dd>{pending.length === 0 ? 'Nothing waiting' : `${pending.length} record(s) not yet recorded (${pending.filter((p) => p.state === 'REJECTED').length} need attention)`}</dd>
            <dt>Last sync</dt><dd>{lastSync ? <>{dayTime(lastSync.at)} · <span className="mv-mono">{lastSync.clientEventId}</span></> : 'Not recorded on this device'}</dd>
            <dt>API</dt><dd className="mv-mono">{API_BASE} · {health}</dd>
            <dt>App Check</dt><dd>{appCheck}</dd>
            <dt>Session</dt><dd className="mv-mono">{session?.orgId ?? 'none'} · {role ?? 'no role'}</dd>
          </dl>
        </div>
        <div className="mv-row" style={{ marginTop: 'var(--space-2)' }}>
          <Button size="sm" onClick={async () => { setHealth('Checking…'); try { const h = await api.health(); setHealth(`${h.ok ? 'healthy' : 'unhealthy'} · ${h.ms} ms`); } catch (e) { setHealth(`unreachable · ${(e as Error).message}`); } }}>Check API health</Button>
          <Button size="sm" variant="ghost" arrow={false} onClick={() => void localCapability().then(setCap)}>Re-check model</Button>
        </div>
      </section>

      <section className="mv-section" aria-labelledby="audit-h">
        <SectionLabel index={2} title="Inference log" id="audit-h" heading="Every AI run on this device." intro="Kept in this browser only. Raw text is deliberately not logged." />
        <div className="mv-card mv-card--flush">
          {audits.length === 0 ? <p className="mv-empty">Not run.</p> : audits.map((a) => (
            <div key={a.inferenceId} className="mv-list-row">
              <span className="mv-grow"><b>{a.operation}</b> · requested {a.requestedMode} · {a.status}{a.errorCode ? <> · <span className="mv-mono">{a.errorCode}</span></> : null}<br />
                <span className="mv-small mv-secondary">{a.usedInputEventIds.length ? `Records sent: ${a.usedInputEventIds.join(', ')}` : 'No ledger records sent'} · {dayTime(a.startedAt)}</span></span>
              <ProvenanceTag source={a.actualSource === 'NOT_EXECUTED' ? null : a.actualSource} />
            </div>
          ))}
        </div>
      </section>

      <section className="mv-section" aria-labelledby="local-h">
        <SectionLabel index={3} title="This device" id="local-h" heading="Local data." intro="Drafts and photos are stored unencrypted in this browser. On a shared device, clear them once everything is recorded." />
        <Button variant="secondary" disabledReason={pending.length > 0 ? `${pending.length} record(s) are not recorded yet. Clearing would lose them.` : null} onClick={async () => {
          if (!session) return;
          const ids = drafts.map((d) => d.clientEventId);
          await localDb().attachments.where('clientEventId').anyOf(ids).delete();
          await localDb().drafts.bulkDelete(ids);
          await localDb().inference.where('uid').equals(session.uid).delete();
          await localDb().consentRecords.where('uid').equals(session.uid).delete();
          setClearMsg('Local drafts, photos, consent records and the inference log for this user were cleared.');
        }}>Clear local data</Button>
        {clearMsg ? <p className="mv-info" role="status">{clearMsg}</p> : null}
      </section>
    </div>
  );
}

export default function DiagnosticsPage() { return <Frame current="diagnostics"><Diagnostics /></Frame>; }
