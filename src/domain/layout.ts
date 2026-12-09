/** Breite der linken Leiste in Pixeln. */
export const LEFT_WIDTH = { default: 268, min: 200, max: 560 } as const;

/** Hält die Breite in sinnvollen Grenzen; die Seite in der Mitte behält immer mindestens `minCenter`. */
export function clampLeftWidth(width: number, windowWidth = Infinity, minCenter = 480): number {
  if (!Number.isFinite(width)) return LEFT_WIDTH.default;
  const max = Math.max(LEFT_WIDTH.min, Math.min(LEFT_WIDTH.max, windowWidth - minCenter));
  return Math.round(Math.min(max, Math.max(LEFT_WIDTH.min, width)));
}
