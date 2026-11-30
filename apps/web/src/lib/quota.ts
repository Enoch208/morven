/**
 * Photo upload limits enforced by the Firestore rules (firebase/firestore.rules, upload quota):
 * every evidence file is written in one batch with the uploader's counter
 * orgs/{orgId}/uploadQuota/{uid} = {count: previous + 1, lastFile: "{clientEventId}/{fileName}"}.
 * Demo orgs: 12 files of ≤ 200 KiB per member. Other orgs: 50 files of ≤ 900 KiB.
 */
export type PhotoLimits = { maxBytes: number; maxFiles: number };
export const photoLimits = (demo: boolean): PhotoLimits =>
  demo ? { maxBytes: 200 * 1024, maxFiles: 12 } : { maxBytes: 900 * 1024, maxFiles: 50 };
export const quotaPath = (orgId: string, uid: string) => `orgs/${orgId}/uploadQuota/${uid}`;
export const kib = (bytes: number) => `${Math.round(bytes / 1024)} KiB`;
