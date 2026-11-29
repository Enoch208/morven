'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { IconArrowsExchange, IconBox, IconCamera, IconHome, IconListCheck } from '@tabler/icons-react';
import { OfflineIcon } from './icons';

export type NavKey = 'overview' | 'handover' | 'assets' | 'capture' | 'review' | 'diagnostics';
export const NAV: { key: NavKey; label: string; href: string }[] = [
  { key: 'overview', label: 'Overview', href: '/overview/' },
  { key: 'handover', label: 'Handover', href: '/handovers/' },
  { key: 'assets', label: 'Assets', href: '/assets/' },
  { key: 'capture', label: 'Capture', href: '/capture/' },
  { key: 'review', label: 'Review', href: '/review/' },
  { key: 'diagnostics', label: 'Diagnostics', href: '/diagnostics/' },
];
const TAB_ICON: Partial<Record<NavKey, ReactNode>> = {
  overview: <IconHome className="mv-icon" stroke={1.5} aria-hidden="true" />,
  handover: <IconArrowsExchange className="mv-icon" stroke={1.5} aria-hidden="true" />,
  capture: <IconCamera className="mv-icon" stroke={1.5} aria-hidden="true" />,
  review: <IconListCheck className="mv-icon" stroke={1.5} aria-hidden="true" />,
  assets: <IconBox className="mv-icon" stroke={1.5} aria-hidden="true" />,
};
const TABS: NavKey[] = ['overview', 'handover', 'capture', 'review', 'assets'];

/**
 * AppShell (A-01): ink synthetic-data strip → paper nav → page. Below 768px the links move
 * to a bottom tab bar and Diagnostics lives in the role menu (passed in `end`).
 */
export function AppShell({ current, synthetic = true, offline = false, end, children }: { current: NavKey | null; synthetic?: boolean; offline?: boolean; end?: ReactNode; children: ReactNode }) {
  return (
    <div className="mv-shell">
      <a className="mv-skip" href="#main">Skip to content</a>
      {synthetic ? (
        <div className="mv-strip" role="note">
          <span className="mv-strip__live">Synthetic demo data</span>
          {offline ? (
            <span className="mv-strip__offline"><OfflineIcon />Offline · drafts saved on this device</span>
          ) : (
            <span className="mv-strip__boundary">Documentary review only · not a safety certification</span>
          )}
        </div>
      ) : null}
      <nav className="mv-nav" aria-label="Primary">
        <Link className="mv-nav__brand" href="/overview/"><span className="mv-nav__mark" aria-hidden="true" />MORVEN</Link>
        <div className="mv-nav__links">
          {NAV.map((n) => (
            <Link key={n.key} className="mv-nav__link" href={n.href} aria-current={current === n.key ? 'page' : undefined}>{n.label}</Link>
          ))}
        </div>
        <div className="mv-nav__end">{end}</div>
      </nav>
      <main id="main" tabIndex={-1} className="mv-main">{children}</main>
      <nav className="mv-tabs" aria-label="Primary mobile">
        {TABS.map((k) => {
          const n = NAV.find((x) => x.key === k)!;
          return <Link key={k} href={n.href} aria-current={current === k ? 'page' : undefined}>{TAB_ICON[k]}{n.label}</Link>;
        })}
      </nav>
    </div>
  );
}
