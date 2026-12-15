import { describe, expect, it } from 'vitest';
import {
  checkBlocks, checkSrdLayout, checkSrdLinks, creatureHeaderProblem, isSrdId, ownSrdIds, srdId, srdPageId, srdSlug, srdSpaceOf, validateSrdFile, validateSrdStructure,
  type SrdClass, type SrdFile, type SrdStructure,
} from './srdFormat';

// Der Aufbau liegt als Daten neben dem Programm (nicht im Programm).
const structure = Object.values(import.meta.glob('../../content/srd-5.2.1/de/structure.json', { eager: true, import: 'default' }))[0];

describe('Kennungen', () => {
  it('Slug aus dem englischen Namen', () => {
    expect(srdSlug('Calligrapher’s Supplies')).toBe('calligraphers-supplies');
    expect(srdSlug('Potion of Healing (Greater)')).toBe('potion-of-healing-greater');
    expect(srdSlug('+1 Weapon')).toBe('plus-1-weapon');
    expect(srdSlug('  Path of the Berserker ')).toBe('path-of-the-berserker');
  });
  it('Kennung, Raum und Seitenkennung', () => {
    const id = srdId('classes', 'barbarian', 'rage');
    expect(id).toBe('srd-5.2.1:classes:barbarian/rage');
    expect(isSrdId(id)).toBe(true);
    expect(srdSpaceOf(id)).toBe('classes');
    expect(srdPageId(id)).toBe('srd521-classes-barbarian--rage');
    expect(isSrdId('srd-5.2.1:monsters:aboleth')).toBe(false);
    expect(isSrdId('srd-5.2.1:creatures:Aboleth')).toBe(false);
  });
});

const wolfClass: SrdClass = {
  id: 'srd-5.2.1:classes:howler',
  category: 'classes',
  name: 'Heuler',
  nameEn: 'Howler',
  parent: 'srd-5.2.1:group:classes',
  order: 0,
  body: [{ type: 'p', c: ['Ein erfundener ', { type: 'b', text: 'Testtext' }, '.'] }],
  hitDie: 'W8',
  hitDieSize: 8,
  primaryAbilityText: 'Charisma',
  primaryAbilities: ['cha'],
  saves: ['wis', 'cha'],
  savesText: 'Weisheit und Charisma',
  skills: 'Wähle zwei aus: …',
  skillChoose: 2,
  weapons: '',
  armor: '',
  tools: '',
  equipment: '',
  spellcasting: null,
  spellcastingText: '',
  multiclass: [],
  table: {
    title: 'Heulermerkmale',
    first: 1,
    last: 20,
    columns: [{ key: 'pb', name: 'Übungsbonus', type: 'number', sign: true }, { key: 'features', name: 'Klassenmerkmale', type: 'refs' }],
    rows: [{ level: 1, cells: { pb: 2, features: ['srd-5.2.1:classes:howler/howl'] } }],
  },
  features: [{ id: 'srd-5.2.1:classes:howler/howl', name: 'Heulen', nameEn: 'Howl', levels: [1], order: 0, body: [] }],
  subclasses: [
    {
      id: 'srd-5.2.1:classes:howler/moon-path',
      name: 'Mondpfad',
      nameEn: 'Moon Path',
      body: [{ type: 'refs', label: 'Siehe', items: [{ id: 'srd-5.2.1:conditions:deafened' }] }],
      table: null,
      features: [{ id: 'srd-5.2.1:classes:howler/moon-path/echo', name: 'Echo', nameEn: 'Echo', levels: [3], order: 0, body: [] }],
    },
  ],
  spellList: null,
};
const file: SrdFile<'classes'> = { format: 1, source: 'srd-5.2.1', lang: 'de', category: 'classes', entries: [wolfClass] };

describe('Prüfung', () => {
  it('eine erfundene, gültige Datei hat keine Probleme', () => {
    expect(validateSrdFile(file, 'classes')).toEqual([]);
  });
  it('findet falsche Kennungen, doppelte und fremde Unterteile', () => {
    const bad = { ...file, entries: [{ ...wolfClass, features: [...wolfClass.features, { ...wolfClass.features[0]!, id: 'srd-5.2.1:classes:other/howl' }] }, wolfClass] };
    const texts = validateSrdFile(bad, 'classes').map((p) => p.text);
    expect(texts.some((t) => t.includes('passt nicht'))).toBe(true);
    expect(texts.some((t) => t.includes('doppelt'))).toBe(true);
    expect(validateSrdFile(file, 'spells').length).toBeGreaterThan(0);
  });
  it('lässt nur die zugelassenen Bausteine zu', () => {
    expect(checkBlocks([{ type: 'p', c: ['x'] }, { type: 'ul', items: [[{ type: 'h', level: 3, c: ['y'] }]] }], 'x')).toEqual([]);
    expect(checkBlocks([{ type: 'h', level: 1, c: [] }, { type: 'img' }], 'x')).toHaveLength(2);
  });
  it('meldet Verweise ins Leere', () => {
    const known = new Set([...ownSrdIds(wolfClass), 'srd-5.2.1:group:classes']);
    const problems = checkSrdLinks([{ at: wolfClass.id, value: wolfClass }], known);
    expect(problems.map((p) => p.text)).toEqual(['Verweis ins Leere: srd-5.2.1:conditions:deafened']);
  });
});

