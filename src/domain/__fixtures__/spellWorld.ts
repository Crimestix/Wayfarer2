/**
 * Erfundene Testwelt für Zauberwahl und Doppelwahlen (öffentliches Repository: keine echten Namen, kein Buchtext).
 * Baut auf RULES_WORLD auf und fügt hinzu:
 * - „Runenschreiber“ (W6, Int, zaubert vorbereitet, Zauberbuch wie der Magier – Wahl `spellbook`), Plätze bis 2. Grad
 *   ab Stufe 3; fest Kalligrafiewerkzeug; Fertigkeitenwahl mit Geschichte.
 * - „Mondhüter“ (W8, Wei, vorbereitet, Plätze 1. Grad), Unterklasse „Pfad der Gezeiten“ auf Stufe 3 mit einem stets
 *   vorbereiteten Zauber aus dem Stufen-Block, Wahl „Waffenweihe“ (Waffe ohne Meisterschaft).
 * - Hintergrund „Chronist“ (fest Geschichte, Religion, Kalligrafiewerkzeug, Elfisch; Werkzeugwahl).
 * - Mehr Zauber für Sturmrufer, Runenschreiber und Mondhüter.
 */
import type { RuleBlock } from '../ruleBlocks';
import type { RulesPage } from '../rulesPackage';
import { RULES_WORLD, STURMRUFER } from './rulesWorld';

const page = (p: Partial<RulesPage> & Pick<RulesPage, 'id' | 'title'>): RulesPage => ({
  icon: 'file',
  parentId: null,
  order: 0,
  area: 'rules',
  kindIds: [],
  rules: [],
  levels: null,
  ...p,
});

const rule = (id: string, r: RuleBlock): { id: string; rule: RuleBlock } => ({ id: `${id}-rule`, rule: r });

export const RUNENSCHREIBER = 'sw-runenschreiber';
export const RS_ZAUBERWIRKEN = 'sw-rs-zauberwirken';
export const RS_ZAUBERBUCH = 'sw-rs-zauberbuch';
export const MONDHUETER = 'sw-mondhueter';
export const MH_ZAUBERWIRKEN = 'sw-mh-zauberwirken';
export const MH_WAFFENWEIHE = 'sw-mh-waffenweihe';
export const GEZEITEN = 'sw-pfad-der-gezeiten';
export const CHRONIST = 'sw-chronist';

const spell = (id: string, title: string, level: number, classes: string[], extra: Partial<NonNullable<RulesPage['spell']>> = {}): RulesPage =>
  page({ id, title, area: 'spells', spell: { level, classes, ...extra } });

const slotRows = (rows: { level: number; cantrips: number; prepared: number; book?: number; s1: number; s2?: number }[]) =>
  rows.map((r) => ({
    level: r.level,
    cells: {
      'srd521-c-pb': 2,
      'srd521-c-cantrips': r.cantrips,
      'srd521-c-prepared': r.prepared,
      ...(r.book !== undefined ? { 'srd521-c-spellbook': r.book } : {}),
      'srd521-c-slot-1': r.s1,
      'srd521-c-slot-2': r.s2 ?? 0,
    },
  }));

