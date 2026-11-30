'use client';
import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ClaimInferenceSource } from '@morven/domain';
import { AppShell, Button, NAV, ProvenanceTag, STATUS, SyncState, type NavKey } from '@/components/ui';
import { GuideDock } from './GuideDock';
import { SessionGate } from './SessionGate';
import { CommandError, type DemoRole } from '@/lib/api';
import { useAssets } from '@/lib/data';
import { roleWords } from '@/lib/format';
import { localDb } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { useOutbox, useOutboxFlusher } from '@/lib/useOutbox';

const Announce = createContext<(msg: string) => void>(() => {});
/** Announce a status change in the shell's polite live region. */
export const useAnnounce = () => useContext(Announce);

const ROLES: DemoRole[] = ['TECHNICIAN', 'SHIFT_LEAD', 'SUPERVISOR'];

function RoleMenu() {
  const { role, switchRole } = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const announce = useAnnounce();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onClick = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [open]);
  return (
    <div className="mv-menu" ref={ref}>
      <button className="mv-btn mv-btn--secondary mv-btn--sm" type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {busy ? 'Switching…' : roleWords(role)} ▾
      </button>
      {open ? (
        <div className="mv-menu__panel" role="menu" aria-label="Demo role">
          <p className="mv-menu__label">Act as (demo role)</p>
          {ROLES.map((r) => (
            <button key={r} type="button" role="menuitemradio" aria-checked={role === r} className="mv-menu__item" onClick={async () => {
              setBusy(true); setErr(null);
              try { await switchRole(r); announce(`You are now acting as ${roleWords(r)}.`); setOpen(false); }
              catch (e) { setErr(e instanceof CommandError ? `${e.code ?? e.status}: ${e.message}` : (e as Error).message); }
              finally { setBusy(false); }
            }}>{roleWords(r)}{role === r ? ' ✓' : ''}</button>
          ))}
          <hr className="mv-menu__sep" />
          <Link className="mv-menu__item" role="menuitem" href="/diagnostics/">Diagnostics</Link>
          <Link className="mv-menu__item" role="menuitem" href="/demo/">Demo guide &amp; reset</Link>
          {err ? <p className="mv-field__error" role="alert">{err}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function LastProvenance() {
  const { session } = useSession();
  const last = useLiveQuery(async () => {
    if (!session) return null;
    const rows = await localDb().inference.where('uid').equals(session.uid).sortBy('startedAt');
    return rows.filter((r) => r.status === 'SUCCEEDED').at(-1) ?? null;
  }, [session?.uid]);
  const src: ClaimInferenceSource | null = last && last.actualSource !== 'NOT_EXECUTED' ? last.actualSource : null;
  return <Link href="/diagnostics/" className="mv-plain-link"><span className="sr-only">Last AI inference: </span><ProvenanceTag source={src} /><span className="sr-only"> (open diagnostics)</span></Link>;
}

/** Watches asset states and announces changes ("FACP-02 now Eligible for verification"). */
function StateAnnouncer() {
  const { session } = useSession();
  const { data } = useAssets(session?.orgId ?? null);
  const prev = useRef<Record<string, string>>({});
  const announce = useAnnounce();
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const a of data) {
      next[a.assetId] = a.currentState;
      const was = prev.current[a.assetId];
      if (was && was !== a.currentState) announce(`${a.assetId} now ${STATUS[a.currentState].words}.`);
    }
    prev.current = next;
  }, [data, announce]);
  return null;
}

/**
 * Frame: AppShell + session gate. Every product screen renders inside it. Visitors without a
 * demo session are sent to /demo.
 */
export function Frame({ current, children }: { current: NavKey | null; children: ReactNode }) {
  const s = useSession();
  const [msg, setMsg] = useState('');
  const announce = useCallback((m: string) => { setMsg(''); setTimeout(() => setMsg(m), 50); }, []);
  const { pending } = useOutbox();
  useOutboxFlusher();


  const rejected = pending.filter((d) => d.state === 'REJECTED').length;
  const waiting = pending.length - rejected;
  const badge = rejected > 0
    ? <Link href="/capture/#outbox" className="mv-plain-link"><SyncState state="REJECTED" words={`${rejected} need${rejected === 1 ? 's' : ''} attention`} /></Link>
    : waiting > 0
      ? <Link href="/capture/#outbox" className="mv-plain-link"><SyncState state="QUEUED" words={`${waiting} not yet recorded`} /></Link>
      : <SyncState state="PROCESSED" words="Outbox clear" />;

  let body: ReactNode = children;
  if (!s.ready) {
    body = <div className="mv-page" aria-busy="true"><div className="mv-skeleton" /><p className="mv-muted">Loading your demo session…</p></div>;
  } else if (!s.session) {
    body = <SessionGate screen={NAV.find((n) => n.key === current)?.label ?? 'MORVEN'} />;
  } else if (s.error === 'permission-denied' || (s.ready && s.session && !s.member)) {
    body = (
      <div className="mv-page">
        <div className="mv-note" role="alert">
          This browser can&apos;t read the demo organisation ({s.error ?? 'no membership'}). It may have been reset elsewhere or this
          session expired. Your local drafts are safe on this device.
        </div>
        <p><Button variant="primary" href="/demo/">Open the demo page</Button></p>
      </div>
    );
  }

  return (
    <Announce.Provider value={announce}>
      <AppShell
        variant="app"
        current={current}
        synthetic={s.org?.synthetic !== false}
        offline={!s.online}
        end={<>{badge}<LastProvenance /><RoleMenu /></>}
      >
        {s.session ? <StateAnnouncer /> : null}
        {body}
        {s.ready && s.session && s.member ? <GuideDock /> : null}
      </AppShell>
      <div className="sr-only" role="status" aria-live="polite">{msg}</div>
    </Announce.Provider>
  );
}
