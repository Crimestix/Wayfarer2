import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  clampEntries,
  clampStamp,
  compareStamp,
  entriesSince,
  FUTURE_LIMIT_MS,
  isCharPath,
  jsonBytes,
  mergeEntries,
  P,
  parseCharPath,
  removeItemEntries,
  reviveCharDoc,
  reviveEntries,
  stampClock,
  stampsOf,
  utf8Bytes,
  viewOf,
  type CharEntries,
  type Entry,
  type Json,
  type Stamp,
} from './charDoc';

const st = (at: number, by = 'a', n = 0): Stamp => ({ at, n, by });
const en = (v: Json, at: number, by = 'a', n = 0): Entry => ({ v, s: st(at, by, n) });

/** Feste Zufallsfolge (mulberry32), damit jeder Lauf dieselben Fälle prüft. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomEntries(r: () => number): CharEntries {
  const paths = ['name', 'notes', 'v/str', 'v/hp', 'inv/a1/name', 'st/temp'];
  const values: Json[] = [null, 'Rabe', 'Fuchs', 3, 7, { cur: 4, max: 9 }, true];
  const by = ['a', 'b', 'sl'];
  const out: CharEntries = {};
  for (const p of paths) {
    if (r() < 0.4) continue;
    out[p] = { v: values[Math.floor(r() * values.length)] ?? null, s: st(Math.floor(r() * 5), by[Math.floor(r() * by.length)] ?? 'a', Math.floor(r() * 2)) };
  }
  return out;
}

const canon = (e: CharEntries) => canonicalJson(e as unknown as Json);

describe('Stempel', () => {
  it('ordnet nach Zeit, dann Zähler, dann Gerät', () => {
    expect(compareStamp(st(1), st(2))).toBeLessThan(0);
    expect(compareStamp(st(2, 'a', 0), st(2, 'a', 1))).toBeLessThan(0);
    expect(compareStamp(st(2, 'b'), st(2, 'a'))).toBeGreaterThan(0);
    expect(compareStamp(st(2), st(2))).toBe(0);
  });

  it('die Uhr steigt streng, auch wenn die Gerätezeit zurückspringt', () => {
    let t = 1000;
    const clock = stampClock('geraet1', 50, () => t);
    const a = clock();
    const b = clock();
    t = 900;
    const c = clock();
    t = 2000;
    const d = clock();
    expect(a).toEqual({ at: 1050, n: 0, by: 'geraet1' });
    expect(compareStamp(b, a)).toBeGreaterThan(0);
    expect(compareStamp(c, b)).toBeGreaterThan(0);
    expect(d).toEqual({ at: 2050, n: 0, by: 'geraet1' });
  });

  it('nach dem Ansehen eines späteren Stempels gewinnt die eigene Änderung', () => {
    const clock = stampClock('geraet1', 0, () => 10);
    const seen = st(500, 'zzz', 3);
    clock.observe(seen);
    expect(compareStamp(clock(), seen)).toBeGreaterThan(0);
  });

  it('kürzt Stempel aus der Zukunft auf fünf Minuten', () => {
    const now = 1_000_000;
    expect(clampStamp(st(now + 10 * 60_000), now).at).toBe(now + FUTURE_LIMIT_MS);
    const ok = st(now + 1000);
    expect(clampStamp(ok, now)).toBe(ok);
    expect(clampStamp({ at: Number.NaN, n: 0, by: 'a' }, now).at).toBe(now);
    const e = clampEntries({ name: en('X', now + 3_600_000), notes: en('Y', 5) }, now);
    expect(e['name']?.s.at).toBe(now + FUTURE_LIMIT_MS);
    expect(e['notes']?.s.at).toBe(5);
  });
});

describe('Verschmelzen', () => {
  it('der spätere Stempel gewinnt – auch wenn er früher eintrifft', () => {
    const early = { 'v/str': en(12, 1) };
    const late = { 'v/str': en(16, 2) };
    expect(mergeEntries(late, early).merged['v/str']?.v).toBe(16);
    expect(mergeEntries(early, late).merged['v/str']?.v).toBe(16);
  });

  it('verschiedene Felder bleiben beide erhalten', () => {
    const { merged } = mergeEntries({ 'v/str': en(12, 5, 'sl') }, { 'v/dex': en(14, 4, 'a') });
    expect(Object.keys(merged).sort()).toEqual(['v/dex', 'v/str']);
  });

  it('meldet genau das Verdrängte', () => {
    const local = { 'v/str': en(12, 1, 'sl'), name: en('Rabe', 3), notes: en('gleich', 1) };
    const remote = { 'v/str': en(16, 2, 'a'), name: en('Fuchs', 2), notes: en('gleich', 2), 'v/dex': en(9, 1) };
    const { merged, lost, changed } = mergeEntries(local, remote);
    expect(lost).toEqual([
      { path: 'v/str', v: 12, s: st(1, 'sl'), replacedAt: 2 },
      { path: 'name', v: 'Fuchs', s: st(2), replacedAt: 3 },
    ]);
    expect(changed).toEqual(['notes', 'v/dex', 'v/str']);
    expect(merged['name']?.v).toBe('Rabe');
  });

  it('Grabsteine wirken und sind selbst kein Verlust', () => {
    const value = { 'inv/x/name': en('Seil', 1) };
    const grave = { 'inv/x/name': en(null, 2) };
    const a = mergeEntries(value, grave);
    expect(a.merged['inv/x/name']?.v).toBeNull();
    expect(a.lost).toEqual([{ path: 'inv/x/name', v: 'Seil', s: st(1), replacedAt: 2 }]);
    // Ein älterer Wert holt Gelöschtes nicht zurück; ein verdrängter Grabstein fehlt im Verlust.
    expect(mergeEntries(grave, value).merged['inv/x/name']?.v).toBeNull();
    const back = mergeEntries(grave, { 'inv/x/name': en('Seil', 3) });
    expect(back.merged['inv/x/name']?.v).toBe('Seil');
    expect(back.lost).toEqual([]);
  });

  it('ist kommutativ, assoziativ und idempotent (Zufallsfolgen mit festem Seed)', () => {
    const r = rng(20261216);
    for (let i = 0; i < 400; i++) {
      const a = randomEntries(r);
      const b = randomEntries(r);
      const c = randomEntries(r);
      const m = (x: CharEntries, y: CharEntries) => mergeEntries(x, y).merged;
      expect(canon(m(a, b))).toBe(canon(m(b, a)));
      expect(canon(m(m(a, b), c))).toBe(canon(m(a, m(b, c))));
      expect(canon(m(a, a))).toBe(canon(a));
      expect(canon(m(m(a, b), b))).toBe(canon(m(a, b)));
      // Zweimal dasselbe anwenden ändert beim zweiten Mal nichts mehr.
      expect(mergeEntries(m(a, b), b).changed).toEqual([]);
    }
  });

  it('gleicher Stempel, anderer Wert: unabhängig von der Reihenfolge', () => {
    const a = { name: en('A', 1) };
    const b = { name: en('B', 1) };
    expect(mergeEntries(a, b).merged['name']?.v).toBe(mergeEntries(b, a).merged['name']?.v);
  });
});

describe('Ausgang und Bestätigung', () => {
  it('liefert nur, was später ist als bestätigt', () => {
    const e = { name: en('Rabe', 5), notes: en('x', 2), 'v/str': en(3, 9) };
    const acked = { name: st(5), 'v/str': st(4) };
    expect(Object.keys(entriesSince(e, acked)).sort()).toEqual(['notes', 'v/str']);
    expect(entriesSince(e, stampsOf(e))).toEqual({});
  });
});

describe('Pfade und Ansicht', () => {
  it('baut und liest die Pfade', () => {
    expect(P.value('srd521-f-hp')).toBe('v/srd521-f-hp');
    expect(P.item('a1', 'qty')).toBe('inv/a1/qty');
    expect(P.state('tempHp')).toBe('st/tempHp');
    expect(parseCharPath('v/srd521-f-hp')).toEqual({ kind: 'value', field: 'srd521-f-hp' });
    expect(parseCharPath('inv/a1/eq')).toEqual({ kind: 'item', item: 'a1', key: 'eq' });
    expect(parseCharPath('inv/a1/boese')).toBeNull();
    expect(parseCharPath('lvl/1')).toBeNull();
    expect(isCharPath('lvl/1')).toBe(true);
    expect(isCharPath('../x')).toBe(false);
    expect(isCharPath('Name')).toBe(false);
    // Steht an jedem Objekt schon da; der Dienst stürzte darüber.
    expect(isCharPath('constructor')).toBe(false);
    expect(mergeEntries({}, { constructor: { v: 1, s: { at: 1, n: 0, by: 'x' } } } as unknown as CharEntries).changed).toEqual(['constructor']);
  });

  it('zeigt Name, Bild, Notizen, Werte, Inventar und Laufendes – Unbekanntes wird übergangen', () => {
    const e: CharEntries = {
      name: en('Wren Ascher', 1),
      img: en('a'.repeat(64), 1),
      notes: en('Sucht ihren Bruder.', 1),
      'v/str': en(14, 1),
      'v/hp': en({ cur: 7, max: 12 }, 1),
      'v/kaputt': en({ cur: 'x' }, 1),
      'inv/b2/name': en('Seil', 3),
      'inv/a1/name': en('Dolch', 2),
      'inv/a1/qty': en(2, 2),
      'inv/a1/eq': en(true, 4),
      'inv/c3/name': en(null, 5),
      'st/tempHp': en(3, 1),
      'lvl/1': en({ cls: 'x' }, 1),
    };
    const v = viewOf(e);
    expect(v.name).toBe('Wren Ascher');
    expect(v.image).toBe('a'.repeat(64));
    expect(v.notes).toBe('Sucht ihren Bruder.');
    expect(v.values).toEqual({ str: 14, hp: { cur: 7, max: 12 } });
    expect(v.inventory.map((i) => [i.id, i.name, i.qty, i.equipped])).toEqual([
      ['a1', 'Dolch', 2, true],
      ['b2', 'Seil', 1, false],
    ]);
    expect(v.state).toEqual({ tempHp: 3 });
    expect(viewOf({})).toEqual({ name: '', image: null, notes: '', values: {}, inventory: [], state: {} });
  });

  it('Gegenstände: Behälter, eigenes Gewicht und Kosten; Unsinniges gilt nicht', () => {
    const e = {
      'inv/a1/name': en('Dolch', 1),
      'inv/a1/in': en('bp', 1),
      'inv/a1/wt': en(0.5, 1),
      'inv/a1/cost': en('2 GM', 1),
      'inv/bp/name': en('Rucksack', 1),
      'inv/bp/in': en('bp', 1),
      'inv/bp/wt': en(-3, 1),
      'inv/c3/name': en('Seil', 1),
      'inv/c3/in': en('', 1),
      'inv/c3/wt': en('schwer', 1),
      'inv/c3/box': en(true, 1),
    };
    expect(isCharPath('inv/a1/in') && isCharPath('inv/a1/wt') && isCharPath('inv/a1/cost')).toBe(true);
    const inv = viewOf(e).inventory;
    const row = (id: string) => inv.find((i) => i.id === id)!;
    expect(row('a1')).toMatchObject({ container: 'bp', weight: 0.5, cost: '2 GM' });
    expect(row('bp')).toMatchObject({ container: null, weight: null, cost: '' });
    expect(row('c3')).toMatchObject({ container: null, weight: null, box: true });
    expect(row('a1').box).toBeUndefined();
    expect(isCharPath('inv/a1/box')).toBe(true);
  });

  it('entfernt einen Gegenstand mit Grabsteinen', () => {
    const e = { 'inv/a1/name': en('Dolch', 1), 'inv/a1/qty': en(2, 1), 'inv/b2/name': en('Seil', 1) };
    const graves = removeItemEntries(e, 'a1', st(5));
    expect(Object.keys(graves).sort()).toEqual(['inv/a1/name', 'inv/a1/qty']);
    expect(viewOf(mergeEntries(e, graves).merged).inventory.map((i) => i.id)).toEqual(['b2']);
  });
});

describe('Laden und Größe', () => {
  it('nimmt nur gültige Einträge an', () => {
    const raw = { name: { v: 'X', s: { at: 1, n: 0, by: 'a' } }, '../boese': { v: 1, s: { at: 1, n: 0, by: 'a' } }, notes: { v: 'Y' }, 'v/x': { v: Infinity, s: { at: 1, n: 0, by: 'a' } } };
    expect(reviveEntries(raw)).toEqual({ name: { v: 'X', s: { at: 1, n: 0, by: 'a' } } });
    expect(reviveEntries('kaputt')).toBeNull();
    expect(reviveCharDoc({ id: 'c1', owner: 'p1', rev: 3, e: {} })).toEqual({ id: 'c1', owner: 'p1', rev: 3, e: {} });
    expect(reviveCharDoc({ id: 'c1', e: {} })).toBeNull();
  });

  it('misst in UTF-8-Bytes', () => {
    expect(utf8Bytes('abc')).toBe(3);
    expect(utf8Bytes('ä')).toBe(2);
    expect(utf8Bytes('€')).toBe(3);
    expect(utf8Bytes('🐉')).toBe(4);
    expect(jsonBytes({ a: 'ü' })).toBe(10);
  });
});
