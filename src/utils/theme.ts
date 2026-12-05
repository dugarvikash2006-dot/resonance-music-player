export const DEFAULT_ACCENT_RGB = '161 161 170';

function clampByte(n: number): number {
  return Math.min(255, Math.max(0, Math.round(n)));
}

/**
 * Picks a subtle, dark-mode-safe RGB triplet from sampled RGBA pixels.
 * Prefers saturated pixels and lifts dark colors so highlights remain legible on zinc-950.
 */
export function pickAccentRgbFromPixels(rgba: Uint8ClampedArray): string | null {
  if (rgba.length < 4) return null;

  let satR = 0;
  let satG = 0;
  let satB = 0;
  let satWeight = 0;

  let avgR = 0;
  let avgG = 0;
  let avgB = 0;
  let avgCount = 0;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a < 128) continue;

    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];

    avgR += r;
    avgG += g;
    avgB += b;
    avgCount += 1;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const chroma = (max - min) / 255;

    if (chroma > 0.14 && luma > 0.12 && luma < 0.88) {
      const weight = chroma * (1 - Math.abs(luma - 0.5));
      satR += r * weight;
      satG += g * weight;
      satB += b * weight;
      satWeight += weight;
    }
  }

  if (avgCount === 0) return null;

  let r = satWeight > 0 ? satR / satWeight : avgR / avgCount;
  let g = satWeight > 0 ? satG / satWeight : avgG / avgCount;
  let b = satWeight > 0 ? satB / satWeight : avgB / avgCount;

  // Lift overly dark accents toward white for readability on #09090b
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (luma < 115) {
    const t = (115 - luma) / (255 - luma);
    r += (255 - r) * t;
    g += (255 - g) * t;
    b += (255 - b) * t;
  }

  return `${clampByte(r)} ${clampByte(g)} ${clampByte(b)}`;
}

export async function extractAccentRgbFromBlob(blob: Blob): Promise<string | null> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode cover image'));
      el.src = url;
    });

    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    return pickAccentRgbFromPixels(data);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function applyAccentRgb(rgb: string | null): void {
  document.documentElement.style.setProperty('--accent-rgb', rgb ?? DEFAULT_ACCENT_RGB);
}
