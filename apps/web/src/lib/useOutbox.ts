'use client';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect } from 'react';
import { flushOutbox, localDb, type Draft } from './outbox';
import { useSession } from './session';

/** Live outbox for the signed-in user + org, with automatic flush on connect and on an interval. */
export function useOutbox() {
  const { session, online, org } = useSession();
  const drafts = useLiveQuery(
    () => (session ? localDb().drafts.where('[uid+orgId]').equals([session.uid, session.orgId]).toArray() : Promise.resolve([] as Draft[])),
    [session?.uid, session?.orgId],
  ) ?? [];
  const pending = drafts.filter((d) => d.state !== 'PROCESSED' && !(d.state === 'REJECTED' && d.resubmittedAs));
  return { drafts, pending, online, org };
}

/** Mount once in the shell: retries on reconnect, on app start, and every 20 s while items wait. */
export function useOutboxFlusher() {
  const { session, online, org } = useSession();
  useEffect(() => {
    if (!session || !online || !org) return;
    const run = () => void flushOutbox(session.uid, session.orgId, org.synthetic !== false, false, org.demo === true);
    run();
    const t = setInterval(run, 20_000);
    return () => clearInterval(t);
  }, [session, online, org]);
}
