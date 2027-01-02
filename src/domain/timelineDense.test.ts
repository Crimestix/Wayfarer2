import { describe, expect, it } from 'vitest';
import { at, CAL } from './__fixtures__/timelineWorld';
import { msLimit } from './testLimit';
import { clusterView, CLUSTER_WIDTH, packDense, rowWindow, sampled, scaleOf, type DenseEntry } from './timelineDense';
import { atPlaces, findIndex, findItems, timelinePlaces } from './timelineFind';
import { newItem, packRows, panView } from './timelineTab';
import { calendarMonth, itemDays } from './timelineViews';

let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('Zeilen vergeben', () => {
  /** Die frühere Rechnung: Zeile für Zeile durchgehen. */
  const plain = (spans: { id: string; a: number; b: number }[]) => {
    const rows: number[] = [];
    const out = new Map<string, number>();
    for (const s of [...spans].sort((x, y) => x.a - y.a || y.b - x.b)) {
      let row = rows.findIndex((end) => end <= s.a);
      if (row < 0) row = rows.length;
      rows[row] = Math.max(s.b, s.a);
      out.set(s.id, row);
    }
    return out;
  };

  it('ergibt dieselben Zeilen wie das Durchgehen aller Zeilen', () => {
    for (let n = 0; n < 60; n++) {
      const spans = Array.from({ length: n * 3 }, (_, i) => {
        const a = Math.floor(rnd() * 400);
        return { id: `s${i}`, a, b: a + Math.floor(rnd() * 90) };
      });
      expect([...packRows(spans)]).toEqual([...plain(spans)]);
    }
  });

  it('ist mit 20.000 überlappenden Abschnitten schnell', () => {
    const spans = Array.from({ length: 20000 }, (_, i) => ({ id: `s${i}`, a: i / 100, b: i / 100 + 150 }));
    const t = performance.now();
    expect(packRows(spans).size).toBe(20000);
    expect(performance.now() - t).toBeLessThan(msLimit(400));
  });

  it('Kalender: Leisten einer Woche überlappen nie, nichts fehlt', () => {
    const items = Array.from({ length: 300 }, (_, i) => {
      const start = at(600, 1, 1) + Math.floor(rnd() * 90) * 1440;
      return { id: `i${i}`, title: `T${i}`, start, end: rnd() < 0.5 ? null : start + Math.floor(rnd() * 14) * 1440 };
    });
    const weeks = calendarMonth(CAL, 1100, 1, items);
    for (const w of weeks) {
      const first = w.days[0]?.dayIndex ?? 0;
      const last = w.days[w.days.length - 1]?.dayIndex ?? 0;
      expect(w.segments.length).toBe(items.filter((i) => itemDays(i).last >= first && itemDays(i).first <= last).length);
      const cells = w.segments.flatMap((s) => Array.from({ length: s.to - s.from + 1 }, (_, k) => `${s.row}:${s.from + k}`));
      expect(new Set(cells).size).toBe(cells.length);
      expect(Math.max(-1, ...w.segments.map((s) => s.row)) + 1).toBe(w.rows);
    }
  });
});

