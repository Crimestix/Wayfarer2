import { describe, expect, it } from 'vitest';
import {
  checkBlocks, checkSrdLinks, isSrdId, ownSrdIds, srdId, srdPageId, srdSlug, srdSpaceOf, validateSrdFile, validateSrdStructure,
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
