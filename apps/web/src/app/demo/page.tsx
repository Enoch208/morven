'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Guide } from '@/components/app/Guide';
import { Hero } from '@/components/hero/Hero';
import { BoardNotes, BoardPane } from '@/components/landing/BoardPane';
import { Faq } from '@/components/landing/Faq';
import { Glossary } from '@/components/landing/Glossary';
import { HowItWorks } from '@/components/landing/HowItWorks';
import { HybridFlow } from '@/components/landing/HybridFlow';
import { Proof } from '@/components/landing/Proof';
import { AppShell, Button, Field, SectionLabel, Segment } from '@/components/ui';
import { CommandError, type DemoRole, type Scenario } from '@/lib/api';
import { roleWords } from '@/lib/format';
import { useSession } from '@/lib/session';

const ROLE_OPTIONS: { value: DemoRole; label: string }[] = [
  { value: 'TECHNICIAN', label: 'Technician' },
  { value: 'SHIFT_LEAD', label: 'Shift lead' },
  { value: 'SUPERVISOR', label: 'Supervisor' },
];
const SCENARIOS: { value: Scenario; label: string }[] = [
  { value: 'FACP02_DISCREPANCY', label: 'FACP-02 discrepancy' },
  { value: 'BASELINE', label: 'Baseline (no FACP-02 records)' },
];

const describe = (e: unknown) => e instanceof CommandError
  ? e.code === 'RATE_LIMITED' ? 'The demo has reached today’s limit for this action. Please try again tomorrow.' : `${e.code ?? e.status}: ${e.message}`
  : (e as Error).message;

