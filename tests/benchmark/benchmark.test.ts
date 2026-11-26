import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildCorpus, fromJsonl, runRulesBenchmark, toJsonl } from '@morven/eval';

const frozen = readFileSync(new URL('./cases.jsonl', import.meta.url), 'utf8');

describe('synthetic-50-v1 benchmark (TRD §17.5)', () => {
  it('frozen cases.jsonl matches the reviewed corpus source', () => {
    expect(frozen).toBe(toJsonl(buildCorpus()));
  });

  it('has exactly 50 synthetic cases in the required category split', () => {
    const cases = fromJsonl(frozen);
    expect(cases).toHaveLength(50);
    expect(new Set(cases.map((c) => c.caseId)).size).toBe(50);
    const count = (cat: string) => cases.filter((c) => c.category === cat).length;
    expect([count('CONTRADICTORY'), count('MISSING_VERIFICATION'), count('STALE_OUT_OF_ORDER'), count('CONSISTENT'), count('AMBIGUOUS')]).toEqual([12, 10, 10, 10, 8]);
    expect(cases.every((c) => c.synthetic && c.events.every((e) => e.synthetic))).toBe(true);
    expect(cases.every((c) => c.expectedSourceIds.every((id) => c.events.some((e) => e.eventId === id)))).toBe(true);
  });

  it('rule engine: zero false passes and zero invalid citations', () => {
    const report = runRulesBenchmark(fromJsonl(frozen), { runId: 'test', measuredAt: 'test', hardware: 'test' });
    expect(report.ruleFalsePassCount).toBe(0);
    expect(report.citationErrors).toBe(0);
    expect(report.parseValid).toBeNull(); // AI metrics are never fabricated by the rules runner
  });
});
