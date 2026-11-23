import type { BenchmarkCase } from './corpus.js';

export const toJsonl = (cases: readonly BenchmarkCase[]) => cases.map((c) => JSON.stringify(c)).join('\n') + '\n';

export const fromJsonl = (text: string): BenchmarkCase[] =>
  text
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l) as BenchmarkCase);
