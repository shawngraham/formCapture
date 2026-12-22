import type { PageSize, Rect } from '../types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Convert a pixel rectangle to fractions of the page. Result is clamped to 0..1 and ordered. */
export function normalizeRect(px: Rect, size: PageSize): Rect {
  const l = Math.min(px.left, px.right);
  const r = Math.max(px.left, px.right);
  const t = Math.min(px.top, px.bottom);
  const b = Math.max(px.top, px.bottom);
  return {
    left: clamp(l / size.width, 0, 1),
    top: clamp(t / size.height, 0, 1),
    right: clamp(r / size.width, 0, 1),
    bottom: clamp(b / size.height, 0, 1),
  };
}

/**
 * Convert a normalized rectangle to whole-pixel coordinates for a page of the given size.
 * lassoElements rejects rectangles outside the page, so the result is clamped to
 * [0, width] x [0, height] (right/bottom may equal the page size). Always at least 1px wide/high.
 */
export function denormalizeRect(norm: Rect, size: PageSize): Rect {
  const left = clamp(Math.round(norm.left * size.width), 0, size.width - 1);
  const top = clamp(Math.round(norm.top * size.height), 0, size.height - 1);
  const right = clamp(Math.round(norm.right * size.width), left + 1, size.width);
  const bottom = clamp(Math.round(norm.bottom * size.height), top + 1, size.height);
  return { left, top, right, bottom };
}

/** Build a normalized rectangle from two drag points given in the displayed image's own coordinates. */
export function rectFromDrag(
  a: { x: number; y: number },
  b: { x: number; y: number },
  displayed: PageSize,
): Rect {
  return normalizeRect({ left: a.x, top: a.y, right: b.x, bottom: b.y }, displayed);
}

/** True when the normalized rectangle is big enough to be a deliberate field (not a stray tap). */
export function isUsableRect(norm: Rect, displayed: PageSize, minDisplayPx = 14): boolean {
  return (
    (norm.right - norm.left) * displayed.width >= minDisplayPx &&
    (norm.bottom - norm.top) * displayed.height >= minDisplayPx
  );
}

/** Scale a normalized rectangle to the displayed image, for drawing overlays. */
export function toDisplayRect(norm: Rect, displayed: PageSize): Rect {
  return {
    left: norm.left * displayed.width,
    top: norm.top * displayed.height,
    right: norm.right * displayed.width,
    bottom: norm.bottom * displayed.height,
  };
}

/** Largest size with the page's aspect ratio that fits inside the available box. */
export function fitPage(page: PageSize, availW: number, availH: number): PageSize {
  const scale = Math.min(availW / page.width, availH / page.height);
  return { width: Math.floor(page.width * scale), height: Math.floor(page.height * scale) };
}
