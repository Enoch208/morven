import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@/styles/tokens.css';
import '@/styles/bundle.css';
import '@/styles/app.css';

export const metadata: Metadata = {
  title: 'MORVEN — The Operational Truth Engine',
  description: 'Evidence-backed shift handovers. Synthetic demo data. Documentary review only.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="mv-root">{children}</body>
    </html>
  );
}
