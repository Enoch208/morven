'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ulid } from 'ulid';
import type { HandoverAction } from '@morven/domain';
import { useAnnounce } from '@/components/app/Frame';
import { Button, HandoverOutcome, SectionLabel, SeverityMark, StatusChip } from '@/components/ui';
import { CommandError, api } from '@/lib/api';
import { useActions, useAssets, useDecisions, useHandover, useMembers, type Asset } from '@/lib/data';
import { dayTime, hhmm, roleWords } from '@/lib/format';
import { isLead, isSupervisor, useSession } from '@/lib/session';

const SYNTH_NAMES: Record<string, string> = { synthetic_technician: 'Synthetic Technician', synthetic_shift_lead: 'Synthetic Shift Lead', synthetic_supervisor: 'Synthetic Supervisor' };

const ERR: Record<string, string> = {
  CONCURRENT_UPDATE: 'Someone changed this handover or the asset’s check since you loaded it. Review the latest state and press the button again.',
  UNASSIGNED_OPEN_ACTION: 'Every open action needs a named owner who has acknowledged it against the current check.',
  NON_TRANSFERABLE_BLOCKER: 'A blocker on this handover can’t be transferred under policy.',
  REQUIRED_EVIDENCE_MISSING: 'Verified closure needs every included asset documentarily verified against its current check.',
  ALREADY_FINALIZED: 'This handover is already finalized.',
  INSUFFICIENT_ROLE: 'Your role can’t do this. Switch role from the top bar.',
};
const say = (e: unknown) => (e instanceof CommandError ? ERR[e.code ?? ''] ?? `${e.code ?? e.status}: ${e.message}` : (e as Error).message);

/** Latest action per asset (reassignments create `act_{asset}_r{n}`). */
function latestByAsset(actions: HandoverAction[]) {
  const rank = (id: string) => Number(/_r(\d+)$/.exec(id)?.[1] ?? 0);
  const out = new Map<string, HandoverAction>();
  for (const a of actions) {
    const cur = out.get(a.assetId);
    if (!cur || rank(a.actionId) > rank(cur.actionId)) out.set(a.assetId, a);
  }
  return out;
}

