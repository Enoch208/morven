import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { attachmentDocPath, LIMITS } from '@morven/domain';
import { firestoreAttachmentLookup, sniffImageType } from '../../functions/src/services/ingest';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);

function fakeDb(docs: Record<string, Record<string, unknown>>): Firestore {
  return {
    doc: (p: string) => ({
      get: async () => ({ exists: p in docs, get: (k: string) => docs[p]?.[k] }),
    }),
  } as unknown as Firestore;
}

describe('Spark-plan attachments (Firestore documents)', () => {
  it('maps logical evidence paths to attachment documents', () => {
    expect(attachmentDocPath('orgs/org_alpha/evidence/client_evt_1/img_1.jpg')).toBe('orgs/org_alpha/evidence/client_evt_1/files/img_1.jpg');
    expect(attachmentDocPath('orgs/org_alpha/evidence/client_evt_1/../x.jpg')).toBeNull();
    expect(LIMITS.attachmentBytesMax).toBeLessThan(1024 * 1024); // Firestore document limit
  });

  it('sniffs JPEG and PNG magic bytes only', () => {
    expect(sniffImageType(JPEG)).toBe('image/jpeg');
    expect(sniffImageType(PNG)).toBe('image/png');
    expect(sniffImageType(new TextEncoder().encode('<html>'))).toBeNull();
  });

  it('reports server-observed size, MD5, author and a type confirmed by the bytes', async () => {
    const path = 'orgs/org_alpha/evidence/client_evt_1/img_1.jpg';
    const doc = 'orgs/org_alpha/evidence/client_evt_1/files/img_1.jpg';
    const bytesLike = { toUint8Array: () => JPEG };
    const meta = await firestoreAttachmentLookup(fakeDb({ [doc]: { authorUid: 'tech_a', contentType: 'image/jpeg', data: bytesLike } }))(path);
    expect(meta).toEqual({ contentType: 'image/jpeg', size: JPEG.length, md5Hash: expect.any(String), authorUid: 'tech_a' });
    // Declared JPEG but PNG/HTML bytes: never reported as the declared type.
    const png = await firestoreAttachmentLookup(fakeDb({ [doc]: { authorUid: 'tech_a', contentType: 'image/jpeg', data: PNG } }))(path);
    expect(png?.contentType).toBe('application/octet-stream');
    expect(await firestoreAttachmentLookup(fakeDb({}))(path)).toBeNull();
    expect(await firestoreAttachmentLookup(fakeDb({}))('not/a/path.jpg')).toBeNull();
  });
});
