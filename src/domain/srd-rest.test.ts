import { describe, expect, it } from 'vitest';
import {
  checkSrdLinks, ownSrdIds, srdSlug, validateSrdFile,
  type SrdBackground, type SrdCategory, type SrdEntry, type SrdFeat, type SrdFile, type SrdId, type SrdRule, type SrdSpecies,
  type SrdStructure,
} from './srdFormat';

// Der echte Schnappschuss (vom Wandler scripts/srd/rest.mjs erzeugt: Regeln, Zustände, Spezies, Hintergründe, Talente)
// und alle übrigen vorhandenen Dateien.
const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => Object.entries(files).find(([path]) => path.endsWith(`/${name}.json`))?.[1];
const structure = byName('structure') as SrdStructure;
const entriesOf = <C extends SrdCategory>(c: C): SrdEntry[] => (byName(c) as SrdFile<C>).entries as SrdEntry[];

const MINE = ['rules', 'conditions', 'species', 'backgrounds', 'feats'] as const;

describe('Schnappschuss Regeln, Zustände, Spezies, Hintergründe, Talente (SRD 5.2.1, deutsch)', () => {
  it('jede Datei ist gültig', () => {
    for (const c of MINE) expect(validateSrdFile(byName(c), c)).toEqual([]);
  });

  it('Anzahlen wie im SRD 5.2.1', () => {
    const rules = entriesOf('rules') as SrdRule[];
    const kinds = (k: SrdRule['kind']) => rules.filter((r) => r.kind === k).length;
    // 10 Kapitel + 54 Abschnitte; 155 Glossarbegriffe, davon 15 Zustände in conditions.json
    expect(kinds('chapter')).toBe(64);
    // Kapitel „Talente“ steht als Einleitung in der Gruppe „Talente“ (keine zwei gleichnamigen Seiten nebeneinander)
    expect(rules.filter((r) => r.kind === 'chapter' && r.parent === 'srd-5.2.1:group:root-rules')).toHaveLength(9);
    expect(rules.find((r) => r.id === 'srd-5.2.1:rules:feats')?.parent).toBe('srd-5.2.1:group:feats');
    expect(kinds('glossary')).toBe(140);
    expect(kinds('property')).toBe(10);
    expect(kinds('mastery')).toBe(8);
    expect(entriesOf('conditions')).toHaveLength(15);
    expect(entriesOf('species')).toHaveLength(9);
    expect(entriesOf('backgrounds')).toHaveLength(4);
    expect(entriesOf('feats')).toHaveLength(17);
  });

  it('Kennungen kommen vom englischen Namen, deutsche Namen sind gesetzt', () => {
    for (const c of ['conditions', 'species', 'backgrounds', 'feats'] as const) {
      for (const e of entriesOf(c)) {
        expect(e.id).toBe(`srd-5.2.1:${c}:${srdSlug(e.nameEn)}`);
        expect(e.name).not.toBe('');
      }
    }
    for (const r of entriesOf('rules')) expect(r.name).not.toBe('');
  });

  it('Reihenfolge wie vertraglich festgelegt (Eltern, Reihenfolge, Kennung)', () => {
    const cmp = (a: SrdEntry, b: SrdEntry) =>
      (a.parent < b.parent ? -1 : a.parent > b.parent ? 1 : 0) || a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const c of MINE) {
      const ids = entriesOf(c).map((e) => e.id);
      expect([...entriesOf(c)].sort(cmp).map((e) => e.id)).toEqual(ids);
    }
  });

  it('Kopfdaten: Hintergründe, Talente, Spezies', () => {
    for (const b of entriesOf('backgrounds') as SrdBackground[]) {
      expect(b.abilities).toHaveLength(3);
      expect(b.feat.id.startsWith('srd-5.2.1:feats:')).toBe(true);
    }
    const feats = entriesOf('feats') as SrdFeat[];
    expect(feats.filter((f) => f.featCategory === 'origin').map((f) => f.id).sort()).toEqual(
      ['alert', 'magic-initiate', 'savage-attacker', 'skilled'].map((s) => `srd-5.2.1:feats:${s}`),
    );
    for (const f of feats) expect(f.parent).toBe(`srd-5.2.1:group:feats-${f.featCategory}`);
    for (const s of entriesOf('species') as SrdSpecies[]) {
      expect(s.traits.length).toBeGreaterThan(1);
      expect(s.speed).toMatch(/^\d+(,\d)? m$/);
    }
  });

  it('jeder Verweis und jedes Elternteil hat ein Ziel', () => {
    const known = new Set<SrdId>([...structure.groups, ...structure.pages, ...structure.fieldSets, ...structure.templates].map((x) => x.id));
    for (const [path, value] of Object.entries(files)) {
      if (path.endsWith('/structure.json')) continue;
      for (const e of (value as SrdFile<SrdCategory>).entries as SrdEntry[]) for (const id of ownSrdIds(e)) known.add(id);
    }
    const values = MINE.flatMap((c) => entriesOf(c).map((e) => ({ at: e.id, value: e })));
    expect(checkSrdLinks(values, known)).toEqual([]);
  });

  it('jeder Glossarbegriff, Zustand, Talent und jede Spezies hat Text (z. B. „Schadensarten“ mit Tabelle)', () => {
    for (const c of ['conditions', 'species', 'feats'] as const) for (const e of entriesOf(c)) expect(e.body.length, e.id).toBeGreaterThan(0);
    for (const r of entriesOf('rules') as SrdRule[]) if (r.kind !== 'chapter') expect(r.body.length, r.id).toBeGreaterThan(0);
    const dt = (entriesOf('rules') as SrdRule[]).find((r) => r.id === 'srd-5.2.1:rules:damage-types');
    expect(dt?.body.some((b) => b.type === 'table' && b.title === 'Schadensarten')).toBe(true);
  });

  it('Hintergründe: Ausrüstung endet vor der nächsten Kapitelüberschrift', () => {
    for (const b of entriesOf('backgrounds') as SrdBackground[]) expect(b.equipment, b.id).toMatch(/\(B\) 50 GM$/);
  });

  it('Kästen und Tabellen stehen nicht mitten im Satz; Formeln und Fallen-Kopfzeilen sind eigene Absätze', () => {
    const rules = entriesOf('rules') as SrdRule[];
    const paras = rules.flatMap((r) => r.body.filter((b) => b.type === 'p').map((b) => ({ id: r.id, t: JSON.stringify(b) })));
    for (const bad of [
      'Reisegelände Gelände', 'Auf einem Raster spielen Wenn', 'Drei-viertel Bonus', 'GeschwindigZurückgelegte', 'Wenn du bei Kreaturen',
      'Attributsmodifikator Einen wirkenden', 'Übungsbonus Zauberangriffsbonus', 'Übungsbonus Sieh den Schaden', 'Kreaturengröße Winzig',
      'beschreiben, Ausnahmen', 'Wirkungsdauer: Unmittelbar Diese', 'abgerundet) Langsame',
    ])
      for (const p of paras) expect(p.t.includes(bad), `${p.id}: ${bad}`).toBe(false);
    for (const p of paras) if (/"Auslöser: Eine Kreatur/.test(p.t)) expect(p.t, p.id).not.toContain('Wirkungsdauer:');
    const table = (id: string, title: string) => rules.find((r) => r.id === id)?.body.some((b) => b.type === 'table' && b.title === title);
    expect(table('srd-5.2.1:rules:gameplay-toolbox-travel-pace', 'Reisegelände')).toBe(true);
    expect(table('srd-5.2.1:rules:carrying-capacity', 'Traglast')).toBe(true);
  });

  it('kein Satzrest aus dem PDF (Seitenkopf, Trennzeichen, Doppelleerzeichen)', () => {
    const text = JSON.stringify(MINE.map((c) => entriesOf(c)));
    expect(text).not.toMatch(/Systemreferenzdokument/);
    expect(text).not.toMatch(/[­‑\u0001\u0002�]/);
    expect(text).not.toMatch(/ {2}/);
    expect(text).not.toMatch(/"(?:—|–)"/);
  });
});