export function HandoverDetail({ id }: { id: string }) {
  const { session, role } = useSession();
  const announce = useAnnounce();
  const orgId = session?.orgId ?? null;
  const h = useHandover(orgId, id);
  const actions = useActions(orgId, id);
  const decisions = useDecisions(orgId, id);
  const assets = useAssets(orgId);
  const members = useMembers(orgId, isLead(role));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [assignee, setAssignee] = useState<Record<string, string>>({});
  const [ackNote, setAckNote] = useState<Record<string, string>>({});
  const [accept, setAccept] = useState<Record<string, boolean>>({});
  const finKey = useRef<Record<string, string>>({});
  const [exported, setExported] = useState<string | null>(null);

  if (h.loading) return <div className="mv-page"><div className="mv-skeleton" /></div>;
  if (!h.data) return <div className="mv-page"><p className="mv-alert" role="alert">Handover <span className="mv-mono">{id}</span> not found{h.error ? ` (${h.error})` : ''}.</p><Link href="/handovers/">All handovers</Link></div>;
  const ho = h.data;
  const me = session!.uid;
  const final = ho.status === 'FINALIZED' || ho.status === 'ACKNOWLEDGED_WITH_OPEN_ACTIONS';
  const latest = latestByAsset(actions.data);
  const assetMap = new Map(assets.data.map((a) => [a.assetId, a]));
  const nameOf = (uid: string | null) => !uid ? 'No owner' : uid === me ? 'You' : members.data.find((m) => m.id === uid)?.displayName ?? SYNTH_NAMES[uid] ?? 'Team member';
  const owners = members.data.filter((m) => m.active && (m.role === 'SHIFT_LEAD' || m.role === 'SUPERVISOR'));
  const isStale = (a: HandoverAction, asset: Asset | undefined) => ho.staleActionIds.includes(a.actionId) || (asset && a.checkRunId !== asset.latestCheckRunId && a.state !== 'RESOLVED');

  async function run(label: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(label); setErr(null);
    try { await fn(); announce(ok); } catch (e) { setErr(say(e)); } finally { setBusy(null); }
  }

  const outstanding = ho.outstandingAssetIds;
  const unacked = outstanding.filter((aid) => { const a = latest.get(aid); return !a || a.state !== 'ACKNOWLEDGED' || isStale(a, assetMap.get(aid)); });
  const transferReason = final ? `This handover is ${ho.status === 'FINALIZED' ? 'finalized' : 'already transferred'}.`
    : !isSupervisor(role) ? 'Supervisor finalizes this handover.'
    : outstanding.length === 0 ? 'Nothing outstanding to transfer. Use verified closure.'
    : unacked.length ? `Acknowledge an owner for ${unacked.join(', ')} against its current check first.` : null;
  const closeReason = final ? `This handover is ${ho.status === 'FINALIZED' ? 'finalized' : 'already transferred'}.`
    : !isSupervisor(role) ? 'Supervisor finalizes this handover.'
    : outstanding.length ? `Blocked: ${outstanding.map((aid) => `${aid} is ${assetMap.get(aid)?.currentState === 'ELIGIBLE_FOR_HUMAN_VERIFICATION' ? 'not yet verified' : 'not passing'}`).join('; ')}.` : null;
  const finalize = (mode: 'CLOSE_VERIFIED' | 'TRANSFER_WITH_OPEN_ACTIONS') => run(mode, async () => {
    finKey.current[mode] ??= `fin_${ulid()}`;
    await api.finalizeHandover({ orgId: orgId!, handoverId: ho.handoverId, mode, expectedRevision: ho.revision, idempotencyKey: finKey.current[mode]! });
  }, mode === 'CLOSE_VERIFIED' ? 'Handover finalized: verified closure.' : 'Open work transferred. Equipment not verified.');

  return (
    <div className="mv-page">
      <section className="mv-section">
        <SectionLabel index={1} title="Handover" as="h1" heading={ho.status === 'ACKNOWLEDGED_WITH_OPEN_ACTIONS' ? 'Open action accepted. Equipment not verified.' : ho.status === 'FINALIZED' ? 'Closed: every check passed and was verified.' : outstanding.length ? `${outstanding.length} asset${outstanding.length === 1 ? '' : 's'} still carry open work.` : 'All included checks pass.'} />
        <div className="mv-card mv-stack">
          <div className="mv-spread"><span className="mv-mono">{ho.handoverId}</span><StatusChip value={ho.status} /></div>
          <dl className="mv-dl">
            <dt>Shifts</dt><dd><span className="mv-mono">{ho.outgoingShiftId}</span> → <span className="mv-mono">{ho.incomingShiftId}</span></dd>
            <dt>Window</dt><dd>{ho.windowStart ? `${dayTime(ho.windowStart)} – ${dayTime(ho.windowEnd)}` : 'Not recorded'}</dd>
            <dt>Participants</dt><dd>{ho.participantUids.map(nameOf).join(', ')}</dd>
            <dt>Revision</dt><dd className="mv-mono">{ho.revision}</dd>
            <dt>Summary</dt><dd>{ho.openActionCount} open action(s) · {ho.allChecksPass ? 'all checks pass' : 'not all checks pass'} · updated <span className="mv-mono">{hhmm(ho.summaryUpdatedAt)}</span></dd>
          </dl>
        </div>
      </section>

      <section className="mv-section" aria-labelledby="ho-items">
        <SectionLabel index={2} title="Checklist" id="ho-items" heading="Each asset, its check and who owns the open work." />
        {err ? <p className="mv-alert" role="alert">{err}</p> : null}
        <div className="mv-card mv-card--flush">
          {ho.assetIds.map((aid) => {
            const asset = assetMap.get(aid);
            const act = latest.get(aid);
            const stale = act ? isStale(act, asset) : false;
            const mineToAck = act && act.assigneeUid === me && act.state === 'ASSIGNED' && !stale;
            const pick = assignee[aid] ?? (owners.find((o) => o.id === me) ? me : owners[0]?.id ?? '');
            return (
              <div key={aid} className="mv-list-row mv-ho-row">
                <span className="mv-grow">
                  <Link href={`/assets/${aid}/`} className="mv-asset-row__id mv-plain-link">{aid}</Link><br />
                  <span className="mv-small mv-secondary">{asset?.name ?? 'Unknown asset'}</span>
                </span>
                <span className="mv-row">{asset ? <><StatusChip value={asset.currentState} />{asset.checkSeverity && (asset.checkOutcome === 'FAIL' || asset.checkOutcome === 'UNKNOWN') ? <SeverityMark severity={asset.checkSeverity} /> : null}</> : null}</span>
                <span className="mv-ho-action">
                  {!act ? <span className="mv-small mv-secondary">{outstanding.includes(aid) ? 'Outstanding, no action yet.' : 'No open work.'}</span> : (
                    <>
                      <span className="mv-small"><b>{act.state === 'ACKNOWLEDGED' ? 'Open action accepted' : act.state === 'ASSIGNED' ? 'Assigned, not yet acknowledged' : act.state === 'RESOLVED' ? 'Resolved' : 'Open, no owner'}</b> · {nameOf(act.acknowledgedByUid ?? act.assigneeUid)}{act.acknowledgedAt ? <> · <span className="mv-mono">{hhmm(act.acknowledgedAt)}</span></> : null}</span>
                      <span className="mv-mono mv-muted">{act.actionId} · {act.requirementCodes.join(', ') || 'no codes'}</span>
                      {stale ? <span className="mv-note">The check changed since this was assigned. Reassign to review the current blockers.</span> : null}
                      {act.note ? <span className="mv-small">“{act.note}”</span> : null}
                    </>
                  )}
                  {!final && outstanding.includes(aid) && (!act || act.state === 'OPEN' || stale || act.state === 'ASSIGNED') && isLead(role) ? (
                    <span className="mv-row">
                      <select className="mv-input mv-input--inline" aria-label={`Owner for ${aid}`} value={pick} onChange={(e) => setAssignee({ ...assignee, [aid]: e.target.value })}>
                        {owners.map((o) => <option key={o.id} value={o.id}>{o.id === me ? 'You' : o.displayName ?? o.id} · {roleWords(o.role)}</option>)}
                      </select>
                      <Button size="sm" busy={busy === `assign-${aid}`} disabledReason={!pick ? 'No eligible owner.' : null} onClick={() => run(`assign-${aid}`, () => api.assignAction({ orgId: orgId!, handoverId: ho.handoverId, ...(act && !stale && act.state === 'OPEN' ? { actionId: act.actionId } : { assetId: aid }), assigneeUid: pick, expectedRevision: ho.revision }), `${aid} assigned.`)}>{stale ? 'Reassign' : act?.state === 'ASSIGNED' ? 'Change owner' : 'Assign owner'}</Button>
                    </span>
                  ) : null}
                  {!final && mineToAck ? (
                    <span className="mv-stack mv-ack">
                      <input className="mv-input" aria-label={`Note for ${aid}`} placeholder="Note (optional): what you will do" value={ackNote[aid] ?? ''} maxLength={1000} onChange={(e) => setAckNote({ ...ackNote, [aid]: e.target.value })} />
                      <label className="mv-check"><input type="checkbox" checked={accept[aid] ?? false} onChange={(e) => setAccept({ ...accept, [aid]: e.target.checked })} /> I accept responsibility for this open work. This does not verify the equipment.</label>
                      <span><Button size="sm" variant="secondary" busy={busy === `ack-${aid}`} disabledReason={!accept[aid] ? 'Tick to accept responsibility first.' : null} onClick={() => run(`ack-${aid}`, () => api.acknowledgeAction({ orgId: orgId!, handoverId: ho.handoverId, actionId: act!.actionId, acceptResponsibility: true, ...(ackNote[aid] ? { note: ackNote[aid] } : {}), expectedRevision: ho.revision }), `Open action on ${aid} accepted. Equipment not verified.`)}>Acknowledge</Button></span>
                    </span>
                  ) : act && act.assigneeUid && act.assigneeUid !== me && act.state === 'ASSIGNED' ? <span className="mv-small mv-muted">Only the named owner can acknowledge.</span> : null}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="mv-section" aria-labelledby="ho-out">
        <SectionLabel index={3} title="Outcome" id="ho-out" heading="Transferring open work is not closing it." />
        <HandoverOutcome
          transfer={{ title: outstanding.length ? `Hand ${outstanding.join(', ')} to the incoming shift` : 'No open work to transfer', body: <>Accepts responsibility for {ho.openActionCount} open action{ho.openActionCount === 1 ? '' : 's'}. Equipment is <b>not</b> verified.</>, actionLabel: 'Acknowledge and transfer', onAction: () => finalize('TRANSFER_WITH_OPEN_ACTIONS'), disabledReason: transferReason, busy: busy === 'TRANSFER_WITH_OPEN_ACTIONS' }}
          close={{ title: 'Finalize: all checks passed', body: 'Needs every asset documentarily verified against its current check.', actionLabel: 'Finalize', onAction: () => finalize('CLOSE_VERIFIED'), disabledReason: closeReason, busy: busy === 'CLOSE_VERIFIED' }}
        />
      </section>

      <section className="mv-section" aria-labelledby="ho-dec">
        <SectionLabel index={4} title="Decisions" id="ho-dec" heading="Every change is an immutable decision." />
        <div className="mv-card mv-card--flush">
          {decisions.data.map((d) => (
            <div key={d.decisionId} className="mv-list-row">
              <span className="mv-grow"><b>{d.type.toLowerCase().replace(/_/g, ' ')}</b> · {roleWords(d.actorRole)} · {nameOf(d.actorUid)}<br />
                <span className="mv-small mv-secondary">{Object.entries(d.newState).filter(([k]) => ['status', 'state', 'mode', 'actionId'].includes(k)).map(([k, v]) => `${k}: ${String(v)}`).join(' · ')}</span>
                {d.reason ? <><br /><span className="mv-small">“{d.reason}”</span></> : null}
              </span>
              <span className="mv-mono mv-muted">rev {d.handoverRevision} · {dayTime(d.at)}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="mv-section" aria-labelledby="ho-exp">
        <SectionLabel index={5} title="Export" id="ho-exp" heading="Audit record for this handover." intro="Redacted: people appear as role labels. Synthetic and unverified items are labelled." />
        <div className="mv-row">
          <Button variant="secondary" busy={busy === 'export'} disabledReason={!isLead(role) ? 'A shift lead or supervisor exports handovers.' : null} onClick={() => run('export', async () => {
            const bundle = await api.exportEvidenceBundle({ orgId: orgId!, handoverId: ho.handoverId });
            const text = JSON.stringify(bundle, null, 2);
            setExported(text);
            const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
            const a = document.createElement('a'); a.href = url; a.download = `${ho.handoverId}-evidence.json`; a.click(); URL.revokeObjectURL(url);
          }, 'Export downloaded.')}>Download evidence bundle</Button>
          {exported ? <Button variant="ghost" arrow={false} onClick={() => window.print()}>Print</Button> : null}
        </div>
        {exported ? <pre className="mv-export mv-mono">{exported}</pre> : null}
      </section>
    </div>
  );
}
