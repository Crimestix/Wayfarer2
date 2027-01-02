/**
 * Große Zeitleisten: Gruppen mit vielen Ereignissen werden höchstens `DENSE_ROWS` Zeilen hoch, der Rest steht als
 * „+37“ darüber. Gepackt wird über die ganze Zeitleiste und nur vom Maßstab abhängig – beim Verschieben bleibt jede
 * Karte in ihrer Zeile, und gerechnet wird nur beim Zoomen. Kleine Zeitleisten laufen weiter über `laneRows`.
 */
import { comparePacked, MIN_SPAN, type TimeView } from './timelineTab';

/** Ab so vielen Ereignissen in einer Gruppe (oder in der ganzen Zeitleiste) wird zusammengefasst. */
export const DENSE_LANE = 100;
export const DENSE_TOTAL = 300;
export const DENSE_ROWS = { small: 8, large: 4 } as const;
/** Breite und Abstand eines „+37“ und die Höhe seiner Zeile. */
export const CLUSTER_WIDTH = 52;
export const CLUSTER_ROW = 28;
const CLUSTER_GAP = 6;

export const isDense = (inLane: number, total: number): boolean => inLane > DENSE_LANE || total > DENSE_TOTAL;

export interface DenseEntry {
  id: string;
  /** Belegt von a bis b, in Pixeln ab einem festen Nullpunkt (nicht ab dem linken Rand). */
  a: number;
  b: number;
  /** Beginn in Weltzeit. */
  start: number;
  rank?: number;
}

export interface DenseCluster {
  /** Kennung des ersten Ereignisses. */
  id: string;
  /** Linke Kante in denselben Pixeln wie `a`. */
  a: number;
  ids: string[];
  /** Frühester und spätester Beginn. */
  from: number;
  to: number;
}

/**
 * Früheste zuerst, jedes in die oberste freie der `maxRows` Zeilen; was keinen Platz findet, kommt in das „+n“ an seiner
 * Stelle. `pinned` (das gewählte oder gezogene Ereignis) bekommt immer eine Zeile – nötigenfalls weicht in der letzten
 * Zeile, was dort im Weg steht.
 */
export function packDense(entries: readonly DenseEntry[], maxRows: number, pinned: string | null = null): { rows: Map<string, number>; clusters: DenseCluster[] } {
  const sorted = [...entries].sort(comparePacked);
  const run = (pin: DenseEntry | null) => {
    const ends = new Array<number>(maxRows).fill(-Infinity);
    const rows = new Map<string, number>();
    const rest: DenseEntry[] = [];
    for (const e of sorted) {
      if (e === pin) {
        rows.set(e.id, maxRows - 1);
        continue;
      }
      const row = ends.findIndex((end, r) => end <= e.a && !(pin && r === maxRows - 1 && e.a < pin.b && e.b > pin.a));
      if (row < 0) rest.push(e);
      else {
        ends[row] = Math.max(e.a, e.b);
        rows.set(e.id, row);
      }
    }
    return { rows, rest };
  };
  let out = run(null);
  const lost = pinned === null ? undefined : out.rest.find((e) => e.id === pinned);
  if (lost) out = run(lost);
  const clusters: DenseCluster[] = [];
  for (const e of out.rest) {
    const last = clusters[clusters.length - 1];
    if (last && e.a < last.a + CLUSTER_WIDTH + CLUSTER_GAP) {
      last.ids.push(e.id);
      last.from = Math.min(last.from, e.start);
      last.to = Math.max(last.to, e.start);
    } else clusters.push({ id: e.id, a: e.a, ids: [e.id], from: e.start, to: e.start });
  }
  return { rows: out.rows, clusters };
}

/**
 * Ausschnitt nach einem Klick auf „+37“: seine Ereignisse füllen die Breite, mindestens wird auf die Hälfte gezoomt.
 * null, wenn Zoomen nicht hilft (alle beginnen zur selben Zeit) – dann zeigt die Ansicht sie als Liste.
 */
export function clusterView(c: Pick<DenseCluster, 'from' | 'to'>, view: TimeView): TimeView | null {
  const span = view.to - view.from;
  if (c.to <= c.from || span <= MIN_SPAN) return null;
  const next = Math.max(MIN_SPAN, Math.min(span / 2, (c.to - c.from) / 0.75));
  const mid = (c.from + c.to) / 2;
  return { from: mid - next / 2, to: mid + next / 2 };
}

/**
 * Pixel je Minute, auf neun Stellen gerundet: beim Verschieben schwankt die Spanne in den letzten Stellen, der Maßstab
 * soll dabei derselbe bleiben.
 */
export const scaleOf = (view: TimeView, width: number): number => Number((width / Math.max(1, view.to - view.from)).toPrecision(9));

/**
 * Ausschnitt einer langen Liste mit gleich hohen Zeilen: erste (einschließlich) und letzte (ausschließlich) Zeile, die
 * bei dieser Rollstellung gezeichnet wird, mit `over` Zeilen Vorrat auf beiden Seiten.
 */
export function rowWindow(count: number, pitch: number, top: number, height: number, over = 6): { from: number; to: number } {
  const from = Math.min(Math.max(0, count - 1), Math.max(0, Math.floor(top / pitch) - over));
  return { from, to: Math.min(count, Math.max(from + 1, Math.ceil((top + height) / pitch) + over)) };
}

/** Höchstens `max` gleichmäßig verteilte Plätze aus `count` – für die Striche der Mini-Übersicht. */
export function sampled(count: number, max: number): number[] {
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  return Array.from({ length: max }, (_, i) => Math.round((i * (count - 1)) / (max - 1)));
}
