import type { AssetIdentity, DemoScenario, EvidenceEvent, Role } from '@morven/domain';
import { bypassInspection, buildEvent, functionalTest, DEFAULT_SITE_ID } from './builders.js';

/**
 * North Quay Commercial Building — fictional site, synthetic records only (PRD §5, FR-002).
 */
export const SYNTHETIC_BANNER = 'Synthetic demo data';
export const SAFETY_BOUNDARY =
  'MORVEN supports documentary review. It does not certify physical equipment safety or replace required human inspections.';

export const DEMO_SITE = {
  siteId: DEFAULT_SITE_ID,
  name: 'North Quay Commercial Building',
  timezone: 'Africa/Lagos',
  synthetic: true,
} as const;

export type DemoAsset = Omit<AssetIdentity, 'orgId'>;

export const DEMO_ASSETS: readonly DemoAsset[] = [
  {
    assetId: 'FACP-02',
    siteId: DEFAULT_SITE_ID,
    name: 'Fire alarm control panel 2',
    assetType: 'FIRE_ALARM_PANEL',
    location: 'Level 1 riser cupboard, Zone 3',
    accountableTeam: 'Fire systems',
    criticality: 'HIGH',
    policyId: 'FIRE_PANEL_RESTORE',
    policyVersion: 1,
    synthetic: true,
  },
  {
    assetId: 'GEN-01',
    siteId: DEFAULT_SITE_ID,
    name: 'Backup generator 1',
    assetType: 'GENERATOR',
    location: 'Basement plant room',
    accountableTeam: 'Electrical',
    criticality: 'HIGH',
    policyId: 'GENERATOR_RUN_TEST',
    policyVersion: 1,
    synthetic: true,
  },
  {
    assetId: 'DOOR-04',
    siteId: DEFAULT_SITE_ID,
    name: 'Access-controlled fire door 4',
    assetType: 'ACCESS_DOOR',
    location: 'Ground floor east stair',
    accountableTeam: 'Security & access',
    criticality: 'MEDIUM',
    policyId: 'ACCESS_DOOR_RESTORE',
    policyVersion: 1,
    synthetic: true,
  },
];

/** Synthetic teammates who author seeded events. Not real people. */
export const SYNTHETIC_MEMBERS: readonly { uid: string; role: Role; displayName: string }[] = [
  { uid: 'synthetic_technician', role: 'TECHNICIAN', displayName: 'Synthetic Technician (outgoing)' },
  { uid: 'synthetic_shift_lead', role: 'SHIFT_LEAD', displayName: 'Synthetic Shift Lead (incoming)' },
  { uid: 'synthetic_supervisor', role: 'SUPERVISOR', displayName: 'Synthetic Supervisor' },
];

export const DEMO_SHIFTS = {
  outgoing: { shiftId: 'shift_A', label: 'Day shift (outgoing)', start: '2026-11-22T08:00:00+01:00', end: '2026-11-22T17:00:00+01:00' },
  incoming: { shiftId: 'shift_B', label: 'Evening shift (incoming)', start: '2026-11-22T17:00:00+01:00', end: '2026-11-23T01:00:00+01:00' },
} as const;

/**
 * Seed events for a scenario, scoped to an org. Event IDs are stable so citations in
 * the video and for reviewers resolve the same way after every reset (TRD §23.3 Q7).
 */
export function demoSeedEvents(orgId: string, scenario: DemoScenario): EvidenceEvent[] {
  const o = { orgId };
  const events: EvidenceEvent[] = [
    buildEvent({
      ...o,
      id: 'evt_gen01_claim',
      assetId: 'GEN-01',
      sourceType: 'HUMAN_NOTE',
      text: 'GEN-01 fuel return line replaced. Generator ready after repair.',
      observedAt: '2026-11-22T14:05:00+01:00',
      recordedAt: '2026-11-22T14:07:00+01:00',
      claims: [
        { claimType: 'RESTORATION_CLAIM', proposedState: 'CLAIMED_RESTORED', quote: 'Generator ready after repair.' },
      ],
    }),
    functionalTest('evt_gen01_runtest', 'GEN-01', '2026-11-22T14:40:00+01:00', 'PASS', {
      ...o,
      text: 'GEN-01 30-minute load run test completed; result PASS.',
      recordedAt: '2026-11-22T14:46:00+01:00',
      structuredFields: { testResult: 'PASS', procedureId: 'DEMO-GEN-RUN-30' },
    }),
    buildEvent({
      ...o,
      id: 'evt_door04_claim',
      assetId: 'DOOR-04',
      sourceType: 'HUMAN_NOTE',
      text: 'DOOR-04 maglock replaced. Fire door access restored.',
      observedAt: '2026-11-22T15:10:00+01:00',
      recordedAt: '2026-11-22T15:12:00+01:00',
      claims: [
        { claimType: 'RESTORATION_CLAIM', proposedState: 'CLAIMED_RESTORED', quote: 'Fire door access restored.' },
      ],
    }),
  ];
  if (scenario === 'FACP02_DISCREPANCY') {
    events.push(
      buildEvent({
        ...o,
        id: 'evt_claim',
        assetId: 'FACP-02',
        sourceType: 'HUMAN_NOTE',
        text: 'FACP-02 Zone 3 fault cleared, detectors operational, ready for handover.',
        observedAt: '2026-11-22T16:12:00+01:00',
        recordedAt: '2026-11-22T16:13:00+01:00',
        claims: [
          { claimType: 'RESTORATION_CLAIM', proposedState: 'CLAIMED_RESTORED', quote: 'Zone 3 fault cleared' },
        ],
      }),
      bypassInspection('evt_inspection', 'FACP-02', '2026-11-22T16:18:00+01:00', 'ON', {
        ...o,
        text: 'Zone 3 bypass still enabled; no successful restoration test recorded.',
        recordedAt: '2026-11-22T16:19:00+01:00',
        authorUid: 'synthetic_supervisor',
        authorRole: 'SUPERVISOR',
      }),
    );
  }
  return events;
}
