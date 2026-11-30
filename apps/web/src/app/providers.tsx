'use client';
import { useEffect, type ReactNode } from 'react';
import { SessionProvider } from '@/lib/session';

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    // App shell for already-visited routes (TRD §12.1). Not in dev, to avoid stale bundles.
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);
  return <SessionProvider>{children}</SessionProvider>;
}
