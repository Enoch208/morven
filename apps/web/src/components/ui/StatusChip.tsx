import type { ReactNode } from 'react';
import type { AssetState, CheckOutcome, HandoverStatus, Severity } from '@morven/domain';
import { FailIcon, NaIcon, PassIcon, UnknownIcon, VerifiedIcon } from './icons';

export type StatusValue = CheckOutcome | AssetState | HandoverStatus;
type Family = 'fail' | 'unknown' | 'pass' | 'verified' | 'na';

/** README "Outcome / state" table. UNKNOWN never looks like PASS; status is always icon + word. */
export const STATUS: Record<StatusValue, { family: Family; words: string }> = {
  FAIL: { family: 'fail', words: 'Fail' },
  NEEDS_REVIEW: { family: 'fail', words: 'Needs review' },
  UNKNOWN: { family: 'unknown', words: 'Unknown' },
  CLAIMED_RESTORED: { family: 'unknown', words: 'Claimed, not verified' },
  PASS: { family: 'pass', words: 'Pass' },
  ELIGIBLE_FOR_HUMAN_VERIFICATION: { family: 'pass', words: 'Eligible for verification' },
  RECORDED_VERIFIED: { family: 'verified', words: 'Documentarily verified' },
  NOT_APPLICABLE: { family: 'na', words: 'Not applicable' },
  UNVERIFIED: { family: 'na', words: 'Nothing claimed' },
  // Handover statuses (HandoverOutcome README): a transfer is never green and never "done".
  DRAFT: { family: 'na', words: 'Draft' },
  UNDER_REVIEW: { family: 'na', words: 'Under review' },
  ACKNOWLEDGED_WITH_OPEN_ACTIONS: { family: 'unknown', words: 'Open work accepted' },
  FINALIZED: { family: 'verified', words: 'Finalized · verified closure' },
};

const ICON: Record<Family, () => ReactNode> = {
  fail: () => <FailIcon />, unknown: () => <UnknownIcon />, pass: () => <PassIcon />, verified: () => <VerifiedIcon />, na: () => <NaIcon />,
};

/** StatusChip: policy results and asset/handover states only. AI output uses ProvenanceTag. */
export function StatusChip({ value, words }: { value: StatusValue; words?: string }) {
  const s = STATUS[value];
  return <span className={`mv-chip mv-chip--${s.family}`}>{ICON[s.family]()}{words ?? s.words}</span>;
}

/** Severity mark: sits next to a chip, never replaces it. */
export function SeverityMark({ severity }: { severity: Severity }) {
  const words = { INFO: 'Info', WARNING: 'Warning', BLOCKER: 'Blocker', CRITICAL: 'Critical' }[severity];
  return <span className={`mv-sev mv-sev--${severity.toLowerCase()}`}>{words}</span>;
}
