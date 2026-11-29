import { CHECK_OUTCOMES } from '@morven/domain';

export default function Home() {
  return (
    <main className="mv-page">
      <span className="mv-label"><span className="mv-label__index">[01]</span>MORVEN</span>
      <h1 className="mv-heading">Scaffold ready.</h1>
      <p className="mv-muted">Outcomes: {CHECK_OUTCOMES.join(', ')}</p>
    </main>
  );
}
