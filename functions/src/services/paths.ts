import type { Firestore } from 'firebase-admin/firestore';

/** Canonical Firestore layout (TRD §7). Every path is tenant-scoped by orgId. */
export const refs = (db: Firestore) => ({
  org: (orgId: string) => db.doc(`orgs/${orgId}`),
  member: (orgId: string, uid: string) => db.doc(`orgs/${orgId}/members/${uid}`),
  members: (orgId: string) => db.collection(`orgs/${orgId}/members`),
  site: (orgId: string, siteId: string) => db.doc(`orgs/${orgId}/sites/${siteId}`),
  asset: (orgId: string, assetId: string) => db.doc(`orgs/${orgId}/assets/${assetId}`),
  checkRun: (orgId: string, assetId: string, runId: string) => db.doc(`orgs/${orgId}/assets/${assetId}/checkRuns/${runId}`),
  verification: (orgId: string, assetId: string, id: string) => db.doc(`orgs/${orgId}/assets/${assetId}/verifications/${id}`),
  verifications: (orgId: string, assetId: string) => db.collection(`orgs/${orgId}/assets/${assetId}/verifications`),
  review: (orgId: string, assetId: string, id: string) => db.doc(`orgs/${orgId}/assets/${assetId}/reviews/${id}`),
  policyVersion: (orgId: string, docId: string) => db.doc(`orgs/${orgId}/policyVersions/${docId}`),
  incoming: (orgId: string, clientEventId: string) => db.doc(`orgs/${orgId}/incomingEvents/${clientEventId}`),
  event: (orgId: string, eventId: string) => db.doc(`orgs/${orgId}/events/${eventId}`),
  events: (orgId: string) => db.collection(`orgs/${orgId}/events`),
  processing: (orgId: string, clientEventId: string) => db.doc(`orgs/${orgId}/processing/${clientEventId}`),
  handover: (orgId: string, handoverId: string) => db.doc(`orgs/${orgId}/handovers/${handoverId}`),
  action: (orgId: string, handoverId: string, actionId: string) => db.doc(`orgs/${orgId}/handovers/${handoverId}/actions/${actionId}`),
  actions: (orgId: string, handoverId: string) => db.collection(`orgs/${orgId}/handovers/${handoverId}/actions`),
  decision: (orgId: string, handoverId: string, id: string) => db.doc(`orgs/${orgId}/handovers/${handoverId}/decisions/${id}`),
  decisions: (orgId: string, handoverId: string) => db.collection(`orgs/${orgId}/handovers/${handoverId}/decisions`),
  demoSession: (orgId: string, sessionId: string) => db.doc(`orgs/${orgId}/demoSessions/${sessionId}`),
  usage: (orgId: string, key: string) => db.doc(`orgs/${orgId}/usage/${key}`),
  reviews: (orgId: string, assetId: string) => db.collection(`orgs/${orgId}/assets/${assetId}/reviews`),
  handovers: (orgId: string) => db.collection(`orgs/${orgId}/handovers`),
  system: (key: string) => db.doc(`system/${key}`),
});
