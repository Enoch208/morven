import { PolicyVersionSchema, type AssetType, type PolicyVersion } from '@morven/domain';

/**
 * Illustrative demo application policies (TRD §6.1). They are NOT substitutes for
 * real safety codes or inspection standards. Versions are immutable: to change a
 * policy, add a new version; never edit a published one.
 */
const DEMO_NOTICE =
  'Demo policy for synthetic data. Not an authoritative safety code or inspection standard.';

const INSPECTORS = ['TECHNICIAN', 'SHIFT_LEAD', 'SUPERVISOR'] as const;
const VERIFIERS = ['SHIFT_LEAD', 'SUPERVISOR'] as const;

export const FIRE_PANEL_RESTORE_V1: PolicyVersion = PolicyVersionSchema.parse({
  schemaVersion: 1,
  policyId: 'FIRE_PANEL_RESTORE',
  policyVersion: 1,
  title: 'Fire alarm panel restoration',
  appliesToAssetTypes: ['FIRE_ALARM_PANEL'],
  transition: 'CLAIMED_RESTORED -> RECORDED_VERIFIED',
  mandatory: [
    {
      kind: 'EVIDENCE',
      code: 'BYPASS_OFF_CONFIRMATION',
      description: 'An authorized inspection after the repair claim records the zone bypass as OFF.',
      eventType: 'INSPECTION_RECORD',
      key: 'bypassStatus',
      operator: 'EQUALS',
      value: 'OFF',
      failingValues: ['ON'],
      mustBeAfter: 'REPAIR_CLAIM',
      qualifiedRoles: [...INSPECTORS],
      severity: 'BLOCKER',
    },
    {
      kind: 'EVIDENCE',
      code: 'POST_REPAIR_FUNCTIONAL_TEST',
      description: 'An authorized functional restoration test after the repair claim records PASS.',
      eventType: 'FUNCTIONAL_TEST',
      key: 'testResult',
      operator: 'EQUALS',
      value: 'PASS',
      failingValues: ['FAIL'],
      mustBeAfter: 'REPAIR_CLAIM',
      qualifiedRoles: [...INSPECTORS],
      severity: 'BLOCKER',
    },
    {
      kind: 'NO_OPEN_FAULT_REPORT',
      code: 'NO_UNRESOLVED_FAULT_REPORT',
      description: 'No confirmed fault report after the repair claim remains unresolved by later qualifying evidence.',
      severity: 'BLOCKER',
    },
  ],
  requiresHumanVerification: true,
  verifierRoles: [...VERIFIERS],
  allowOpenActionTransfer: true,
  maxAgeHours: 24,
  contemporaneousWindowMinutes: 5,
  demoPolicyNotice: DEMO_NOTICE,
});

export const GENERATOR_RUN_TEST_V1: PolicyVersion = PolicyVersionSchema.parse({
  schemaVersion: 1,
  policyId: 'GENERATOR_RUN_TEST',
  policyVersion: 1,
  title: 'Backup generator post-repair run test',
  appliesToAssetTypes: ['GENERATOR'],
  transition: 'CLAIMED_RESTORED -> RECORDED_VERIFIED',
  mandatory: [
    {
      kind: 'EVIDENCE',
      code: 'POST_REPAIR_RUN_TEST',
      description: 'An authorized documented run test after the repair claim records PASS.',
      eventType: 'FUNCTIONAL_TEST',
      key: 'testResult',
      operator: 'EQUALS',
      value: 'PASS',
      failingValues: ['FAIL'],
      mustBeAfter: 'REPAIR_CLAIM',
      qualifiedRoles: [...INSPECTORS],
      severity: 'BLOCKER',
    },
    {
      kind: 'NO_OPEN_FAULT_REPORT',
      code: 'NO_UNRESOLVED_FAULT_REPORT',
      description: 'No confirmed fault report after the repair claim remains unresolved by later qualifying evidence.',
      severity: 'BLOCKER',
    },
  ],
  requiresHumanVerification: true,
  verifierRoles: [...VERIFIERS],
  allowOpenActionTransfer: true,
  maxAgeHours: 24,
  contemporaneousWindowMinutes: 5,
  demoPolicyNotice: DEMO_NOTICE,
});

export const ACCESS_DOOR_RESTORE_V1: PolicyVersion = PolicyVersionSchema.parse({
  schemaVersion: 1,
  policyId: 'ACCESS_DOOR_RESTORE',
  policyVersion: 1,
  title: 'Access-controlled fire door restoration',
  appliesToAssetTypes: ['ACCESS_DOOR'],
  transition: 'CLAIMED_RESTORED -> RECORDED_VERIFIED',
  mandatory: [
    {
      kind: 'EVIDENCE',
      code: 'OPEN_CLOSE_FUNCTIONAL_TEST',
      description: 'An authorized functional inspection after the intervention records a successful open/close test.',
      eventType: 'FUNCTIONAL_TEST',
      key: 'testResult',
      operator: 'EQUALS',
      value: 'PASS',
      failingValues: ['FAIL'],
      mustBeAfter: 'REPAIR_CLAIM',
      qualifiedRoles: [...INSPECTORS],
      severity: 'BLOCKER',
    },
    {
      kind: 'NO_OPEN_FAULT_REPORT',
      code: 'NO_UNRESOLVED_FAULT_REPORT',
      description: 'No confirmed fault report after the repair claim remains unresolved by later qualifying evidence.',
      severity: 'BLOCKER',
    },
  ],
  requiresHumanVerification: true,
  verifierRoles: [...VERIFIERS],
  allowOpenActionTransfer: true,
  maxAgeHours: 24,
  contemporaneousWindowMinutes: 5,
  demoPolicyNotice: DEMO_NOTICE,
});

export const DEMO_POLICIES: readonly PolicyVersion[] = [
  FIRE_PANEL_RESTORE_V1,
  GENERATOR_RUN_TEST_V1,
  ACCESS_DOOR_RESTORE_V1,
];

export const policyDocId = (policyId: string, version: number) => `${policyId}_v${version}`;

export function demoPolicyFor(assetType: AssetType): PolicyVersion {
  const p = DEMO_POLICIES.find((x) => x.appliesToAssetTypes.includes(assetType));
  if (!p) throw new Error(`no demo policy for ${assetType}`);
  return p;
}

/**
 * Structured fields an asset's policy accepts, keyed by source type. Used by ingestion
 * to reject privileged fields that the asset class does not recognise (TRD §8.1).
 */
export function allowedStructuredKeys(policy: PolicyVersion): Record<'INSPECTION_RECORD' | 'FUNCTIONAL_TEST', Set<string>> {
  const out = { INSPECTION_RECORD: new Set<string>(), FUNCTIONAL_TEST: new Set<string>() };
  for (const req of policy.mandatory) {
    if (req.kind === 'EVIDENCE') out[req.eventType].add(req.key);
  }
  // Descriptive metadata is accepted on any privileged record type.
  for (const k of ['procedureId', 'testedComponent']) {
    out.INSPECTION_RECORD.add(k);
    out.FUNCTIONAL_TEST.add(k);
  }
  return out;
}

/** Roles that may submit a privileged structured record of the given type for this policy. */
export function qualifiedRolesFor(policy: PolicyVersion, eventType: 'INSPECTION_RECORD' | 'FUNCTIONAL_TEST'): Set<string> {
  const roles = new Set<string>();
  for (const req of policy.mandatory) {
    if (req.kind === 'EVIDENCE' && req.eventType === eventType) req.qualifiedRoles.forEach((r) => roles.add(r));
  }
  return roles;
}
