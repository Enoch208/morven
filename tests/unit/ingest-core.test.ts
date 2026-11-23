import { describe, expect, it } from 'vitest';
import type { AssetIdentity, IncomingEventV1, Membership } from '@morven/domain';
import { ACCESS_DOOR_RESTORE_V1, FIRE_PANEL_RESTORE_V1, evaluateAsset } from '@morven/policy';
import { buildCanonicalEvent, validateIncoming, type IngestContext } from '../../functions/src/services/ingest-core';

const ORG = 'demo_morven_01';
const text = 'FACP-02 Zone 3 fault cleared, detectors operational, ready for handover.';
const quote = 'Zone 3 fault cleared';
const qStart = text.indexOf(quote);

const envelope = (over: Partial<IncomingEventV1> = {}): IncomingEventV1 => ({
  schemaVersion: 1,
  clientEventId: '01KCLAIM0001',
  authorUid: 'tech_1',
  assetId: 'FACP-02',
  siteId: 'north_quay',
  sourceType: 'HUMAN_NOTE',
  originalText: text,
  observedAt: '2026-11-22T16:12:00+01:00',
  observedAtAuthority: 'USER_ENTERED',
  declaredAttachmentPaths: [],
  candidateClaims: [
    {
      claimType: 'RESTORATION_CLAIM',
      proposedState: 'CLAIMED_RESTORED',
      assetId: 'FACP-02',
      sourceSpan: { start: qStart, end: qStart + quote.length, exactQuote: quote },
      inferenceSource: 'ON_DEVICE',
      humanConfirmed: true,
    },
  ],
  structuredFields: null,
  supersedesEventId: null,
  synthetic: true,
  ...over,
});

const member = (over: Partial<Membership> = {}): Membership => ({
  orgId: ORG,
  memberId: 'tech_1',
  role: 'TECHNICIAN',
  active: true,
  siteIds: ['north_quay'],
  ...over,
});

const facp: AssetIdentity = {
  assetId: 'FACP-02',
  orgId: ORG,
  siteId: 'north_quay',
  name: 'Fire alarm control panel 2',
  assetType: 'FIRE_ALARM_PANEL',
  location: 'L1',
  accountableTeam: 'Fire',
  criticality: 'HIGH',
  policyId: 'FIRE_PANEL_RESTORE',
  policyVersion: 1,
  synthetic: true,
};

const ctx = (over: Partial<IngestContext> = {}): IngestContext => ({
  orgId: ORG,
  docId: '01KCLAIM0001',
  member: member(),
  asset: facp,
  policy: FIRE_PANEL_RESTORE_V1,
  attachments: {},
  supersedesTarget: null,
  ...over,
});

const reason = (raw: unknown, c: IngestContext = ctx()) => {
  const v = validateIncoming(raw, c);
  return v.ok ? 'OK' : v.reasonCode;
};

