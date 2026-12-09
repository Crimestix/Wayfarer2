import { makeId } from './pages';

/**
 * Skala: benannte Stufen als Rauten, eine davon gewählt (z. B. „Haltung zur Gruppe“).
 * Farben laufen von `from` (erste Stufe) nach `to` (letzte Stufe).
 */

export interface ScaleData {
  /** Bleibt beim Kopieren aus einer Vorlage gleich – so findet das Angleichen die Skala wieder. */
  key: string;
  title: string;
  /** Namen der Stufen, von links nach rechts; leer = „Stufe n“. */
  steps: string[];
  /** Gewählte Stufe (Index) oder keine. */
  value: number | null;
  from: string;
  to: string;
}

export const SCALE_MIN_STEPS = 2;
export const SCALE_MAX_STEPS = 21;
export const SCALE_FROM = '#c0564b';
export const SCALE_TO = '#7fa863';

export function newScale(key: string = makeId()): ScaleData {
  return { key, title: '', steps: Array.from({ length: 5 }, () => ''), value: null, from: SCALE_FROM, to: SCALE_TO };
}

export const stepLabel = (steps: string[], i: number): string => steps[i]?.trim() || `Stufe ${i + 1}`;

/** Anzahl der Stufen ändern: vorhandene Namen bleiben, die Wahl rückt höchstens an den Rand. */
export function resizeScale(s: ScaleData, count: number): ScaleData {
  const n = Math.min(SCALE_MAX_STEPS, Math.max(SCALE_MIN_STEPS, Math.round(Number.isFinite(count) ? count : SCALE_MIN_STEPS)));
  const steps = Array.from({ length: n }, (_, i) => s.steps[i] ?? '');
  return { ...s, steps, value: s.value === null ? null : Math.min(n - 1, s.value) };
}

const HEX = /^#([0-9a-f]{6})$/i;

function rgb(hex: string): [number, number, number] {
  const m = HEX.exec(hex);
  const v = m ? parseInt(m[1] as string, 16) : 0x888888;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Farbe der Stufe i von n im Verlauf von `from` nach `to`. */
export function stepColor(from: string, to: string, i: number, n: number): string {
  const t = n <= 1 ? 0 : i / (n - 1);
  const a = rgb(from);
  const b = rgb(to);
  return `#${a.map((c, k) => Math.round(c + ((b[k] as number) - c) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Aus gespeicherten Daten lesen; Unbrauchbares wird zur Vorgabe. */
export function reviveScale(raw: unknown): ScaleData {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const steps = Array.isArray(r['steps']) ? r['steps'].map((x) => (typeof x === 'string' ? x : '')) : newScale().steps;
  const base: ScaleData = {
    key: typeof r['key'] === 'string' ? r['key'] : '',
    title: typeof r['title'] === 'string' ? r['title'] : '',
    steps,
    value: typeof r['value'] === 'number' && Number.isInteger(r['value']) && r['value'] >= 0 ? r['value'] : null,
    from: typeof r['from'] === 'string' && HEX.test(r['from']) ? r['from'] : SCALE_FROM,
    to: typeof r['to'] === 'string' && HEX.test(r['to']) ? r['to'] : SCALE_TO,
  };
  return resizeScale(base, steps.length);
}
