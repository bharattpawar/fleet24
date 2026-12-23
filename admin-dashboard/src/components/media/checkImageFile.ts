import { IMAGE_RULES } from '@/lib/api/media';

export interface ImageSlot { width: number; height: number; hint: string }

/** Best upload size for the places that show a photo in the apps. */
export const IMAGE_SLOTS = {
  banner: { width: 1080, height: 540, hint: '1080 × 540' },
  dish: { width: 800, height: 800, hint: '800 × 800' },
  cover: { width: 1200, height: 570, hint: '1200 × 570' },
} satisfies Record<string, ImageSlot>;

/** The backend stores pictures as uploaded, so a heavy file is a slow page on a phone. */
export const HEAVY_IMAGE_BYTES = 500 * 1024;

function readDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { reject(new Error('This file could not be read as an image.')); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

/** Checks a file before uploading: an error stops the upload, warnings do not. */
export async function checkImageFile(file: File, aspect?: ImageSlot) {
  if (!(IMAGE_RULES.types as readonly string[]).includes(file.type)) return { error: 'Use a PNG, JPEG or WebP image.' };
  if (file.size > IMAGE_RULES.maxBytes) return { error: `This file is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit is 3 MB.` };
  let size: { width: number; height: number };
  try {
    size = await readDimensions(file);
  } catch (err) {
    return { error: (err as Error).message };
  }
  if (size.width < IMAGE_RULES.minSide || size.height < IMAGE_RULES.minSide) return { error: `Image is only ${size.width}×${size.height}px.` };
  if (size.width > IMAGE_RULES.maxSide || size.height > IMAGE_RULES.maxSide) return { error: `Image is ${size.width}×${size.height}px; keep each side at 4096px or less.` };
  const warnings: string[] = [];
  if (aspect) {
    const want = aspect.width / aspect.height;
    const got = size.width / size.height;
    if (Math.abs(got - want) / want > 0.25) warnings.push(`This image is ${size.width}×${size.height}; this slot looks best around ${aspect.hint}. It will not fit the space well.`);
  }
  if (file.size > HEAVY_IMAGE_BYTES) warnings.push(`This file is ${Math.round(file.size / 1024)} KB. Keep it under 500 KB so it loads fast on phones.`);
  return { size, warnings };
}