describe('ingestion validation (TRD §8.1, §17.3)', () => {
  it('accepts a valid typed note with a source-exact claim', () => {
    expect(reason(envelope())).toBe('OK');
  });

  it('rejects oversized text, too many claims or attachments as TOO_LARGE', () => {
    expect(reason(envelope({ originalText: 'x'.repeat(4001) }))).toBe('TOO_LARGE');
    const claims = Array.from({ length: 13 }, () => envelope().candidateClaims[0]!);
    expect(reason(envelope({ candidateClaims: claims }))).toBe('TOO_LARGE');
  });

  it('rejects unknown fields, bad enums and mismatched document id as BAD_SCHEMA', () => {
    expect(reason({ ...envelope(), role: 'ADMIN' })).toBe('BAD_SCHEMA');
    expect(reason(envelope({ sourceType: 'APPROVAL' as never }))).toBe('BAD_SCHEMA');
    expect(reason(envelope(), ctx({ docId: 'other_id_123' }))).toBe('BAD_SCHEMA');
    expect(reason(envelope({ observedAt: 'yesterday' }))).toBe('BAD_SCHEMA');
  });

  it('rejects impersonation and disabled / missing members as NO_MEMBERSHIP', () => {
    expect(reason(envelope({ authorUid: 'someone_else' }))).toBe('NO_MEMBERSHIP');
    expect(reason(envelope(), ctx({ member: member({ active: false }) }))).toBe('NO_MEMBERSHIP');
    expect(reason(envelope(), ctx({ member: null }))).toBe('NO_MEMBERSHIP');
    expect(reason(envelope(), ctx({ member: member({ orgId: 'org_b' }) }))).toBe('NO_MEMBERSHIP');
  });

  it('rejects missing assets, wrong site and unassigned sites as INVALID_ASSET', () => {
    expect(reason(envelope(), ctx({ asset: null }))).toBe('INVALID_ASSET');
    expect(reason(envelope({ siteId: 'other_site' }))).toBe('INVALID_ASSET');
    expect(reason(envelope(), ctx({ member: member({ siteIds: ['elsewhere'] }) }))).toBe('INVALID_ASSET');
  });

  it('rejects forged or cross-asset claim spans as BAD_CLAIM_SPAN', () => {
    const c = envelope().candidateClaims[0]!;
    expect(reason(envelope({ candidateClaims: [{ ...c, sourceSpan: { ...c.sourceSpan, exactQuote: 'Zone 3 verified safe' } }] }))).toBe('BAD_CLAIM_SPAN');
    expect(reason(envelope({ candidateClaims: [{ ...c, sourceSpan: { start: 0, end: 5, exactQuote: quote } }] }))).toBe('BAD_CLAIM_SPAN');
    expect(reason(envelope({ candidateClaims: [{ ...c, assetId: 'GEN-01' }] }))).toBe('BAD_CLAIM_SPAN');
  });

  it('validates attachment paths and server-observed Storage metadata', () => {
    const good = `orgs/${ORG}/evidence/01KCLAIM0001/img1.jpg`;
    const meta = { contentType: 'image/jpeg', size: 1000, md5Hash: 'abc', authorUid: 'tech_1' };
    expect(reason(envelope({ declaredAttachmentPaths: [good] }), ctx({ attachments: { [good]: meta } }))).toBe('OK');
    expect(reason(envelope({ declaredAttachmentPaths: [`orgs/org_b_000/evidence/01KCLAIM0001/img1.jpg`] }))).toBe('INVALID_EVIDENCE_PATH');
    expect(reason(envelope({ declaredAttachmentPaths: [`orgs/${ORG}/evidence/OTHEREVENT1/img1.jpg`] }))).toBe('INVALID_EVIDENCE_PATH');
    expect(reason(envelope({ declaredAttachmentPaths: [`orgs/${ORG}/evidence/01KCLAIM0001/../x.jpg`] }))).toBe('INVALID_EVIDENCE_PATH');
    expect(reason(envelope({ declaredAttachmentPaths: [good] }), ctx({ attachments: { [good]: null } }))).toBe('MISSING_ATTACHMENT');
    expect(reason(envelope({ declaredAttachmentPaths: [good] }), ctx({ attachments: { [good]: { ...meta, contentType: 'text/html' } } }))).toBe('INVALID_EVIDENCE_PATH');
    expect(reason(envelope({ declaredAttachmentPaths: [good] }), ctx({ attachments: { [good]: { ...meta, size: 6 * 1024 * 1024 } } }))).toBe('TOO_LARGE');
    // Review finding 9: an object uploaded by another member cannot be cited.
    expect(reason(envelope({ declaredAttachmentPaths: [good] }), ctx({ attachments: { [good]: { ...meta, authorUid: 'someone_else' } } }))).toBe('INVALID_EVIDENCE_PATH');
    expect(reason(envelope({ declaredAttachmentPaths: [good] }), ctx({ attachments: { [good]: { ...meta, authorUid: null } } }))).toBe('INVALID_EVIDENCE_PATH');
  });

  it('accepts privileged structured fields only on inspection/test records from qualified roles', () => {
    const insp = envelope({ sourceType: 'INSPECTION_RECORD', candidateClaims: [], structuredFields: { bypassStatus: 'OFF' } });
    expect(reason(insp)).toBe('OK');
    expect(reason(envelope({ structuredFields: { testResult: 'PASS' } }))).toBe('POLICY_REJECTED'); // on a HUMAN_NOTE
    expect(reason(insp, ctx({ member: member({ role: 'ADMIN' }) }))).toBe('POLICY_REJECTED');
    // Field not recognised by the asset class (door policy has no bypass status).
    const door = { ...facp, assetId: 'FACP-02', assetType: 'ACCESS_DOOR' as const };
    expect(reason(insp, ctx({ asset: door, policy: ACCESS_DOOR_RESTORE_V1 }))).toBe('POLICY_REJECTED');
  });

  it('only CORRECTION events may supersede (review finding 2)', () => {
    const target = { supersedesTarget: { eventId: 'evt_old', assetId: 'FACP-02' } };
    expect(reason(envelope({ supersedesEventId: 'evt_old' }), ctx(target))).toBe('POLICY_REJECTED');
    expect(reason(envelope({ sourceType: 'INSPECTION_RECORD', candidateClaims: [], structuredFields: { bypassStatus: 'OFF' }, supersedesEventId: 'evt_old' }), ctx(target))).toBe('POLICY_REJECTED');
  });

  it('requires corrections to supersede an existing event on the same asset', () => {
    const corr = envelope({ sourceType: 'CORRECTION', candidateClaims: [] });
    expect(reason(corr)).toBe('POLICY_REJECTED');
    const withRef = { ...corr, supersedesEventId: 'evt_old' };
    expect(reason(withRef)).toBe('POLICY_REJECTED');
    expect(reason(withRef, ctx({ supersedesTarget: { eventId: 'evt_old', assetId: 'GEN-01' } }))).toBe('POLICY_REJECTED');
    expect(reason(withRef, ctx({ supersedesTarget: { eventId: 'evt_old', assetId: 'FACP-02' } }))).toBe('OK');
  });

  it('builds a canonical event with deterministic hashes and server-resolved role', () => {
    const v = validateIncoming(envelope(), ctx());
    if (!v.ok) throw new Error('expected ok');
    const a = buildCanonicalEvent(v, { orgId: ORG, authorRole: 'TECHNICIAN', orgSynthetic: true }, '2026-11-22T15:13:00.000Z', 1);
    const b = buildCanonicalEvent(v, { orgId: ORG, authorRole: 'TECHNICIAN', orgSynthetic: true }, '2026-11-22T15:13:00.000Z', 1);
    expect(a.recordHash).toBe(b.recordHash);
    expect(a.recordHash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.eventId).toBe('evt_01KCLAIM0001');
    expect(a.originalText).toBe(text);
    expect(a.parsedClaims[0]).toMatchObject({ inferenceSourceReportedBy: 'CLIENT', validationStatus: 'SOURCE_EXACT' });
    const c = buildCanonicalEvent(v, { orgId: ORG, authorRole: 'TECHNICIAN', orgSynthetic: true }, '2026-11-22T15:14:00.000Z', 1);
    expect(c.recordHash).not.toBe(a.recordHash);
  });

  it('client-asserted inference source cannot verify anything (I-02)', () => {
    const v = validateIncoming(envelope(), ctx());
    if (!v.ok) throw new Error('expected ok');
    const e = buildCanonicalEvent(v, { orgId: ORG, authorRole: 'TECHNICIAN', orgSynthetic: true }, '2026-11-22T15:13:00.000Z', 1);
    const r = evaluateAsset({ orgId: ORG, asset: facp, canonicalEvents: [e], policy: FIRE_PANEL_RESTORE_V1, evaluatedAt: '2026-11-22T22:00:00Z' });
    expect(r.outcome).toBe('UNKNOWN');
  });
});
