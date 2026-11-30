'use client';
import { useState } from 'react';
import { Button, Field, SectionLabel, Segment } from '@/components/ui';
import { CommandError, type DemoRole } from '@/lib/api';
import { useSession } from '@/lib/session';

const ROLES: { value: DemoRole; label: string }[] = [
  { value: 'TECHNICIAN', label: 'Technician' },
  { value: 'SHIFT_LEAD', label: 'Shift lead' },
  { value: 'SUPERVISOR', label: 'Supervisor' },
];

/**
 * Shown in place of an app screen when this browser has no demo session yet. Starting here keeps
 * the visitor on the page they asked for (no redirect), so every nav link works from a cold start.
 */
export function SessionGate({ screen }: { screen: string }) {
  const { start } = useSession();
  const [role, setRole] = useState<DemoRole>('TECHNICIAN');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="mv-page">
      <SectionLabel index={1} title={screen} as="h1" heading={`Open ${screen} in your own demo.`}
        intro="Each visitor gets an isolated, synthetic copy of North Quay Commercial Building. Nothing you do here touches anyone else’s data." />
      <div className="mv-card mv-stack" style={{ maxWidth: 640 }}>
        <Field label="Start as" as="group" help="You can switch role at any time from the top bar.">{() => <Segment ariaLabel="Demo role" options={ROLES} value={role} onChange={setRole} />}</Field>
        <div>
          <Button variant="primary" busy={busy} onClick={async () => {
            setBusy(true); setErr(null);
            try { await start(role, 'FACP02_DISCREPANCY'); }
            catch (e) { setErr(e instanceof CommandError ? (e.code === 'RATE_LIMITED' ? 'The demo has reached today’s limit. Please try again tomorrow.' : `${e.code ?? e.status}: ${e.message}`) : (e as Error).message); setBusy(false); }
          }}>{busy ? 'Preparing your demo…' : 'Start the demo'}</Button>
        </div>
        {err ? <p className="mv-alert" role="alert">{err}</p> : null}
      </div>
    </div>
  );
}
