'use client';
import { CLAIM_TYPES, PROPOSED_STATES, type CandidateClaimV1, type ClaimType, type ProposedState } from '@morven/domain';
import { Button, ProvenanceTag } from '@/components/ui';
import { placeQuote } from '@/lib/ai';

export const DEFAULT_STATE: Record<ClaimType, ProposedState> = {
  RESTORATION_CLAIM: 'CLAIMED_RESTORED', FAULT_REPORTED: 'FAULT_PRESENT', BYPASS_STATUS: 'UNKNOWN', TEST_RESULT: 'TEST_PASSED', OTHER: 'UNKNOWN',
};
const TYPE_WORDS: Record<ClaimType, string> = { RESTORATION_CLAIM: 'Restoration claim', FAULT_REPORTED: 'Fault reported', BYPASS_STATUS: 'Bypass status', TEST_RESULT: 'Test result', OTHER: 'Other' };

/** Re-anchor a claim after the note changed. Returns null if the quote is gone or ambiguous. */
export function reanchor(text: string, c: CandidateClaimV1): CandidateClaimV1 | null {
  const { start, end, exactQuote } = c.sourceSpan;
  if (text.slice(start, end) === exactQuote) return c;
  const occ = placeQuote(text, exactQuote);
  return occ.length === 1 ? { ...c, sourceSpan: { start: occ[0]!, end: occ[0]! + exactQuote.length, exactQuote } } : null;
}

/** Candidate claims: provenance tag per claim (AI interpretation), human confirmation required. */
export function ClaimEditor({ text, claims, onChange }: { text: string; claims: CandidateClaimV1[]; onChange: (c: CandidateClaimV1[]) => void }) {
  if (claims.length === 0) return <p className="mv-small mv-secondary">No claims. A plain observation needs none; a repair claim needs one quoting the note.</p>;
  return (
    <ul className="mv-plain-list" aria-label="Candidate claims">
      {claims.map((c, i) => {
        const ok = reanchor(text, c) !== null;
        const set = (patch: Partial<CandidateClaimV1>) => onChange(claims.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        return (
          <li key={i} className="mv-claim">
            <div className="mv-spread">
              <span className="mv-row"><span className="mv-small mv-muted">AI interpretation</span><ProvenanceTag source={c.inferenceSource} /></span>
              <Button variant="ghost" size="sm" arrow={false} onClick={() => onChange(claims.filter((_, j) => j !== i))} aria-label={`Remove claim ${i + 1}`}>Remove</Button>
            </div>
            <p className="mv-claim__quote">“{c.sourceSpan.exactQuote}”</p>
            {!ok ? <p className="mv-field__error">This quote no longer appears exactly once in the note. Remove it or restore the wording.</p> : null}
            <div className="mv-row">
              <label className="mv-small">Type{' '}
                <select className="mv-input mv-input--inline" value={c.claimType} onChange={(e) => { const t = e.target.value as ClaimType; set({ claimType: t, proposedState: DEFAULT_STATE[t] }); }}>
                  {CLAIM_TYPES.map((t) => <option key={t} value={t}>{TYPE_WORDS[t]}</option>)}
                </select>
              </label>
              <label className="mv-small">Proposed state{' '}
                <select className="mv-input mv-input--inline" value={c.proposedState} onChange={(e) => set({ proposedState: e.target.value as ProposedState })}>
                  {PROPOSED_STATES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="mv-check">
                <input type="checkbox" checked={c.humanConfirmed} onChange={(e) => set({ humanConfirmed: e.target.checked })} />
                I confirm the note says this
              </label>
            </div>
            {!c.humanConfirmed ? <p className="mv-small mv-secondary">Unconfirmed claims are stored but ignored by Handover Checks.</p> : null}
          </li>
        );
      })}
    </ul>
  );
}