describe('Aufbau (structure.json)', () => {
  it('ist gültig', () => {
    expect(validateSrdStructure(structure)).toEqual([]);
  });

  it('Bezeichnungen fürs Übernehmen stehen im Datenstand und sind vollständig', () => {
    const s = structure as SrdStructure;
    expect(validateSrdStructure({ ...s, labels: undefined })).toContainEqual({ at: 'labels', text: 'unvollständig' });
    expect(validateSrdStructure({ ...s, labels: { ...s.labels, spellLevel: 'Grad' } })).toContainEqual({ at: 'labels.spellLevel', text: '„{n}“ fehlt' });
  });
});

describe('Wertekasten: Anordnung und Kopfzeile', () => {
  const s = structure as SrdStructure;
  const creatureSet = s.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:creature')!;
  const withSet = (change: (fs: typeof creatureSet) => typeof creatureSet): SrdStructure => ({
    ...s,
    fieldSets: s.fieldSets.map((f) => (f === creatureSet ? change(structuredClone(f)) : f)),
  });

  it('die Feldliste „Wesen (5E)“ hat eine Anordnung mit allen Abschnitten in Buchreihenfolge', () => {
    expect(creatureSet.layout?.sections.map((k) => [k.key, k.src ?? null])).toEqual([
      ['traits', 'traits'], ['actions', 'actions'], ['bonusActions', 'bonusActions'], ['reactions', 'reactions'], ['legendary', 'legendary'],
      ['mythic', null], ['lair', null], ['regional', null],
    ]);
    expect(creatureSet.fields[0]?.key).toBe('header');
    const keys = creatureSet.fields.map((f) => f.key);
    expect(keys.indexOf('initiative-score')).toBe(keys.indexOf('initiative') + 1);
    expect(keys.indexOf('xp-lair')).toBe(keys.indexOf('xp') + 1);
    expect(s.templates.find((t) => t.id === 'srd-5.2.1:template:creature')).toMatchObject({ body: [], sections: ['traits', 'actions'] });
    // Abschnittstitel kommen aus der Anordnung, nicht mehr aus den Bezeichnungen.
    expect(Object.keys(s.labels)).not.toContain('traits');
  });

  it('meldet unbekannte Felder, doppelte Arten, leere Titel, fremde src und leeres entryEnd', () => {
    const texts = (x: SrdStructure) => validateSrdStructure(x).map((p) => p.text);
    expect(texts(withSet((f) => (f.layout!.parts.push({ kind: 'lines', lines: [{ label: 'X', tpl: [{ opt: [{ f: 'nope' }] }] }] }), f)))).toContain('Anordnung nennt unbekanntes Feld „nope“');
    expect(texts(withSet((f) => (f.layout!.sections.push({ ...f.layout!.sections[0]! }), f)))).toContain('Abschnitt doppelt: traits');
    expect(texts(withSet((f) => (f.layout!.sections[1]!.title = ' ', f)))).toContain('Abschnitt ohne key/title');
    expect(texts(withSet((f) => (Object.assign(f.layout!.sections[5]!, { src: 'spells' }), f)))).toContain('src unbekannt: spells');
    expect(texts(withSet((f) => (f.layout!.entryEnd = '', f)))).toContain('entryEnd fehlt');
    const out: { at: string; text: string }[] = [];
    checkSrdLayout({ parts: [{ kind: 'grid', grid: { heads: [], split: 0, rows: [{ label: 'A', fields: ['a', 'b'] }] } }], sections: [], entryEnd: ':' }, new Set(['a']), 'x', out);
    expect(out).toEqual([{ at: 'x', text: 'Anordnung nennt unbekanntes Feld „b“' }]);
  });

  it('Abschnitte einer Vorlage müssen in der Anordnung ihrer Feldliste stehen', () => {
    const bad = { ...s, templates: s.templates.map((t) => (t.id === 'srd-5.2.1:template:creature' ? { ...t, sections: ['traits', 'spells'] } : t)) };
    expect(validateSrdStructure(bad).map((p) => p.text)).toContain('Abschnitt „spells“ fehlt in der Anordnung der Feldliste');
  });

  it('Kopfzeile: nicht leer, beginnt mit der gebeugten Größe, nennt jede Größe und die Gesinnung', () => {
    expect(creatureHeaderProblem('Große Aberration, rechtschaffen böse', 'Groß', 'rechtschaffen böse')).toBeNull();
    expect(creatureHeaderProblem('Kleiner oder mittelgroßer Humanoide, neutral', 'Klein oder Mittelgroß', 'neutral')).toBeNull();
    expect(creatureHeaderProblem('', 'Groß', 'neutral')).toBe('Kopfzeile fehlt');
    expect(creatureHeaderProblem('Riesige Aberration, neutral', 'Groß', 'neutral')).toContain('beginnt nicht');
    expect(creatureHeaderProblem('Kleiner Humanoide, neutral', 'Klein oder Mittelgroß', 'neutral')).toContain('jede Größe');
    expect(creatureHeaderProblem('Großes Tier, gesinnungslos', 'Groß', 'neutral')).toContain('Gesinnung');
  });
});