export const SPELL_WORLD: RulesPage[] = [
  ...RULES_WORLD,

  // ---------------------------------------------------------------- Runenschreiber
  page({
    id: RUNENSCHREIBER,
    title: 'Runenschreiber',
    parentId: 'tw-klassen',
    order: 5,
    rules: [
      rule(RUNENSCHREIBER, {
        variant: 'class',
        hitDie: 6,
        primary: ['int'],
        spellcasting: 'int',
        subclassLevel: 3,
        effects: [
          { t: 'prof', what: 'save', ids: ['int', 'wis'] },
          { t: 'prof', what: 'weapon', ids: ['simple'] },
          { t: 'prof', what: 'tool', ids: ['calligraphers-supplies'] },
        ],
        choices: [{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['arcana', 'history', 'insight', 'religion'] } }],
        equipment: [],
      }),
    ],
    levels: {
      title: 'Runenschreiber',
      first: 1,
      last: 20,
      columns: [
        { id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true },
        { id: 'srd521-c-features', name: 'Merkmale', type: 'refs' },
        { id: 'srd521-c-cantrips', name: 'Zaubertricks', type: 'number' },
        { id: 'srd521-c-prepared', name: 'Vorbereitete Zauber', type: 'number' },
        { id: 'srd521-c-spellbook', name: 'Zauberbuch', type: 'number' },
        { id: 'srd521-c-slot-1', name: 'Zauberplätze 1. Grad', type: 'number' },
        { id: 'srd521-c-slot-2', name: 'Zauberplätze 2. Grad', type: 'number' },
      ],
      rows: slotRows([
        { level: 1, cantrips: 3, prepared: 4, book: 6, s1: 2 },
        { level: 2, cantrips: 3, prepared: 5, book: 8, s1: 3 },
        { level: 3, cantrips: 3, prepared: 6, book: 10, s1: 4, s2: 2 },
      ]).map((r) => (r.level === 1 ? { ...r, cells: { ...r.cells, 'srd521-c-features': [{ id: RS_ZAUBERWIRKEN, label: 'Zauberwirken' }, { id: RS_ZAUBERBUCH, label: 'Zauberbuch' }] } } : r)),
    },
  }),
  page({
    id: RS_ZAUBERWIRKEN,
    title: 'Zauberwirken',
    parentId: RUNENSCHREIBER,
    order: 1,
    rules: [
      rule(RS_ZAUBERWIRKEN, {
        variant: 'feature',
        levels: [1],
        effects: [],
        choices: [
          { id: 'cantrips', label: 'Zaubertricks', count: { column: 'srd521-c-cantrips' }, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } },
          { id: 'prepared', label: 'Vorbereitete Zauber', count: { column: 'srd521-c-prepared' }, from: { from: 'spells', minLevel: 1, maxLevel: 9, mode: 'prepared' } },
        ],
      }),
    ],
  }),
  page({
    id: RS_ZAUBERBUCH,
    title: 'Zauberbuch',
    parentId: RUNENSCHREIBER,
    order: 2,
    rules: [
      rule(RS_ZAUBERBUCH, {
        variant: 'feature',
        levels: [1],
        effects: [],
        choices: [{ id: 'spellbook', label: 'Zauberbuch', count: { column: 'srd521-c-spellbook' }, from: { from: 'spells', minLevel: 1, maxLevel: 9, mode: 'known' } }],
      }),
    ],
  }),

  // ---------------------------------------------------------------- Mondhüter
  page({
    id: MONDHUETER,
    title: 'Mondhüter',
    parentId: 'tw-klassen',
    order: 6,
    rules: [
      rule(MONDHUETER, {
        variant: 'class',
        hitDie: 8,
        primary: ['wis'],
        spellcasting: 'wis',
        subclassLevel: 3,
        effects: [
          { t: 'prof', what: 'save', ids: ['wis', 'cha'] },
          { t: 'prof', what: 'armor', ids: ['light', 'medium', 'shield'] },
          { t: 'prof', what: 'weapon', ids: ['simple'] },
        ],
        choices: [{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['history', 'insight', 'medicine', 'religion'] } }],
        equipment: [],
      }),
    ],
    levels: {
      title: 'Mondhüter',
      first: 1,
      last: 20,
      columns: [
        { id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true },
        { id: 'srd521-c-features', name: 'Merkmale', type: 'refs' },
        { id: 'srd521-c-cantrips', name: 'Zaubertricks', type: 'number' },
        { id: 'srd521-c-prepared', name: 'Vorbereitete Zauber', type: 'number' },
        { id: 'srd521-c-slot-1', name: 'Zauberplätze 1. Grad', type: 'number' },
        { id: 'srd521-c-slot-2', name: 'Zauberplätze 2. Grad', type: 'number' },
      ],
      rows: slotRows([
        { level: 1, cantrips: 3, prepared: 4, s1: 2 },
        { level: 2, cantrips: 3, prepared: 5, s1: 3 },
        { level: 3, cantrips: 3, prepared: 6, s1: 4, s2: 2 },
      ]).map((r) => (r.level === 1 ? { ...r, cells: { ...r.cells, 'srd521-c-features': [{ id: MH_ZAUBERWIRKEN, label: 'Zauberwirken' }, { id: MH_WAFFENWEIHE, label: 'Waffenweihe' }] } } : r)),
    },
  }),
  page({
    id: MH_ZAUBERWIRKEN,
    title: 'Zauberwirken',
    parentId: MONDHUETER,
    order: 1,
    rules: [
      rule(MH_ZAUBERWIRKEN, {
        variant: 'feature',
        levels: [1],
        effects: [],
        choices: [
          { id: 'cantrips', label: 'Zaubertricks', count: { column: 'srd521-c-cantrips' }, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } },
          { id: 'prepared', label: 'Vorbereitete Zauber', count: { column: 'srd521-c-prepared' }, from: { from: 'spells', minLevel: 1, maxLevel: 9, mode: 'prepared' } },
        ],
      }),
    ],
  }),
  page({
    id: MH_WAFFENWEIHE,
    title: 'Waffenweihe',
    parentId: MONDHUETER,
    order: 2,
    rules: [rule(MH_WAFFENWEIHE, { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'waffe', label: 'Geweihte Waffe', count: 1, from: { from: 'weapons' } }] })],
  }),
  page({
    id: GEZEITEN,
    title: 'Pfad der Gezeiten',
    parentId: MONDHUETER,
    order: 10,
    rules: [rule(GEZEITEN, { variant: 'subclass', choices: [], effects: [] })],
    levels: {
      title: 'Pfad der Gezeiten',
      first: 3,
      last: 20,
      columns: [{ id: 'srd521-c-sub-spells', name: 'Zauber', type: 'refs' }],
      rows: [{ level: 3, cells: { 'srd521-c-sub-spells': [{ id: 'sw-mondlicht', label: 'Mondlicht' }] } }],
    },
  }),

  // ---------------------------------------------------------------- Chronist
  page({
    id: CHRONIST,
    title: 'Chronist',
    parentId: 'tw-hintergruende',
    order: 5,
    rules: [
      rule(CHRONIST, {
        variant: 'background',
        abilities: ['int', 'wis', 'cha'],
        feat: null,
        effects: [
          { t: 'prof', what: 'skill', ids: ['history', 'religion'] },
          { t: 'prof', what: 'tool', ids: ['calligraphers-supplies'] },
          { t: 'prof', what: 'language', ids: ['elvish'] },
        ],
        choices: [{ id: 'werkzeug', label: 'Werkzeug', count: 1, from: { from: 'tools', only: ['calligraphers-supplies', 'cartographers-tools'] } }],
        equipment: [],
      }),
    ],
  }),

  // ---------------------------------------------------------------- Zauber
  spell('sw-wetterleuchten', 'Wetterleuchten', 0, [STURMRUFER]),
  spell('sw-lichtfunke', 'Lichtfunke', 0, [RUNENSCHREIBER, MONDHUETER], { school: 'Hervorrufung', castingTime: '1 Aktion' }),
  spell('sw-froststich', 'Froststich', 0, [RUNENSCHREIBER]),
  spell('sw-geisterhand', 'Geisterhand', 0, [RUNENSCHREIBER]),
  spell('sw-tintenklecks', 'Tintenklecks', 0, [RUNENSCHREIBER]),
  spell('sw-schildrune', 'Schildrune', 1, [RUNENSCHREIBER], { school: 'Bannmagie', castingTime: '1 Reaktion' }),
  spell('sw-runenpfeil', 'Runenpfeil', 1, [RUNENSCHREIBER]),
  spell('sw-federfall', 'Federfall', 1, [RUNENSCHREIBER], { ritual: true }),
  spell('sw-schlafsand', 'Schlafsand', 1, [RUNENSCHREIBER], { concentration: true }),
  spell('sw-nebelschritt', 'Nebelschritt', 2, [RUNENSCHREIBER]),
  spell('sw-heilhauch', 'Heilhauch', 0, [MONDHUETER]),
  spell('sw-mondschimmer', 'Mondschimmer', 0, [MONDHUETER]),
  spell('sw-sternenruf', 'Sternenruf', 0, [MONDHUETER]),
  spell('sw-segen-des-mondes', 'Segen des Mondes', 1, [MONDHUETER]),
  spell('sw-heilwort', 'Heilwort', 1, [MONDHUETER]),
  spell('sw-mondlicht', 'Mondlicht', 1, [MONDHUETER]),
  spell('sw-gezeitenwand', 'Gezeitenwand', 2, [MONDHUETER]),
];
