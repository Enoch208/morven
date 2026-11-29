'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';

/** Root: send visitors to their overview, or to /demo when there is no session yet. */
export default function Home() {
  const s = useSession();
  const router = useRouter();
  useEffect(() => { if (s.ready) router.replace(s.session ? '/overview/' : '/demo/'); }, [s.ready, s.session, router]);
  return <main className="mv-page" aria-busy="true"><p className="mv-muted">Opening MORVEN…</p></main>;
}
