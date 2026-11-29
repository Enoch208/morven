'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, PassIcon } from '@/components/ui';
import { useActions, useAsset, useAssetEvents, useHandovers, useVerifications } from '@/lib/data';
import { roleWords } from '@/lib/format';
import { GUIDE_OPEN_KEY, GUIDE_SEEN_KEY, GUIDE_STEPS, type GuideState } from '@/lib/guide';
import { useSession } from '@/lib/session';
import { useAnnounce } from './Frame';

/**
 * Guided demo dock (every app screen). Shows the next step of the FACP-02 story with what to do,
 * why it matters and which role does it; ticks steps off from the visitor's own demo data.
 */
export function GuideDock() {
  const { session, role, switchRole, org } = useSession();
  const announce = useAnnounce();
  const path = usePathname();
  const orgId = session?.orgId ?? null;
  // Keyed to the org's seed time: a demo reset reseeds the org, so the guide restarts with it.
  const epoch = `${orgId}.${(org as { createdAt?: string } | null)?.createdAt ?? ''}`;
  const seenKey = `${GUIDE_SEEN_KEY}.${epoch}`;
  const doneKeyLs = `morven.guide.done.${epoch}`;

  const asset = useAsset(orgId, 'FACP-02');
  const events = useAssetEvents(orgId, 'FACP-02');
  const handovers = useHandovers(orgId);
  const latest = handovers.data[0]?.handoverId ?? null;
  const actions = useActions(orgId, latest);
  const verifications = useVerifications(orgId, 'FACP-02');

  const [open, setOpen] = useState(true);
  const [seen, setSeen] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setOpen(localStorage.getItem(GUIDE_OPEN_KEY) !== '0');
    setSeen(localStorage.getItem(seenKey) === '1');
  }, [seenKey]);
  useEffect(() => {
    if (path?.startsWith('/assets/FACP-02') && !seen) { localStorage.setItem(seenKey, '1'); setSeen(true); }
  }, [path, seen, seenKey]);

  const state: GuideState = {
    seenProblem: seen, facpState: asset.data?.currentState ?? null, facpEvents: events.data,
    handovers: handovers.data, latestActions: actions.data, verifications: verifications.data,
  };
  // Steps stay done once seen (e.g. step 2 after a later handover becomes the latest one).
  const [sticky, setSticky] = useState<number[]>([]);
  useEffect(() => { try { setSticky(JSON.parse(localStorage.getItem(doneKeyLs) ?? '[]')); } catch { setSticky([]); } }, [doneKeyLs]);
  const raw = GUIDE_STEPS.map((s) => s.done(state));
  const done = raw.map((d, i) => d || sticky.includes(i));
  const doneKey = done.join();
  const firstOpen = done.findIndex((d) => !d);
  const allDone = firstOpen === -1;
  const idx = viewing ?? (allDone ? GUIDE_STEPS.length - 1 : firstOpen);
  const step = GUIDE_STEPS[idx]!;
  const count = done.filter(Boolean).length;
  const loading = asset.loading || events.loading || handovers.loading || actions.loading || verifications.loading;
  const rawKey = raw.join();
  useEffect(() => {
    if (loading) return;
    const add = raw.map((d, i) => (d ? i : -1)).filter((i) => i >= 0 && !sticky.includes(i));
    if (add.length) { const next = [...sticky, ...add]; setSticky(next); localStorage.setItem(doneKeyLs, JSON.stringify(next)); }
  }, [rawKey, loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // When a step completes, follow the story to the next open step.
  useEffect(() => setViewing(null), [doneKey]);
  useEffect(() => { if (!loading && count > 0) announce(`Guide: ${count} of ${GUIDE_STEPS.length} steps done.`); }, [count, loading, announce]);

  const toggle = (v: boolean) => { setOpen(v); localStorage.setItem(GUIDE_OPEN_KEY, v ? '1' : '0'); };

  if (!open) {
    return (
      <button type="button" className="mv-guide-pill" onClick={() => toggle(true)} aria-expanded="false" aria-controls="mv-guide">
        <span className="mv-guide-pill__dot" aria-hidden="true" />Guided demo · {loading ? 'checking…' : allDone ? 'complete' : `step ${firstOpen + 1} of ${GUIDE_STEPS.length}`}
      </button>
    );
  }

  const wrongRole = role !== step.role;
  return (
    <aside className="mv-guide-dock" id="mv-guide" aria-label="Guided demo">
      <div className="mv-guide-dock__head">
        <span className="mv-label"><span className="mv-label__index">[{String(count).padStart(2, '0')}/{String(GUIDE_STEPS.length).padStart(2, '0')}]</span>Guided demo</span>
        <button type="button" className="mv-guide-dock__close" onClick={() => toggle(false)} aria-label="Minimise the guide">–</button>
      </div>
      <ol className="mv-guide-dock__bar" aria-label={`${count} of ${GUIDE_STEPS.length} steps done`}>
        {GUIDE_STEPS.map((s, i) => (
          <li key={s.id}>
            <button type="button" className={`mv-guide-dock__seg${done[i] ? ' is-done' : ''}${i === idx ? ' is-on' : ''}`} onClick={() => setViewing(i)} aria-label={`Step ${s.id}: ${s.title}${done[i] ? ' (done)' : ''}`} aria-current={i === idx ? 'step' : undefined} />
          </li>
        ))}
      </ol>
      {loading ? (
        <div className="mv-guide-dock__body" aria-busy="true"><p className="mv-guide-dock__why">Checking your progress…</p></div>
      ) : allDone && viewing === null ? (
        <div className="mv-guide-dock__body">
          <p className="mv-guide-dock__title"><PassIcon />You’ve seen the whole loop.</p>
          <p className="mv-guide-dock__why">A claim was challenged by evidence, handed over as open work, fixed with real records, verified by a person, closed, and reopened by a new failure, with every step kept.</p>
          <p className="mv-guide-dock__how">Extras: try <Link href="/capture/?asset=FACP-02">on-device AI in Capture</Link>, capture a note with your network off, or run <Link href="/assets/FACP-02/#reconcile">cloud reconciliation</Link>.</p>
          <Button size="sm" href="/demo/#start">Start over</Button>
        </div>
      ) : (
        <div className="mv-guide-dock__body">
          <p className="mv-guide-dock__meta">Step {step.id} of {GUIDE_STEPS.length} · act as {roleWords(step.role)}{done[idx] ? ' · done' : ''}</p>
          <p className="mv-guide-dock__title">{done[idx] ? <PassIcon /> : null}{step.title}</p>
          <p className="mv-guide-dock__why">{step.why}</p>
          <p className="mv-guide-dock__how"><b>Do this:</b> {step.how}</p>
          <div className="mv-row">
            {wrongRole && !done[idx] ? (
              <Button variant="primary" size="sm" busy={busy} onClick={async () => {
                setBusy(true);
                try { await switchRole(step.role); announce(`You are now acting as ${roleWords(step.role)}.`); } finally { setBusy(false); }
              }}>Switch to {roleWords(step.role)}</Button>
            ) : (
              <Button variant={done[idx] ? 'secondary' : 'primary'} size="sm" href={step.href}>{step.cta}</Button>
            )}
            {idx > 0 ? <Button variant="ghost" size="sm" arrow={false} onClick={() => setViewing(idx - 1)}>Back</Button> : null}
            {idx < GUIDE_STEPS.length - 1 ? <Button variant="ghost" size="sm" arrow={false} onClick={() => setViewing(idx + 1)}>Next</Button> : null}
          </div>
        </div>
      )}
    </aside>
  );
}
