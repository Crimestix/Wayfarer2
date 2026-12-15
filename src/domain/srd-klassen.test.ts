import { describe, expect, it } from 'vitest';
import {
  SRD_CATEGORIES, checkSrdLinks, collectSrdRefs, ownSrdIds, srdSpaceOf, validateSrdFile, validateSrdStructure,
  type SrdCategory, type SrdClass, type SrdEntry, type SrdFile, type SrdId, type SrdStructure,
} from './srdFormat';

// Echter Datenstand (vom Umsetzer scripts/srd/klassen.mjs erzeugt) und alle Nachbardateien, die es schon gibt.
const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => Object.entries(files).find(([path]) => path.endsWith(`/${name}.json`))?.[1];

const classes = byName('classes') as SrdFile<'classes'>;
const structure = byName('structure') as SrdStructure;

describe('Datenstand Klassen (SRD 5.2.1)', () => {
  it('ist gültig', () => {
    expect(validateSrdStructure(structure)).toEqual([]);
    expect(validateSrdFile(classes, 'classes')).toEqual([]);
  });

  it('enthält 12 Klassen mit je einer Unterklasse und 8 Zauberlisten', () => {
    const list: SrdClass[] = classes.entries;
    expect(list).toHaveLength(12);
    expect(list.every((c) => c.subclasses.length === 1)).toBe(true);
    expect(list.filter((c) => c.spellList).length).toBe(8);
    const features = list.reduce((n, c) => n + c.features.length, 0);
    const subFeatures = list.reduce((n, c) => n + c.subclasses[0]!.features.length, 0);
    expect(features).toBe(186); // 174 Merkmale mit Text + 12 Platzhalter „Unterklassenmerkmal“
    expect(subFeatures).toBe(58);
    expect(list.reduce((n, c) => n + (c.spellList?.byLevel.reduce((m, l) => m + l.spells.length, 0) ?? 0), 0)).toBeGreaterThan(500);
  });

  it('Stufen-Tabellen: 20 Zeilen, Übungsbonus 2–6, jedes Merkmal steht in einer Zeile', () => {
    for (const c of classes.entries) {
      expect(c.table.rows.map((r) => r.level)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
      expect(c.table.rows.map((r) => r.cells['pb'])).toEqual([2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6]);
      const inTable = new Set(
        c.table.rows.flatMap((r) => (Array.isArray(r.cells['features']) ? r.cells['features'].map((x) => (typeof x === 'string' ? x : x.id)) : [])),
      );
      for (const f of c.features) expect(inTable.has(f.id), f.id).toBe(true);
      const keys = new Set(c.table.columns.map((col) => col.key));
      for (const r of c.table.rows) for (const k of Object.keys(r.cells)) expect(keys.has(k), `${c.id} ${k}`).toBe(true);
    }
  });

  it('Zusätze in der Tabelle bleiben am Verweis (Tatendrang (einmalig), Mystisches Arkanum (Zauber des 6. Grades))', () => {
    const notes = (slug: string) =>
      classes.entries
        .find((c) => c.id === `srd-5.2.1:classes:${slug}`)
        ?.table.rows.flatMap((r) => (Array.isArray(r.cells['features']) ? r.cells['features'] : []).flatMap((x) => (typeof x === 'string' ? [] : [`${r.level}:${x.note}`])));
    expect(notes('fighter')).toEqual(['2:einmalig', '9:eine Anwendung', '13:zwei Anwendungen', '17:zwei Anwendungen', '17:drei Anwendungen']);
    expect(notes('warlock')).toEqual(['11:Zauber des 6. Grades', '13:Zauber des 7. Grades', '15:Zauber des 8. Grades', '17:Zauber des 9. Grades']);
  });

  it('Listenpunkt endet vor dem folgenden Absatz (Mönch, Kampfkünste)', () => {
    const monk = classes.entries.find((c) => c.id === 'srd-5.2.1:classes:monk');
    const body = JSON.stringify(monk?.features.find((f) => f.id === 'srd-5.2.1:classes:monk/martial-arts')?.body);
    expect(body).toContain('"Nahkampf-Kriegswaffen mit der Eigenschaft Leicht"');
    expect(body).toContain('{"type":"p","c":["Du erhältst folgende Vorzüge,');
  });

  it('Verweise zeigen auf vorhandene Einträge (Kategorien ohne Datei werden nur gezählt)', () => {
    const present = new Set<SrdCategory>(SRD_CATEGORIES.filter((cat) => byName(cat)));
    const known = new Set<SrdId>();
    for (const cat of present) for (const e of (byName(cat) as SrdFile).entries as SrdEntry[]) for (const id of ownSrdIds(e)) known.add(id);
    for (const p of [...structure.groups, ...structure.pages, ...structure.fieldSets, ...structure.templates]) known.add(p.id);
    const values = classes.entries.map((e) => ({ at: e.id, value: e }));
    const problems = checkSrdLinks(values, known).filter((p) => {
      const id = p.text.replace('Verweis ins Leere: ', '');
      const space = srdSpaceOf(id);
      return space === null || !(SRD_CATEGORIES as readonly string[]).includes(space) || present.has(space as SrdCategory);
    });
    expect(problems).toEqual([]);
    expect(collectSrdRefs(classes).size).toBeGreaterThan(500);
  });
});
