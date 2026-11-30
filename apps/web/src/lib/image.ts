'use client';
import { LIMITS } from '@morven/domain';

/**
 * Compress a photo in the browser to ≤ 900 KiB (Firestore document limit on Spark). PNGs that
 * already fit are kept as PNG; everything else is re-encoded as JPEG at decreasing quality/size.
 * Re-encoding also drops EXIF (location, camera time), which is untrusted anyway (TRD §9.6).
 */
export async function compressImage(file: File, maxBytes: number = LIMITS.attachmentBytesMax): Promise<{ blob: Blob; contentType: 'image/jpeg' | 'image/png' }> {
  if (file.type !== 'image/jpeg' && file.type !== 'image/png') throw new Error('Only JPEG and PNG photos are accepted.');
  if (file.type === 'image/png' && file.size <= maxBytes) return { blob: file, contentType: 'image/png' };
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  for (let attempt = 0; attempt < 12; attempt++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const quality = Math.max(0.5, 0.86 - attempt * 0.06);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
    if (blob && blob.size <= maxBytes) return { blob, contentType: 'image/jpeg' };
    scale *= 0.8;
  }
  throw new Error(`This photo could not be compressed below ${Math.round(maxBytes / 1024)} KiB.`);
}
