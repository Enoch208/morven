/**
 * `pnpm eval:rules` — run the deterministic rule engine over the frozen labeled corpus
 * (tests/benchmark/cases.jsonl) and write a measured report.
 * `pnpm eval:rules --export-cases` — regenerate cases.jsonl from corpus.ts (labels change
 * only by deliberate edit + review; TRD §17.5 "freeze labels").
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { buildCorpus, fromJsonl, runRulesBenchmark, toJsonl } from './index.js';

const root = new URL('../../../', import.meta.url);
const casesUrl = new URL('tests/benchmark/cases.jsonl', root);
const reportsUrl = new URL('tests/benchmark/reports/', root);

if (process.argv.includes('--export-cases')) {
  await writeFile(casesUrl, toJsonl(buildCorpus()));
  console.log(`wrote ${casesUrl.pathname}`);
  process.exit(0);
}

const cases = fromJsonl(await readFile(casesUrl, 'utf8'));
const measuredAt = new Date().toISOString();
const report = runRulesBenchmark(cases, {
  runId: `rules_${measuredAt.slice(0, 10)}`,
  measuredAt,
  hardware: `${os.cpus()[0]?.model ?? 'unknown CPU'} · ${os.platform()} ${os.release()} · Node ${process.version}`,
});
await mkdir(reportsUrl, { recursive: true });
const out = new URL(`rules-latest.json`, reportsUrl);
await writeFile(out, JSON.stringify(report, null, 2) + '\n');

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${n}/${d} (${((100 * n) / d).toFixed(1)}%)`);
console.log(`MORVEN rule benchmark ${report.datasetVersion} — ${report.casesAttempted} synthetic cases`);
console.log(`  outcome matches            ${pct(report.outcomeMatches, report.casesAttempted)}`);
console.log(`  requirement-set matches    ${pct(report.requirementMatches, report.casesAttempted)}`);
console.log(`  citation matches           ${pct(report.citationMatches, report.casesAttempted)}`);
console.log(`  blocking recall            ${pct(report.blockingTruePositives, report.blockingCases)}`);
console.log(`  normal false positives     ${pct(report.normalFalsePositives, report.normalCases)}`);
console.log(`  rule false-pass count      ${report.ruleFalsePassCount} (release target: 0)`);
console.log(`  invalid citations          ${report.citationErrors}`);
for (const [cat, v] of Object.entries(report.byCategory)) console.log(`  ${cat.padEnd(22)} ${v.exactMatches}/${v.cases} exact`);
if (report.mismatches.length) console.log('  mismatches:', report.mismatches.map((m) => m.caseId).join(', '));
console.log(`report: ${out.pathname}`);
if (report.ruleFalsePassCount > 0 || report.citationErrors > 0) process.exit(1);
