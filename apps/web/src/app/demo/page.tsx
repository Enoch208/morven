'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Guide } from '@/components/app/Guide';
import { AppShell, Button, Field, SectionLabel, Segment } from '@/components/ui';
import { CommandError, type DemoRole, type Scenario } from '@/lib/api';
import { roleWords } from '@/lib/format';
import { useSession } from '@/lib/session';

const ROLE_OPTIONS: { value: DemoRole; label: string }[] = [
  { value: 'TECHNICIAN', label: 'Technician' },
  { value: 'SHIFT_LEAD', label: 'Shift lead' },
  { value: 'SUPERVISOR', label: 'Supervisor' },
];
const SCENARIOS: { value: Scenario; label: string }[] = [
  { value: 'FACP02_DISCREPANCY', label: 'FACP-02 discrepancy' },
  { value: 'BASELINE', label: 'Baseline (no FACP-02 records)' },
];

const describe = (e: unknown) => e instanceof CommandError
  ? e.code === 'RATE_LIMITED' ? 'The demo has reached today’s limit for this action. Please try again tomorrow.' : `${e.code ?? e.status}: ${e.message}`
  : (e as Error).message;

/** /demo (A-02): sign in anonymously, pick a role, start or reset your own synthetic org. */
export default function DemoPage() {
  const s = useSession();
  const router = useRouter();
  const [role, setRole] = useState<DemoRole>('TECHNICIAN');
  const [scenario, setScenario] = useState<Scenario>('FACP02_DISCREPANCY');
  const [busy, setBusy] = useState<'start' | 'reset' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const hasSession = Boolean(s.session);

  return (
    <AppShell current={null} offline={!s.online}>
      <div className="mv-page">
        <section className="mv-section">
          <SectionLabel index={1} title="Demo" as="h1" heading={<>Check the handover<br />before you trust it.</>}
            intro="MORVEN keeps every shift record as a source-linked entry and blocks an asset until qualifying evidence exists and a named person verifies it. Everything here is synthetic, in your own isolated demo organisation." />
          <p className="mv-info">MORVEN supports documentary review. It does not certify physical equipment safety or replace required human inspections.</p>
        </section>

        <section className="mv-section" aria-labelledby="start-h">
          <SectionLabel index={2} title={hasSession ? 'Your session' : 'Start'} id="start-h" heading={hasSession ? `You are signed in as ${roleWords(s.role)}.` : 'Start your demo session.'} />
          <div className="mv-card mv-stack" style={{ maxWidth: 640 }}>
            {!hasSession ? (
              <>
                <Field label="Start as" as="group" help="You can switch role at any time from the menu in the top bar.">{() => <Segment ariaLabel="Demo role" options={ROLE_OPTIONS} value={role} onChange={setRole} />}</Field>
                <Field label="Scenario" as="group">{() => <Segment ariaLabel="Scenario" options={SCENARIOS} value={scenario} onChange={setScenario} />}</Field>
                <div>
                  <Button variant="primary" busy={busy === 'start'} onClick={async () => {
                    setBusy('start'); setErr(null);
                    try { await s.start(role, scenario); router.push('/overview/'); }
                    catch (e) { setErr(describe(e)); }
                    finally { setBusy(null); }
                  }}>{busy === 'start' ? 'Preparing your demo…' : 'Start demo'}</Button>
                </div>
              </>
            ) : (
              <>
                <dl className="mv-dl">
                  <dt>Organisation</dt><dd className="mv-mono">{s.session!.orgId}</dd>
                  <dt>Scenario</dt><dd>{s.org?.scenario ?? 'Not recorded'}</dd>
                  <dt>Role</dt><dd>{roleWords(s.role)}</dd>
                </dl>
                <div className="mv-row">
                  <Button variant="primary" href="/overview/">Go to overview</Button>
                </div>
                <hr className="mv-menu__sep" />
                <Field label="Reset to" as="group" help="Deletes and reseeds only your own demo organisation. Up to 20 resets a day.">{() => <Segment ariaLabel="Reset scenario" options={SCENARIOS} value={scenario} onChange={setScenario} />}</Field>
                <div>
                  <Button variant="secondary" busy={busy === 'reset'} onClick={async () => {
                    setBusy('reset'); setErr(null); setDone(null);
                    try { await s.reset(scenario); setDone(`Reset to ${scenario}. Local drafts on this device were kept.`); }
                    catch (e) { setErr(describe(e)); }
                    finally { setBusy(null); }
                  }}>{busy === 'reset' ? 'Resetting…' : 'Reset demo'}</Button>
                </div>
              </>
            )}
            {err ? <p className="mv-alert" role="alert">{err}</p> : null}
            {done ? <p className="mv-info" role="status">{done}</p> : null}
          </div>
        </section>

        <section className="mv-section">
          <SectionLabel index={3} title="Guided scenario" heading="Walk the FACP-02 case, D-01 to D-11." intro="Each step names the role to act as. Times are on the synthetic demo day, 22 Nov 2026 (WAT, +01:00)." />
          <Guide />
        </section>
      </div>
    </AppShell>
  );
}
