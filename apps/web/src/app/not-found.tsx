import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mv-page">
      <span className="mv-label"><span className="mv-label__index">[01]</span>Not found</span>
      <h1 className="mv-heading mv-heading--page">This page doesn’t exist.</h1>
      <p className="mv-secondary">Records are never deleted, so a missing page is a wrong link, not lost evidence.</p>
      <p><Link className="mv-btn mv-btn--secondary" href="/overview/">Go to overview</Link></p>
    </main>
  );
}
