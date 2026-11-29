import type { AssetState, EvidenceEvent, Handover, HandoverAction, VerificationRecord } from '@morven/domain';
import type { DemoRole } from './api';

/**
 * The guided demo (TRD §16, condensed for first-time visitors). Each step says what to do, why it
 * matters, which role does it and where; completion is detected from the visitor's own demo data,
 * never assumed. Capture links pre-fill the form with the canonical evidence.
 */
export type GuideState = {
  seenProblem: boolean;
  facpState: AssetState | null;
  facpEvents: EvidenceEvent[];
  handovers: Handover[];
  latestActions: HandoverAction[];
  verifications: VerificationRecord[];
};

export type GuideStep = {
  id: number;
  title: string;
  why: string;
  how: string;
  role: DemoRole;
  href: string;
  cta: string;
  done: (s: GuideState) => boolean;
};

const capture = (p: Record<string, string>) => `/capture/?${new URLSearchParams({ asset: 'FACP-02', ...p }).toString()}`;
const hasField = (s: GuideState, key: 'bypassStatus' | 'testResult', value: string) => s.facpEvents.some((e) => e.structuredFields?.[key] === value);

export const GUIDE_STEPS: GuideStep[] = [
  {
    id: 1, role: 'TECHNICIAN', title: 'See the problem',
    why: 'At 16:12 a technician wrote “fault cleared”. Six minutes later an inspection found the zone bypass still ON. MORVEN won’t let FACP-02 count as fixed.',
    how: 'Open FACP-02 and read the dark conflict panel: it links both records.',
    href: '/assets/FACP-02/', cta: 'Open FACP-02',
    done: (s) => s.seenProblem,
  },
  {
    id: 2, role: 'SHIFT_LEAD', title: 'Hand the open work to the next shift',
    why: 'Work continues across shifts. The incoming lead takes named responsibility, which is recorded as “open work accepted”, never as fixed.',
    how: 'Press Start handover, then Assign owner (you), tick “I accept responsibility” and press Acknowledge.',
    href: '/handovers/', cta: 'Open handovers',
    done: (s) => s.latestActions.some((a) => a.state === 'ACKNOWLEDGED') || s.handovers.some((h) => h.status === 'ACKNOWLEDGED_WITH_OPEN_ACTIONS'),
  },
  {
    id: 3, role: 'TECHNICIAN', title: 'Record the fix: bypass OFF',
    why: 'Only a structured inspection after the claim can satisfy “bypass OFF”. A note saying “done” never can.',
    how: 'The form is filled in for you (16:30, bypass OFF). Press Submit evidence.',
    href: capture({ type: 'INSPECTION_RECORD', bypass: 'OFF', observed: '2026-11-22 16:30', text: 'Zone 3 bypass switched OFF at the panel; zone back in service.' }), cta: 'Fill in the inspection',
    done: (s) => hasField(s, 'bypassStatus', 'OFF'),
  },
  {
    id: 4, role: 'TECHNICIAN', title: 'Record the test: PASS',
    why: 'The policy also needs a passing functional test after the claim. With both records, FACP-02 becomes eligible for verification.',
    how: 'The form is filled in for you (16:35, test PASS). Press Submit evidence.',
    href: capture({ type: 'FUNCTIONAL_TEST', test: 'PASS', observed: '2026-11-22 16:35', text: 'Zone 3 detector restoration test completed; all detectors reported.' }), cta: 'Fill in the test',
    done: (s) => hasField(s, 'testResult', 'PASS'),
  },
  {
    id: 5, role: 'SHIFT_LEAD', title: 'Verify the records',
    why: 'Software never marks equipment verified. A named shift lead confirms the records and cites them.',
    how: 'Tick the confirmation under “Record verification” and press the button.',
    href: '/assets/FACP-02/#verify', cta: 'Open verification',
    done: (s) => s.verifications.length > 0,
  },
  {
    id: 6, role: 'SUPERVISOR', title: 'Close the handover verified',
    why: 'Verified closure is only allowed when every included asset is verified against its current check.',
    how: 'Press Start handover, then Finalize in the “Close verified” card.',
    href: '/handovers/', cta: 'Open handovers',
    done: (s) => s.handovers.some((h) => h.status === 'FINALIZED'),
  },
  {
    id: 7, role: 'TECHNICIAN', title: 'Watch a new failure reopen it',
    why: 'A later failing test reopens the asset. The earlier verification stays in the record, marked superseded.',
    how: 'The form is filled in for you (16:40, test FAIL). Press Submit evidence, then open FACP-02.',
    href: capture({ type: 'FUNCTIONAL_TEST', test: 'FAIL', observed: '2026-11-22 16:40', text: 'Zone 3 detector re-test failed on two detectors.' }), cta: 'Fill in the failed test',
    done: (s) => hasField(s, 'testResult', 'FAIL') && hasField(s, 'testResult', 'PASS'),
  },
];

export const GUIDE_SEEN_KEY = 'morven.guide.seenProblem';
export const GUIDE_OPEN_KEY = 'morven.guide.open';
