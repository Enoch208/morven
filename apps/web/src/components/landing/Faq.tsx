const QA: { q: string; a: string }[] = [
  { q: 'Is MORVEN a safety certificate?', a: 'No. MORVEN supports documentary review: it checks that the records needed to call an asset restored exist, are timely and come from qualified roles. It does not certify physical equipment safety or replace required inspections.' },
  { q: 'What does the AI actually decide?', a: 'Nothing. On-device or consented cloud models suggest claims and summaries, labelled with where they really ran. A deterministic policy computes every check, and only a named person can record verification.' },
  { q: 'What happens when I’m offline?', a: 'Notes and photos save to this device and show “On this device only”. When you reconnect they upload once, with the same ID, and only then show “Recorded in MORVEN”.' },
  { q: 'Is any of this real data?', a: 'No. The building, assets, people and records are synthetic. Each visitor gets an isolated copy that can be reset at any time.' },
  { q: 'Why can a handover be accepted while checks still fail?', a: 'Because work continues across shifts. The incoming lead can accept named responsibility for open work, which is recorded as a transfer and never shown as verified or done.' },
];

/** FAQ (after the references): native details/summary, keyboard-accessible without script. */
export function Faq() {
  return (
    <div className="mv-faq">
      {QA.map((x) => (
        <details key={x.q} className="mv-faq__item">
          <summary className="mv-faq__q">{x.q}<span className="mv-faq__plus" aria-hidden="true">+</span></summary>
          <p className="mv-faq__a">{x.a}</p>
        </details>
      ))}
    </div>
  );
}