describe('Dichte Gruppen', () => {
  const many = (n: number, step: number): DenseEntry[] => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, a: i * step, b: i * step + 150, start: i }));

  it('bleibt bei der Zeilenzahl und verliert nichts', () => {
    const { rows, clusters } = packDense(many(5000, 0.2), 8);
    expect(Math.max(...rows.values())).toBe(7);
    expect(rows.size + clusters.reduce((n, c) => n + c.ids.length, 0)).toBe(5000);
    for (let i = 1; i < clusters.length; i++) expect((clusters[i]?.a ?? 0) - (clusters[i - 1]?.a ?? 0)).toBeGreaterThanOrEqual(CLUSTER_WIDTH);
  });

  it('fasst nichts zusammen, wenn alles Platz hat', () => {
    expect(packDense(many(200, 40), 8).clusters).toEqual([]);
  });

  it('das Gewählte hat immer eine Zeile, ohne etwas zu überdecken', () => {
    const all = many(400, 2);
    const hidden = packDense(all, 8).clusters[1]?.ids[3] as string;
    const { rows, clusters } = packDense(all, 8, hidden);
    expect(rows.get(hidden)).toBe(7);
    expect(clusters.some((c) => c.ids.includes(hidden))).toBe(false);
    const pin = all.find((e) => e.id === hidden) as DenseEntry;
    expect(all.filter((e) => e !== pin && rows.get(e.id) === 7 && e.a < pin.b && e.b > pin.a)).toEqual([]);
    // Was schon zu sehen ist, springt beim Wählen nicht.
    expect([...packDense(all, 8, 'e0').rows]).toEqual([...packDense(all, 8).rows]);
  });

  it('ein Klick zoomt immer hinein; Gleichzeitiges lässt sich nicht auseinanderziehen', () => {
    const view = { from: 0, to: 1e7 };
    const next = clusterView({ from: 2e6, to: 3e6 }, view) as { from: number; to: number };
    expect(next.from).toBeLessThan(2e6);
    expect(next.to).toBeGreaterThan(3e6);
    expect(next.to - next.from).toBeLessThanOrEqual(5e6);
    expect(clusterView({ from: 2e6, to: 2e6 }, view)).toBeNull();
  });

  it('der Maßstab bleibt beim Verschieben gleich', () => {
    let v = { from: -2.1e9, to: 7.3e8 };
    const s = scaleOf(v, 1116);
    for (let i = 0; i < 200; i++) v = panView(v, 0.0137);
    expect(scaleOf(v, 1116)).toBe(s);
  });

  it('Ausschnitt einer langen Liste', () => {
    expect(rowWindow(5000, 168, 0, 600)).toEqual({ from: 0, to: 10 });
    expect(rowWindow(5000, 168, 168 * 4998, 600)).toEqual({ from: 4992, to: 5000 });
    expect(rowWindow(3, 168, 99999, 600)).toEqual({ from: 2, to: 3 });
    expect(rowWindow(0, 168, 0, 600)).toEqual({ from: 0, to: 0 });
    expect(sampled(3, 40)).toEqual([0, 1, 2]);
    expect(sampled(5000, 40)).toHaveLength(40);
    expect(sampled(5000, 40)[39]).toBe(4999);
  });
});

describe('Finden und Orte', () => {
  const items = [
    newItem('c', at(1204), { title: 'Fall der Nordfeste', place: 'Nordfeld', precision: 'year' }),
    newItem('a', at(-340), { title: 'Die Nordfeste entsteht', place: 'nordfeld ', precision: 'year' }),
    newItem('b', at(12), { title: 'Großer Markt', place: 'Küste', precision: 'year' }),
    newItem('z', at(-900), { title: 'Zeitalter der Glut', end: at(900), era: true, precision: 'year' }),
  ];
  const index = findIndex(CAL, items, (i) => i.title);
  const ids = (q: string) => findItems(index, q).map((e) => e.item.id);

  it('findet Titel, Ort und Jahr; Titel zuerst', () => {
    expect(ids('nordfeste')).toEqual(['a', 'c']);
    expect(ids('fall')).toEqual(['c']);
    expect(ids('nordfeld')).toEqual(['a', 'c']);
    expect(ids('1204')).toEqual(['c']);
    expect(ids('-340')).toEqual(['a']);
    expect(ids('grosser kuste')).toEqual(['b']);
    expect(ids('  ')).toEqual([]);
    expect(ids('gibt es nicht')).toEqual([]);
  });

  it('zählt Orte und filtert; Zeitalter bleiben als Hintergrund', () => {
    expect(timelinePlaces(items)).toEqual([{ key: 'kuste', name: 'Küste', count: 1 }, { key: 'nordfeld', name: 'Nordfeld', count: 2 }]);
    const only = new Set(['nordfeld']);
    expect(atPlaces(items, only).map((i) => i.id)).toEqual(['c', 'a', 'z']);
    expect(atPlaces(items, only, false).map((i) => i.id)).toEqual(['c', 'a']);
    expect(atPlaces(items, new Set())).toBe(items);
  });
});
