import type { ReactNode } from 'react';
import { StatusChip } from '@/components/ui';

/** Key terms, each paired with the exact chip the app shows. */
export function Glossary() {
  const terms: { term: string; chip?: ReactNode; def: string }[] = [
    { term: 'Claim', def: 'Someone says an asset is fixed. A claim on its own never passes a check.' },
    { term: 'Evidence', def: 'An inspection or test record with a trusted time, written by a qualified role, after the claim.' },
    { term: 'Check', def: 'The fixed rule for an asset type, run by software (not AI). Each requirement is Pass, Fail or Unknown.' },
    { term: 'Needs review', chip: <StatusChip value="NEEDS_REVIEW" />, def: 'Recorded evidence contradicts the claim. The asset can’t count as fixed.' },
    { term: 'Claimed, not verified', chip: <StatusChip value="CLAIMED_RESTORED" />, def: 'A claim exists, but the required records don’t yet.' },
    { term: 'Eligible for verification', chip: <StatusChip value="ELIGIBLE_FOR_HUMAN_VERIFICATION" />, def: 'Every required record exists. A person still has to confirm them.' },
    { term: 'Documentarily verified', chip: <StatusChip value="RECORDED_VERIFIED" />, def: 'A named shift lead confirmed the records. Paperwork, not a physical safety certificate.' },
    { term: 'Open work accepted', chip: <StatusChip value="ACKNOWLEDGED_WITH_OPEN_ACTIONS" />, def: 'The next shift took named responsibility. The equipment is still not verified.' },
  ];
  return (
    <dl className="mv-terms">
      {terms.map((t) => (
        <div key={t.term} className="mv-terms__item">
          <dt className="mv-terms__term">{t.chip ?? t.term}</dt>
          <dd className="mv-terms__def">{t.chip ? <b>{t.term}. </b> : null}{t.def}</dd>
        </div>
      ))}
    </dl>
  );
}
