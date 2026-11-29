'use client';
import { useEffect, useState } from 'react';
import { signInAnonymously } from 'firebase/auth';
import { CommandError, api } from '@/lib/api';
import { firebase } from '@/lib/firebase';

/** /dev/cors — one browser call to /api/health and one callable, to prove CORS from this origin. */
export default function DevCors() {
  const [log, setLog] = useState<string[]>([]);
  useEffect(() => {
    const add = (s: string) => setLog((l) => [...l, s]);
    (async () => {
      add(`origin ${window.location.origin}`);
      try { const h = await api.health(); add(`health ok=${h.ok} ${h.ms}ms`); } catch (e) { add(`health FAILED ${(e as Error).message}`); }
      try {
        await signInAnonymously(firebase().auth);
        const s = await api.startDemoSession({ role: 'TECHNICIAN', scenario: 'FACP02_DISCREPANCY' });
        add(`startDemoSession orgId=${s.orgId} created=${s.created}`);
      } catch (e) { add(`startDemoSession FAILED ${e instanceof CommandError ? `${e.status}/${e.code}` : ''} ${(e as Error).message}`); }
      add('done');
    })();
  }, []);
  return <main className="mv-page"><pre id="log" className="mv-mono">{log.join('\n')}</pre></main>;
}