/** /demo (A-02): sign in anonymously, pick a role, start or reset your own synthetic org. */
export default function DemoPage() {
  const s = useSession();
  const router = useRouter();
  const [role, setRole] = useState<DemoRole>('TECHNICIAN');
  const [scenario, setScenario] = useState<Scenario>('FACP02_DISCREPANCY');
  const [busy, setBusy] = useState<'start' | 'reset' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const hasSession = Boolean(s.session);

  return (
    <AppShell current={null} offline={!s.online}>
      <Hero
        pill="Shift handover checks"
        pillStrong="Synthetic demo"
        lead="Know what’s"
        accent="actually fixed"
        tail="before the shift changes."
        sub="When a technician writes “fixed”, MORVEN checks it against the inspections and tests on record, flags what doesn’t add up, and makes the next shift sign for any open work."
        actions={hasSession ? (
          <>
            <Button variant="primary" size="lg" href="/overview/">Continue the guided demo</Button>
            <Button variant="ghost" arrow="arrow" href="#explain">How it works</Button>
          </>
        ) : (
          <>
            <Button variant="primary" size="lg" busy={busy === 'start'} onClick={async () => {
              setBusy('start'); setErr(null);
              try { await s.start('TECHNICIAN', 'FACP02_DISCREPANCY'); router.push('/overview/'); }
              catch (e) { setErr(describe(e)); setBusy(null); }
            }}>{busy === 'start' ? 'Preparing your demo…' : 'Try the guided demo'}</Button>
            <Button variant="ghost" arrow="arrow" href="#explain">How it works</Button>
          </>
        )}
      />
      {err ? <div className="mv-page mv-page--tight"><p className="mv-alert" role="alert">{err}</p></div> : null}

      {/* 1 · How it works: one stepper, no card grid */}
      <div className="mv-page">
        <section className="mv-section" id="explain" aria-labelledby="explain-h">
          <SectionLabel index={1} title="How it works" id="explain-h" heading="A note says “fixed”. The records say otherwise." intro="MORVEN is a shift-handover tool that checks maintenance claims against the evidence, so the next shift knows what is proven and what is not." />
          <HowItWorks />
          <p className="mv-explain__who"><b>Who it’s for:</b> maintenance teams that hand over buildings and plant between shifts: fire alarm panels, backup generators, access-controlled doors. MORVEN supports documentary review; it is not a safety certificate.</p>
        </section>
      </div>

      {/* 2 · The board: full-bleed grey band */}
      <section className="mv-band mv-band--sunken" aria-labelledby="board-h">
        <div className="mv-band__inner">
          <SectionLabel index={2} title="The board" id="board-h" heading="One honest board for every handover." intro="Claims, evidence and checks for each asset, with the conflict up front and nothing shown as safer than the records say." />
          <BoardPane />
          <BoardNotes />
        </div>
      </section>

      {/* 3 · Measured: full-bleed ink band */}
      <section className="mv-band mv-band--ink" aria-labelledby="proof-h">
        <div className="mv-band__inner">
          <SectionLabel index={3} title="Measured" id="proof-h" heading="Numbers we measured, not promised." intro="From the backend test report on the frozen synthetic benchmark and the live API. No estimates." />
          <Proof ink />
          <p className="mv-proof-source">Source: backend test report, 28 Nov 2026 (synthetic-50-v2 benchmark; live latency p50 over 20 calls each).</p>
        </div>
      </section>

      <div className="mv-page">
        {/* 4 · Hybrid AI */}
        <section className="mv-section" aria-labelledby="flow-h">
          <SectionLabel index={4} title="Hybrid AI" id="flow-h" heading="Local by default. Cloud only with consent." intro="Firebase AI Logic runs Gemini on this device when it can. Every label shows where inference actually ran." />
          <HybridFlow />
        </section>

        {/* 5 · Try it: start panel beside the seven steps */}
        <section className="mv-section" id="start" aria-labelledby="start-h">
          <SectionLabel index={5} title={hasSession ? 'Your session' : 'Try it'} id="start-h" heading={hasSession ? `You are signed in as ${roleWords(s.role)}.` : 'Seven steps through one real case.'} intro="The guide inside the app walks you through these and ticks them off as you go. Times are on the synthetic demo day, 22 Nov 2026 (WAT, +01:00)." />
          <div className="mv-try" id="guide">
            <div className="mv-card mv-stack">
              {!hasSession ? (
                <>
                  <Field label="Start as" as="group" help="You can switch role at any time from the menu in the top bar.">{() => <Segment ariaLabel="Demo role" options={ROLE_OPTIONS} value={role} onChange={setRole} />}</Field>
                  <Field label="Scenario" as="group">{() => <Segment ariaLabel="Scenario" options={SCENARIOS} value={scenario} onChange={setScenario} />}</Field>
                  <div>
                    <Button variant="primary" busy={busy === 'start'} onClick={async () => {
                      setBusy('start'); setErr(null);
                      try { await s.start(role, scenario); router.push('/overview/'); }
                      catch (e) { setErr(describe(e)); }
                      finally { setBusy(null); }
                    }}>{busy === 'start' ? 'Preparing your demo…' : 'Start demo'}</Button>
                  </div>
                </>
              ) : (
                <>
                  <dl className="mv-dl">
                    <dt>Organisation</dt><dd className="mv-mono">{s.session!.orgId}</dd>
                    <dt>Scenario</dt><dd>{s.org?.scenario ?? 'Not recorded'}</dd>
                    <dt>Role</dt><dd>{roleWords(s.role)}</dd>
                  </dl>
                  <div className="mv-row">
                    <Button variant="primary" href="/overview/">Go to overview</Button>
                  </div>
                  <hr className="mv-menu__sep" />
                  <Field label="Reset to" as="group" help="Deletes and reseeds only your own demo organisation. Up to 20 resets a day.">{() => <Segment ariaLabel="Reset scenario" options={SCENARIOS} value={scenario} onChange={setScenario} />}</Field>
                  <div>
                    <Button variant="secondary" busy={busy === 'reset'} onClick={async () => {
                      setBusy('reset'); setErr(null); setDone(null);
                      try { await s.reset(scenario); setDone(`Reset to ${scenario}. Local drafts on this device were kept.`); }
                      catch (e) { setErr(describe(e)); }
                      finally { setBusy(null); }
                    }}>{busy === 'reset' ? 'Resetting…' : 'Reset demo'}</Button>
                  </div>
                </>
              )}
              {err ? <p className="mv-alert" role="alert">{err}</p> : null}
              {done ? <p className="mv-info" role="status">{done}</p> : null}
            </div>
            <Guide />
          </div>
        </section>

        {/* 6 · Key terms and FAQ: two columns, no cards */}
        <section className="mv-section" aria-labelledby="faq-h">
          <SectionLabel index={6} title="Terms and questions" id="faq-h" heading="What the labels mean, and what people ask." intro="MORVEN supports documentary review. It does not certify physical equipment safety or replace required human inspections." />
          <div className="mv-qa">
            <div id="terms"><h3 className="mv-qa__h">Key terms</h3><Glossary /></div>
            <div><h3 className="mv-qa__h">Questions</h3><Faq /></div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
