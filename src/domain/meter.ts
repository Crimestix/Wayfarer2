import type { MeterStyle } from './types';

export const METER_STYLES: { style: MeterStyle; label: string }[] = [
  { style: 'bar', label: 'Balken' },
  { style: 'circle', label: 'Kreis' },
  { style: 'half', label: 'Halbkreis' },
  { style: 'gauge', label: 'Anzeige' },
  { style: 'rating', label: 'Bewertung' },
  { style: 'pips', label: 'Marken' },
];

/** Größter sinnvoller Höchstwert für Bewertung und Marken (Anzahl Symbole). */
export const MAX_SYMBOLS = 20;

export function clampMeter(value: number, max: number, style: MeterStyle): { value: number; max: number } {
  let m = Number.isFinite(max) && max > 0 ? max : 1;
  if (style === 'rating' || style === 'pips') m = Math.min(MAX_SYMBOLS, Math.max(1, Math.round(m)));
  let v = Number.isFinite(value) ? value : 0;
  v = Math.min(m, Math.max(0, v));
  if (style === 'rating' || style === 'pips') v = Math.round(v);
  return { value: v, max: m };
}

export function fraction(value: number, max: number): number {
  if (!(max > 0) || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value / max));
}

/** Punkt auf einem Kreis; Winkel in Grad, 0° = oben, im Uhrzeigersinn. */
export function polar(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

const fmt = (n: number) => Math.round(n * 1000) / 1000;

/** SVG-Pfad eines Kreisbogens von `fromDeg` nach `toDeg` (im Uhrzeigersinn). */
export function arcPath(cx: number, cy: number, r: number, fromDeg: number, toDeg: number): string {
  const sweep = toDeg - fromDeg;
  if (sweep <= 0) return '';
  if (sweep >= 360) {
    // Voller Kreis: zwei Halbbögen, da ein einzelner Bogen mit gleichem Start und Ziel nichts zeichnet.
    const a = polar(cx, cy, r, fromDeg);
    const b = polar(cx, cy, r, fromDeg + 180);
    return `M ${fmt(a.x)} ${fmt(a.y)} A ${r} ${r} 0 1 1 ${fmt(b.x)} ${fmt(b.y)} A ${r} ${r} 0 1 1 ${fmt(a.x)} ${fmt(a.y)}`;
  }
  const s = polar(cx, cy, r, fromDeg);
  const e = polar(cx, cy, r, toDeg);
  const large = sweep > 180 ? 1 : 0;
  return `M ${fmt(s.x)} ${fmt(s.y)} A ${r} ${r} 0 ${large} 1 ${fmt(e.x)} ${fmt(e.y)}`;
}

/** SVG-Pfad eines Tortenstücks von `fromDeg` nach `toDeg` (im Uhrzeigersinn) – ein Feld einer Uhr. */
export function wedgePath(cx: number, cy: number, r: number, fromDeg: number, toDeg: number): string {
  const sweep = toDeg - fromDeg;
  if (sweep <= 0) return '';
  if (sweep >= 360) return `${arcPath(cx, cy, r, fromDeg, toDeg)} Z`;
  const s = polar(cx, cy, r, fromDeg);
  const e = polar(cx, cy, r, toDeg);
  return `M ${cx} ${cy} L ${fmt(s.x)} ${fmt(s.y)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${fmt(e.x)} ${fmt(e.y)} Z`;
}

/** Winkelbereich je Form: Kreis 360°, Halbkreis 180°, Anzeige 270°. */
export function sweepOf(style: MeterStyle): { from: number; to: number } {
  switch (style) {
    case 'half':
      return { from: -90, to: 90 };
    case 'gauge':
      return { from: -135, to: 135 };
    default:
      return { from: 0, to: 360 };
  }
}

/** Neuer Wert beim Klick auf das n-te Symbol (1-basiert): erneuter Klick auf das letzte setzt eins zurück. */
export function symbolClick(current: number, n: number): number {
  return current === n ? n - 1 : n;
}

export function formatNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
}
