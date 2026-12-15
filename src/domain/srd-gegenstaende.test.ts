import { describe, expect, it } from 'vitest';
import {
  checkSrdLinks, collectSrdRefs, ownSrdIds, srdSpaceOf, validateSrdFile,
  type SrdEntry, type SrdEquipment, type SrdFile, type SrdMagicItem, type SrdStructure,
} from './srdFormat';

// Datenstand liegt neben dem Programm; hier nur gelesen (eager, wie in srdFormat.test.ts).
const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../content/srd-5.2.1/de/${name}.json`];

const structure = byName('structure') as SrdStructure;
const magicItems = byName('magicItems') as SrdFile<'magicItems'>;
const equipment = byName('equipment') as SrdFile<'equipment'>;
const items = magicItems.entries as SrdMagicItem[];
const gear = equipment.entries as SrdEquipment[];

/** Alle Texte eines Eintrags (ohne Kennungen und englische Namen). */
function texts(x: unknown, into: string[] = []): string[] {
  if (typeof x === 'string') into.push(x);
  else if (Array.isArray(x)) x.forEach((v) => texts(v, into));
  else if (typeof x === 'object' && x !== null) for (const [k, v] of Object.entries(x)) if (!['id', 'nameEn', 'parent', 'category', 'categoryKey', 'rarity', 'kind'].includes(k)) texts(v, into);
  return into;
}

describe('Datenstand: magische Gegenstände (SRD 5.2.1)', () => {
  it('Datei ist gültig', () => {
    expect(validateSrdFile(magicItems, 'magicItems')).toEqual([]);
  });

  it('alle 258 Gegenstände, Varianten (+1/+2/+3) als ein Eintrag, jede Kennung einmal', () => {
    expect(items).toHaveLength(258);
    expect(new Set(items.map((e) => e.id)).size).toBe(258);
    expect(new Set(items.map((e) => e.name)).size).toBe(258);
    expect(items.find((e) => e.id === 'srd-5.2.1:magicItems:weapon')?.name).toBe('Waffe +1, +2 oder +3');
  });

  it('Kategorie, Seltenheit und Einstimmung passen zusammen', () => {
    const groups = new Set(structure.groups.map((g) => g.id));
    const count: Record<string, number> = {};
    for (const e of items) {
      expect(e.parent, e.id).toBe(`srd-5.2.1:group:magic-items-${e.categoryKey}`);
      expect(groups.has(e.parent), e.parent).toBe(true);
      expect(e.rarityText, e.id).not.toBe('');
      expect(e.attunementText, e.id).toBe(e.attunement ? (e.attunementNote ? `Ja (${e.attunementNote})` : 'Ja') : 'Nein');
      expect(e.body.length, e.id).toBeGreaterThan(0);
      if (e.effect) expect(e.effect, e.id).toMatch(/^[^;]+ [+-]\d+(; [^;]+ [+-]\d+)*$/);
      count[e.categoryKey] = (count[e.categoryKey] ?? 0) + 1;
    }
    expect(count).toEqual({ armor: 19, potion: 24, ring: 22, rod: 7, scroll: 1, staff: 12, wand: 13, weapon: 33, wondrous: 127 });
  });

  it('Tabellen sind vollständig (jede Zeile so breit wie der Kopf)', () => {
    let tables = 0;
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (typeof x === 'object' && x !== null) {
        const b = x as { type?: string; head?: unknown[] | null; rows?: unknown[][] };
        if (b.type === 'table' && b.head && b.rows) {
          tables++;
          for (const r of b.rows) expect(r.length).toBe(b.head.length);
        }
        Object.values(x).forEach(walk);
      }
    };
    walk(items);
    expect(tables).toBeGreaterThanOrEqual(38);
  });
});

describe('Datenstand: Ausrüstung (SRD 5.2.1)', () => {
  it('Datei ist gültig', () => {
    expect(validateSrdFile(equipment, 'equipment')).toEqual([]);
  });

  it('Waffen, Rüstungen, Werkzeug, Abenteurerausrüstung, Reittiere und Fahrzeuge', () => {
    expect(gear).toHaveLength(181);
    expect(new Set(gear.map((e) => e.id)).size).toBe(181);
    const count: Record<string, number> = {};
    for (const e of gear) count[e.kind] = (count[e.kind] ?? 0) + 1;
    expect(count).toEqual({ weapon: 38, armor: 13, tool: 25, gear: 74, pack: 7, focus: 3, ammunition: 1, mount: 8, vehicle: 12 });
  });

  it('Waffen und Rüstungen haben ihre Werte, Preise sind gerechnet', () => {
    for (const e of gear) {
      if (e.kind === 'weapon') {
        expect(e.parent).toBe('srd-5.2.1:group:equipment-weapons');
        expect(e.weapon?.damage, e.id).toMatch(/^\d+(W\d+)? (Hieb|Stich|Wucht)$/);
        expect(e.weapon?.mastery, e.id).toMatch(/^srd-5\.2\.1:rules:/);
      }
      if (e.kind === 'armor') {
        expect(e.parent).toBe('srd-5.2.1:group:equipment-armor');
        expect(e.armor?.ac, e.id).not.toBe('');
      }
      if (/^\d/.test(e.price)) expect(e.priceCp, e.id).toBeGreaterThan(0);
      expect(e.weight).not.toMatch(/^[—−-]$/);
    }
    const plate = gear.find((e) => e.id === 'srd-5.2.1:equipment:plate-armor');
    expect(plate?.priceCp).toBe(150000);
    expect(plate?.armor).toMatchObject({ kind: 'heavy', ac: '18', strength: 15, stealthDisadvantage: true });
    expect(gear.find((e) => e.id === 'srd-5.2.1:equipment:dart')?.weightKg).toBe(0.125);
  });
});

describe('Datenstand: Gegenstände – Text und Verweise', () => {
  it('kein Rest aus dem PDF-Auszug im Text', () => {
    const text = texts([items, gear]).join(' | ');
    expect(text).not.toMatch(/­/); // weiches Trennzeichen
    expect(text).not.toMatch(/Systemreferenzdokument/);
    expect(text).not.toMatch(/[a-zäöüß][A-ZÄÖÜ][a-zäöüß]/); // weggefallener Trennstrich („VerwendenAktion“)
    expect(text).not.toMatch(/D\u0026D/); // kein geschützter Markenname
    expect(text).toBe(text.normalize('NFC'));
  });

  it('Verweise zeigen auf vorhandene Einträge (soweit deren Datei schon da ist)', () => {
    const known = new Set<string>();
    for (const g of [...structure.groups, ...structure.pages, ...structure.fieldSets, ...structure.templates]) known.add(g.id);
    const present = new Set<string>();
    for (const [path, raw] of Object.entries(files)) {
      const f = raw as Partial<SrdFile>;
      if (path.endsWith('/structure.json') || !Array.isArray(f.entries)) continue;
      present.add(String(f.category));
      for (const e of f.entries as SrdEntry[]) for (const id of ownSrdIds(e)) known.add(id);
    }
    const values = [...items, ...gear].map((e) => ({ at: e.id, value: e }));
    const problems = checkSrdLinks(values, known).filter((p) => present.has(String(srdSpaceOf(p.text.replace('Verweis ins Leere: ', '')))));
    expect(problems).toEqual([]);
    const spaces = new Set([...collectSrdRefs([items, gear])].map((id) => srdSpaceOf(id)));
    for (const s of spaces) expect(['magicItems', 'equipment', 'group', 'conditions', 'spells', 'rules', 'creatures']).toContain(s);
    // Grundgegenstände magischer Waffen/Rüstungen gibt es in der Ausrüstung.
    const own = new Set(gear.map((e) => e.id));
    for (const e of items) if (e.base) expect(own.has(e.base), e.id).toBe(true);
  });
});
