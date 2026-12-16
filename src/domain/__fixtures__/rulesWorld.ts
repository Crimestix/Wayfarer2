/**
 * Erfundene Testwelt für den Charakterbau (öffentliches Repository: keine echten Namen, kein Buchtext). Die Klasse
 * „Sturmrufer“ mit Unterklasse „Zirkel des Hagels“, Spezies „Nebelvolk“, Hintergrund „Leuchtturmwärter“, zwei
 * Talente, drei Zauber, zwei Gegenstände – als Verzeichnis eines Regelpakets (RulesPage[]), so wie
 * buildRulesPackage es aus Weltwerk-Seiten liefert. Benutzt von Tests der Ableitung, des Assistenten und des Pakets
 * und beschrieben in docs/charakterbau.md („Testwelt Sturmrufer“).
 */
import type { RuleBlock } from '../ruleBlocks';
import type { RulesPage } from '../rulesPackage';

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

export const STURMRUFER = 'tw-sturmrufer';
export const HAGEL = 'tw-zirkel-des-hagels';
export const NEBELVOLK = 'tw-nebelvolk';
export const LEUCHTTURM = 'tw-leuchtturmwaerter';
export const WACHSAM = 'tw-wachsam-im-sturm';
export const ASI_FEAT = 'tw-attributserhoehung';

export const RULES_WORLD: RulesPage[] = [
  page({ id: 'tw-klassen', title: 'Klassen' }),
  page({
    id: STURMRUFER,
    title: 'Sturmrufer',
    parentId: 'tw-klassen',
    rules: [
      rule(STURMRUFER, {
        variant: 'class',
        hitDie: 8,
        primary: ['wis'],
        spellcasting: 'wis',
        subclassLevel: 3,
        effects: [
          { t: 'prof', what: 'save', ids: ['dex', 'wis'] },
          { t: 'prof', what: 'armor', ids: ['light'] },
          { t: 'prof', what: 'weapon', ids: ['simple'] },
        ],
        choices: [{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['acrobatics', 'athletics', 'nature', 'perception', 'survival'] } }],
        equipment: [
          { id: 'A', items: [{ page: 'tw-lederruestung', name: 'Lederrüstung', qty: 1 }, { page: 'tw-speer', name: 'Speer', qty: 1 }, { name: 'Wetterfahne', qty: 1 }], gold: 5 },
          { id: 'B', items: [], gold: 50 },
        ],
      }),
    ],
    levels: {
      title: 'Sturmrufer',
      first: 1,
      last: 20,
      columns: [
        { id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true },
        { id: 'srd521-c-features', name: 'Merkmale', type: 'refs' },
        { id: 'srd521-c-cantrips', name: 'Zaubertricks', type: 'number' },
      ],
      rows: [
        { level: 1, cells: { 'srd521-c-pb': 2, 'srd521-c-features': [{ id: 'tw-sturmzeichen', label: 'Sturmzeichen' }, { id: 'tw-himmelsgabe', label: 'Himmelsgabe' }], 'srd521-c-cantrips': 2 } },
        { level: 2, cells: { 'srd521-c-pb': 2, 'srd521-c-features': [{ id: 'tw-sturmauge', label: 'Sturmauge' }], 'srd521-c-cantrips': 2 } },
        { level: 3, cells: { 'srd521-c-pb': 2, 'srd521-c-cantrips': 2 } },
        { level: 4, cells: { 'srd521-c-pb': 2, 'srd521-c-features': [{ id: 'tw-sturmrufer-asi', label: 'Attributswerterhöhung' }], 'srd521-c-cantrips': 3 } },
      ],
    },
  }),
  page({
    id: 'tw-sturmzeichen',
    title: 'Sturmzeichen',
    parentId: STURMRUFER,
    order: 1,
    rules: [
      rule('tw-sturmzeichen', {
        variant: 'feature',
        levels: [1],
        effects: [],
        choices: [
          {
            id: 'zeichen',
            label: 'Zeichen',
            count: 1,
            from: {
              from: 'list',
              options: [
                { id: 'donner', label: 'Donner', effects: [{ t: 'resist', damage: ['thunder'] }] },
                { id: 'blitz', label: 'Blitz', effects: [{ t: 'resist', damage: ['lightning'] }] },
                { id: 'wind', label: 'Wind', effects: [{ t: 'speed', mode: 'walk', meters: 3, op: 'add' }] },
              ],
            },
          },
        ],
      }),
    ],
  }),
  page({
    id: 'tw-himmelsgabe',
    title: 'Himmelsgabe',
    parentId: STURMRUFER,
    order: 2,
    rules: [
      rule('tw-himmelsgabe', {
        variant: 'feature',
        levels: [1],
        effects: [],
        choices: [{ id: 'zaubertricks', label: 'Zaubertricks', count: { column: 'srd521-c-cantrips' }, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } }],
      }),
    ],
  }),
  page({
    id: 'tw-sturmauge',
    title: 'Sturmauge',
    parentId: STURMRUFER,
    order: 3,
    rules: [rule('tw-sturmauge', { variant: 'feature', levels: [2], choices: [], effects: [{ t: 'sense', sense: 'darkvision', meters: 18 }] })],
  }),
  page({
    id: 'tw-sturmrufer-asi',
    title: 'Attributswerterhöhung',
    parentId: STURMRUFER,
    order: 4,
    rules: [
      rule('tw-sturmrufer-asi', {
        variant: 'feature',
        levels: [4, 8],
        effects: [],
        choices: [{ id: 'talent', label: 'Talent', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'general' } }],
      }),
    ],
  }),
  page({ id: HAGEL, title: 'Zirkel des Hagels', parentId: STURMRUFER, order: 10, rules: [rule(HAGEL, { variant: 'subclass', choices: [], effects: [] })] }),
  page({
    id: 'tw-hagelschlag',
    title: 'Hagelschlag',
    parentId: HAGEL,
    rules: [rule('tw-hagelschlag', { variant: 'feature', levels: [3], choices: [], effects: [{ t: 'note', text: 'Schaden selbst eintragen.' }] })],
  }),

  page({ id: 'tw-spezies', title: 'Spezies' }),
  page({
    id: NEBELVOLK,
    title: 'Nebelvolk',
    parentId: 'tw-spezies',
    rules: [
      rule(NEBELVOLK, { variant: 'species', size: ['small', 'medium'], speed: 9, creatureType: 'Humanoide', choices: [], effects: [] }),
      { id: `${NEBELVOLK}-rule-nebelblick`, title: 'Nebelblick', rule: { variant: 'feature', levels: [1], choices: [], effects: [{ t: 'sense', sense: 'darkvision', meters: 18 }] } },
      {
        id: `${NEBELVOLK}-rule-nebelgabe`,
        title: 'Nebelgabe',
        rule: {
          variant: 'feature',
          levels: [1],
          effects: [],
          choices: [
            {
              id: 'gabe',
              label: 'Nebelgabe',
              count: 1,
              from: {
                from: 'list',
                options: [
                  { id: 'flink', label: 'Flink', effects: [{ t: 'speed', mode: 'walk', meters: 1.5, op: 'add' }] },
                  { id: 'zaeh', label: 'Zäh', effects: [{ t: 'hpPerLevel', amount: 1 }] },
                ],
              },
            },
          ],
        },
      },
    ],
  }),

  page({ id: 'tw-hintergruende', title: 'Hintergründe' }),
  page({
    id: LEUCHTTURM,
    title: 'Leuchtturmwärter',
    parentId: 'tw-hintergruende',
    rules: [
      rule(LEUCHTTURM, {
        variant: 'background',
        abilities: ['con', 'wis', 'int'],
        feat: { page: WACHSAM },
        effects: [
          { t: 'prof', what: 'skill', ids: ['perception', 'survival'] },
          { t: 'prof', what: 'tool', ids: ['navigators-tools'] },
        ],
        choices: [],
        equipment: [
          { id: 'A', items: [{ name: 'Laterne', qty: 1 }, { name: 'Ölflasche', qty: 2 }], gold: 8 },
          { id: 'B', items: [], gold: 50 },
        ],
      }),
    ],
  }),

  page({ id: 'tw-talente', title: 'Talente' }),
  page({
    id: WACHSAM,
    title: 'Wachsam im Sturm',
    parentId: 'tw-talente',
    rules: [rule(WACHSAM, { variant: 'feat', category: 'origin', prerequisite: '', repeatable: false, choices: [], effects: [{ t: 'note', text: 'Initiative-Bonus selbst eintragen.' }] })],
  }),
  page({
    id: ASI_FEAT,
    title: 'Attributswerterhöhung',
    parentId: 'tw-talente',
    order: 1,
    rules: [
      rule(ASI_FEAT, {
        variant: 'feat',
        category: 'general',
        prerequisite: 'min. 4. Stufe',
        minLevel: 4,
        repeatable: true,
        effects: [],
        choices: [{ id: 'werte', label: 'Attribute', count: 2, from: { from: 'abilities', amount: 1, maxPer: 2, max: 20 } }],
      }),
    ],
  }),

  page({ id: 'tw-funkenflug', title: 'Funkenflug', area: 'spells', spell: { level: 0, classes: [STURMRUFER] } }),
  page({ id: 'tw-windstoss', title: 'Windstoß', area: 'spells', spell: { level: 0, classes: [STURMRUFER] } }),
  page({ id: 'tw-donnerruf', title: 'Donnerruf', area: 'spells', spell: { level: 1, classes: [STURMRUFER] } }),

  page({ id: 'tw-lederruestung', title: 'Lederrüstung', area: 'items', item: { kind: 'armor', armor: { type: 'light', base: 11, dexMax: null } } }),
  page({
    id: 'tw-speer',
    title: 'Speer',
    area: 'items',
    item: { kind: 'weapon', weapon: { category: 'simple', ranged: false, mastery: 'Umstoßen', damage: '1W6 Stich', properties: 'Wurfwaffe, Vielseitig' } },
  }),
];

// ---------------------------------------------------------------- Nachgebaut wie eine SRD-Übernahme (erfunden)

/**
 * Seiten, die so aussehen wie die aus der SRD-Übernahme (Herkunft 'srd-5.2.1', Spalten `srd521-c-…`, Arten), aber mit
 * erfundenen Namen und ohne Buchtext: Klasse „Wächter“ mit Kampfstil (Seiten einer Talentkategorie) und
 * Waffenmeisterschaft (Anzahl aus einer Spalte), Textkarten aus dem Stufen-Block, Spezies „Steinvolk“ mit RK-Formel und
 * Wahl aus Seiten einer Art, Hintergrund „Gelehrter“ mit einem Talent, das Zauber einer anderen Klasse wählt.
 */
export const WAECHTER = 'tw-srd-waechter';
export const STEINVOLK = 'tw-srd-steinvolk';
export const GELEHRTER = 'tw-srd-gelehrter';
export const EINGEWEIHTER = 'tw-srd-eingeweihter';
export const RUNE_KIND = 'tw-kind-rune';
const SRD = 'srd-5.2.1';

export const SRD_LIKE_WORLD: RulesPage[] = [
  page({
    id: WAECHTER,
    title: 'Wächter',
    parentId: 'tw-klassen',
    order: 2,
    source: SRD,
    kindIds: ['tw-kind-klasse'],
    rules: [
      rule(WAECHTER, {
        variant: 'class',
        hitDie: 10,
        primary: ['str'],
        spellcasting: null,
        subclassLevel: 3,
        effects: [
          { t: 'prof', what: 'save', ids: ['str', 'con'] },
          { t: 'prof', what: 'armor', ids: ['light', 'medium', 'heavy', 'shield'] },
          { t: 'prof', what: 'weapon', ids: ['simple', 'martial'] },
        ],
        choices: [{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['athletics', 'history', 'insight', 'intimidation', 'perception', 'survival'] } }],
        equipment: [
          { id: 'A', items: [{ page: 'tw-srd-kettenpanzer', name: 'Kettenpanzer', qty: 1 }, { page: 'tw-srd-schild', name: 'Schild', qty: 1 }, { page: 'tw-srd-langklinge', name: 'Langklinge', qty: 1 }], gold: 4 },
          { id: 'B', items: [], gold: 155 },
        ],
      }),
    ],
    levels: {
      title: 'Wächter',
      first: 1,
      last: 20,
      columns: [
        { id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true },
        { id: 'srd521-c-features', name: 'Merkmale', type: 'refs' },
        { id: 'srd521-c-weapon-mastery', name: 'Waffenmeisterschaft', type: 'number' },
      ],
      rows: [
        { level: 1, cells: { 'srd521-c-pb': 2, 'srd521-c-features': [{ id: 'tw-srd-kampfstil', label: 'Kampfstil' }, { id: 'tw-srd-zweiter-atem', label: 'Zweiter Atem' }, { id: 'tw-srd-meisterschaft', label: 'Waffenmeisterschaft' }], 'srd521-c-weapon-mastery': 3 } },
        { level: 2, cells: { 'srd521-c-pb': 2, 'srd521-c-weapon-mastery': 3 } },
        { level: 4, cells: { 'srd521-c-pb': 2, 'srd521-c-weapon-mastery': 4 } },
        { level: 5, cells: { 'srd521-c-pb': 3, 'srd521-c-features': [{ id: 'tw-srd-zusatzangriff', label: 'Zusatzangriff' }], 'srd521-c-weapon-mastery': 4 } },
      ],
    },
  }),
  page({
    id: 'tw-srd-kampfstil',
    title: 'Kampfstil',
    parentId: WAECHTER,
    order: 1,
    source: SRD,
    rules: [rule('tw-srd-kampfstil', { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'stil', label: 'Kampfstil', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'fighting-style' } }] })],
  }),
  page({
    id: 'tw-srd-meisterschaft',
    title: 'Waffenmeisterschaft',
    parentId: WAECHTER,
    order: 2,
    source: SRD,
    rules: [
      rule('tw-srd-meisterschaft', {
        variant: 'feature',
        levels: [1],
        effects: [],
        choices: [{ id: 'waffen', label: 'Waffen', count: { column: 'srd521-c-weapon-mastery' }, from: { from: 'weapons', mastery: true } }],
      }),
    ],
  }),
  page({ id: 'tw-srd-zweiter-atem', title: 'Zweiter Atem', parentId: WAECHTER, order: 3, source: SRD }),
  page({ id: 'tw-srd-zusatzangriff', title: 'Zusatzangriff', parentId: WAECHTER, order: 4, source: SRD }),

  page({ id: 'tw-srd-kampfstile', title: 'Kampfstile', parentId: 'tw-talente', order: 5, source: SRD }),
  page({
    id: 'tw-srd-verteidigung',
    title: 'Verteidigung',
    parentId: 'tw-srd-kampfstile',
    source: SRD,
    rules: [rule('tw-srd-verteidigung', { variant: 'feat', category: 'fighting-style', prerequisite: 'Kampfstil', repeatable: false, choices: [], effects: [{ t: 'acBonus', amount: 1, armored: true }] })],
  }),
  page({
    id: 'tw-srd-schuetze',
    title: 'Schütze',
    parentId: 'tw-srd-kampfstile',
    order: 1,
    source: SRD,
    rules: [rule('tw-srd-schuetze', { variant: 'feat', category: 'fighting-style', prerequisite: 'Kampfstil', repeatable: false, choices: [], effects: [{ t: 'note', text: 'Bonus auf Fernkampfangriffe selbst eintragen.' }] })],
  }),

  page({
    id: STEINVOLK,
    title: 'Steinvolk',
    parentId: 'tw-spezies',
    order: 1,
    source: SRD,
    rules: [
      rule(STEINVOLK, { variant: 'species', size: ['medium'], speed: 7.5, creatureType: 'Humanoide', choices: [], effects: [{ t: 'prof', what: 'language', ids: ['dwarvish'] }] }),
      { id: `${STEINVOLK}-rule-steinhaut`, title: 'Steinhaut', rule: { variant: 'feature', levels: [1], choices: [], effects: [{ t: 'acBase', base: 13, abilities: ['dex'], shield: true }, { t: 'resist', damage: ['poison'] }] } },
      {
        id: `${STEINVOLK}-rule-rune`,
        title: 'Runenzeichen',
        rule: { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'rune', label: 'Rune', count: 1, from: { from: 'pages', kind: RUNE_KIND } }] },
      },
    ],
  }),
  page({ id: 'tw-runen', title: 'Runen', parentId: 'tw-spezies', order: 2 }),
  page({
    id: 'tw-rune-glut',
    title: 'Glutrune',
    parentId: 'tw-runen',
    kindIds: [RUNE_KIND],
    rules: [rule('tw-rune-glut', { variant: 'feature', levels: [1], choices: [], effects: [{ t: 'resist', damage: ['fire'] }] })],
  }),
  page({
    id: 'tw-rune-frost',
    title: 'Frostrune',
    parentId: 'tw-runen',
    order: 1,
    kindIds: [RUNE_KIND],
    rules: [rule('tw-rune-frost', { variant: 'feature', levels: [1], choices: [], effects: [{ t: 'resist', damage: ['cold'] }] })],
  }),

  page({
    id: GELEHRTER,
    title: 'Gelehrter',
    parentId: 'tw-hintergruende',
    order: 1,
    source: SRD,
    rules: [
      rule(GELEHRTER, {
        variant: 'background',
        abilities: ['int', 'wis', 'cha'],
        feat: { page: EINGEWEIHTER, param: STURMRUFER },
        effects: [{ t: 'prof', what: 'skill', ids: ['arcana', 'history'] }],
        choices: [{ id: 'werkzeug', label: 'Werkzeug', count: 1, from: { from: 'tools', only: ['calligraphers-supplies', 'cartographers-tools'] } }],
        equipment: [{ id: 'A', items: [{ name: 'Tintenfass', qty: 1 }], gold: 10 }, { id: 'B', items: [], gold: 50 }],
      }),
    ],
  }),
  page({
    id: EINGEWEIHTER,
    title: 'Eingeweihter',
    parentId: 'tw-talente',
    order: 2,
    source: SRD,
    rules: [
      rule(EINGEWEIHTER, {
        variant: 'feat',
        category: 'origin',
        prerequisite: '',
        repeatable: true,
        effects: [],
        choices: [
          { id: 'tricks', label: 'Zaubertricks', count: 2, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } },
          { id: 'zauber', label: 'Zauber des 1. Grades', count: 1, from: { from: 'spells', minLevel: 1, maxLevel: 1, mode: 'prepared' } },
        ],
      }),
    ],
  }),

  page({ id: 'tw-srd-kettenpanzer', title: 'Kettenpanzer', area: 'items', source: SRD, item: { kind: 'armor', armor: { type: 'heavy', base: 16, dexMax: 0, strength: 13, stealthDisadvantage: true } } }),
  page({ id: 'tw-srd-schild', title: 'Schild', area: 'items', source: SRD, item: { kind: 'armor', armor: { type: 'shield', base: 0, dexMax: 0, bonus: 2 } } }),
  page({
    id: 'tw-srd-langklinge',
    title: 'Langklinge',
    area: 'items',
    source: SRD,
    item: { kind: 'weapon', weapon: { category: 'martial', ranged: false, mastery: 'Auslaugen', damage: '1W8 Hieb', properties: 'Vielseitig' } },
  }),
  page({
    id: 'tw-srd-dolch',
    title: 'Dolch',
    area: 'items',
    source: SRD,
    item: { kind: 'weapon', weapon: { category: 'simple', ranged: false, mastery: 'Einkerben', damage: '1W4 Stich', properties: 'Finesse, Leicht' } },
  }),
];

/** Beide Testwelten zusammen (eigene und SRD-artige Seiten in einem Regelwerk). */
export const FULL_WORLD: RulesPage[] = [...RULES_WORLD, ...SRD_LIKE_WORLD];

// ---------------------------------------------------------------- Aufstieg und Klassenkombination (erfunden)

/**
 * Weitere Klassen für Aufstieg und Klassenkombination (Vertrag „Aufstieg, Klassenkombination, Zauber“, 6):
 * „Klingenwächter“ (W10, Stä oder Ges, ohne Zauber; Unterklasse „Eisenschwur“ ab 3, Attributswerterhöhung 4 und 8,
 * Zusatzangriff 5), „Runenleser“ (W6, Int, volle Zauberklasse), „Dornenpfad“ (W10, Stä und Wei, halbe Zauberklasse,
 * Plätze bis 5. Grad) und „Paktbinder“ (W8, Cha, Paktmagie). Alle mit „Bei Klassenkombination“; der Sturmrufer hat
 * keine solche Angabe (Hinweis). Eigene Liste, damit die Zählungen anderer Tests (RULES_WORLD) gleich bleiben.
 */
export const KLINGENWAECHTER = 'tw-klingenwaechter';
export const EISENSCHWUR = 'tw-eisenschwur';
export const RUNENLESER = 'tw-runenleser';
export const DORNENPFAD = 'tw-dornenpfad';
export const PAKTBINDER = 'tw-paktbinder';

const pb = (l: number): number => 2 + Math.floor((l - 1) / 4);

export const LEVEL_PAGES: RulesPage[] = [
  page({
    id: KLINGENWAECHTER,
    title: 'Klingenwächter',
    parentId: 'tw-klassen',
    order: 3,
    rules: [
      rule(KLINGENWAECHTER, {
        variant: 'class',
        hitDie: 10,
        primary: ['str', 'dex'],
        spellcasting: null,
        subclassLevel: 3,
        effects: [
          { t: 'prof', what: 'save', ids: ['str', 'con'] },
          { t: 'prof', what: 'armor', ids: ['light', 'medium', 'heavy', 'shield'] },
          { t: 'prof', what: 'weapon', ids: ['simple', 'martial'] },
        ],
        choices: [{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['athletics', 'history', 'intimidation', 'perception'] } }],
        equipment: [
          { id: 'A', items: [{ page: 'tw-speer', name: 'Speer', qty: 1 }, { page: 'tw-speer', name: 'Speer', qty: 1 }, { name: 'Seil', qty: 1 }], gold: 10 },
          { id: 'B', items: [], gold: 60 },
        ],
        multiclass: {
          requires: ['str', 'dex'],
          requiresAny: true,
          minimum: 13,
          effects: [
            { t: 'prof', what: 'armor', ids: ['light', 'medium', 'shield'] },
            { t: 'prof', what: 'weapon', ids: ['martial'] },
          ],
          choices: [],
        },
      }),
    ],
    levels: {
      title: 'Klingenwächter',
      first: 1,
      last: 20,
      columns: [
        { id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true },
        { id: 'srd521-c-features', name: 'Merkmale', type: 'refs' },
      ],
      rows: [
        { level: 1, cells: { 'srd521-c-pb': pb(1), 'srd521-c-features': [{ id: 'tw-kampfgeist', label: 'Kampfgeist' }] } },
        { level: 2, cells: { 'srd521-c-pb': pb(2), 'srd521-c-features': [{ id: 'tw-tatendrang', label: 'Tatendrang' }] } },
        { level: 3, cells: { 'srd521-c-pb': pb(3) } },
        { level: 4, cells: { 'srd521-c-pb': pb(4), 'srd521-c-features': [{ id: 'tw-klingen-asi', label: 'Attributswerterhöhung' }] } },
        { level: 5, cells: { 'srd521-c-pb': pb(5), 'srd521-c-features': [{ id: 'tw-zusatzangriff', label: 'Zusatzangriff' }] } },
      ],
    },
  }),
  page({ id: 'tw-kampfgeist', title: 'Kampfgeist', parentId: KLINGENWAECHTER, order: 1 }),
  page({ id: 'tw-tatendrang', title: 'Tatendrang', parentId: KLINGENWAECHTER, order: 2 }),
  page({
    id: 'tw-klingen-asi',
    title: 'Attributswerterhöhung',
    parentId: KLINGENWAECHTER,
    order: 3,
    rules: [rule('tw-klingen-asi', { variant: 'feature', levels: [4, 8], effects: [], choices: [{ id: 'talent', label: 'Talent', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'general' } }] })],
  }),
  page({
    id: 'tw-zusatzangriff',
    title: 'Zusatzangriff',
    parentId: KLINGENWAECHTER,
    order: 4,
    rules: [rule('tw-zusatzangriff', { variant: 'feature', levels: [5], choices: [], effects: [{ t: 'extraAttack', count: 2 }] })],
  }),
  page({ id: EISENSCHWUR, title: 'Eisenschwur', parentId: KLINGENWAECHTER, order: 10, rules: [rule(EISENSCHWUR, { variant: 'subclass', choices: [], effects: [] })] }),
  page({
    id: 'tw-eisenhaut',
    title: 'Eisenhaut',
    parentId: EISENSCHWUR,
    rules: [rule('tw-eisenhaut', { variant: 'feature', levels: [3], choices: [], effects: [{ t: 'acBonus', amount: 1 }] })],
  }),

  page({
    id: RUNENLESER,
    title: 'Runenleser',
    parentId: 'tw-klassen',
    order: 4,
    rules: [
      rule(RUNENLESER, {
        variant: 'class',
        hitDie: 6,
        primary: ['int'],
        spellcasting: 'int',
        subclassLevel: 3,
        effects: [{ t: 'prof', what: 'save', ids: ['int', 'wis'] }],
        choices: [{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['arcana', 'history', 'investigation'] } }],
        equipment: [{ id: 'A', items: [], gold: 55 }],
        multiclass: { requires: [], requiresAny: false, minimum: 13, effects: [], choices: [] },
      }),
    ],
    levels: {
      title: 'Runenleser',
      first: 1,
      last: 20,
      columns: [
        { id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true },
        { id: 'srd521-c-features', name: 'Merkmale', type: 'refs' },
        { id: 'srd521-c-cantrips', name: 'Zaubertricks', type: 'number' },
        ...[1, 2, 3, 4, 5, 6].map((g) => ({ id: `srd521-c-slot-${g}`, name: `Zauberplätze ${g}. Grad`, type: 'number' as const })),
      ],
      rows: [
        { level: 1, cells: { 'srd521-c-pb': 2, 'srd521-c-features': [{ id: 'tw-runenzauber', label: 'Runenzauber' }], 'srd521-c-cantrips': 3, 'srd521-c-slot-1': 2 } },
        { level: 2, cells: { 'srd521-c-pb': 2, 'srd521-c-cantrips': 3, 'srd521-c-slot-1': 3 } },
        { level: 3, cells: { 'srd521-c-pb': 2, 'srd521-c-cantrips': 3, 'srd521-c-slot-1': 4, 'srd521-c-slot-2': 2 } },
        { level: 11, cells: { 'srd521-c-pb': 4, 'srd521-c-cantrips': 5, 'srd521-c-slot-1': 4, 'srd521-c-slot-2': 3, 'srd521-c-slot-3': 3, 'srd521-c-slot-4': 3, 'srd521-c-slot-5': 2, 'srd521-c-slot-6': 1 } },
      ],
    },
  }),
  page({
    id: 'tw-runenzauber',
    title: 'Runenzauber',
    parentId: RUNENLESER,
    order: 1,
    rules: [rule('tw-runenzauber', { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'cantrips', label: 'Zaubertricks', count: { column: 'srd521-c-cantrips' }, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } }] })],
  }),

  page({
    id: DORNENPFAD,
    title: 'Dornenpfad',
    parentId: 'tw-klassen',
    order: 5,
    rules: [
      rule(DORNENPFAD, {
        variant: 'class',
        hitDie: 10,
        primary: ['str', 'wis'],
        spellcasting: 'wis',
        subclassLevel: 3,
        effects: [
          { t: 'prof', what: 'save', ids: ['wis', 'cha'] },
          { t: 'prof', what: 'armor', ids: ['light', 'medium', 'heavy', 'shield'] },
          { t: 'prof', what: 'weapon', ids: ['simple', 'martial'] },
        ],
        choices: [{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['athletics', 'insight', 'medicine'] } }],
        equipment: [],
        multiclass: {
          requires: ['str', 'wis'],
          requiresAny: false,
          minimum: 13,
          effects: [
            { t: 'prof', what: 'armor', ids: ['light', 'medium', 'shield'] },
            { t: 'prof', what: 'weapon', ids: ['martial'] },
          ],
          choices: [{ id: 'mc-skills', label: 'Fertigkeit', count: 1, from: { from: 'skills', only: ['athletics', 'insight', 'medicine'] } }],
        },
      }),
    ],
    levels: {
      title: 'Dornenpfad',
      first: 1,
      last: 20,
      columns: [
        { id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true },
        ...[1, 2, 3, 4, 5].map((g) => ({ id: `srd521-c-slot-${g}`, name: `Zauberplätze ${g}. Grad`, type: 'number' as const })),
      ],
      rows: [
        { level: 1, cells: { 'srd521-c-pb': 2, 'srd521-c-slot-1': 2 } },
        { level: 2, cells: { 'srd521-c-pb': 2, 'srd521-c-slot-1': 2 } },
        { level: 3, cells: { 'srd521-c-pb': 2, 'srd521-c-slot-1': 3 } },
        { level: 5, cells: { 'srd521-c-pb': 3, 'srd521-c-slot-1': 4, 'srd521-c-slot-2': 2 } },
        { level: 17, cells: { 'srd521-c-pb': 6, 'srd521-c-slot-1': 4, 'srd521-c-slot-2': 3, 'srd521-c-slot-3': 3, 'srd521-c-slot-4': 3, 'srd521-c-slot-5': 1 } },
      ],
    },
  }),

  page({
    id: PAKTBINDER,
    title: 'Paktbinder',
    parentId: 'tw-klassen',
    order: 6,
    rules: [
      rule(PAKTBINDER, {
        variant: 'class',
        hitDie: 8,
        primary: ['cha'],
        spellcasting: 'cha',
        subclassLevel: 3,
        effects: [{ t: 'prof', what: 'save', ids: ['wis', 'cha'] }, { t: 'prof', what: 'armor', ids: ['light'] }],
        choices: [],
        equipment: [],
        multiclass: { requires: ['cha'], requiresAny: false, minimum: 13, effects: [{ t: 'prof', what: 'armor', ids: ['light'] }], choices: [] },
      }),
    ],
    levels: {
      title: 'Paktbinder',
      first: 1,
      last: 20,
      columns: [
        { id: 'srd521-c-pb', name: 'Übungsbonus', type: 'number', sign: true },
        { id: 'srd521-c-pact-slots', name: 'Zauberplätze', type: 'number' },
        { id: 'srd521-c-slot-level', name: 'Grad der Plätze', type: 'number' },
      ],
      rows: [
        { level: 1, cells: { 'srd521-c-pb': 2, 'srd521-c-pact-slots': 1, 'srd521-c-slot-level': 1 } },
        { level: 2, cells: { 'srd521-c-pb': 2, 'srd521-c-pact-slots': 2, 'srd521-c-slot-level': 1 } },
        { level: 3, cells: { 'srd521-c-pb': 2, 'srd521-c-pact-slots': 2, 'srd521-c-slot-level': 2 } },
      ],
    },
  }),

  page({ id: 'tw-runenblick', title: 'Runenblick', area: 'spells', spell: { level: 0, classes: [RUNENLESER] } }),
  page({ id: 'tw-glyphe', title: 'Glyphe', area: 'spells', spell: { level: 0, classes: [RUNENLESER] } }),
  page({ id: 'tw-funkenrune', title: 'Funkenrune', area: 'spells', spell: { level: 0, classes: [RUNENLESER] } }),
  page({ id: 'tw-schildrune', title: 'Schildrune', area: 'spells', spell: { level: 1, classes: [RUNENLESER] } }),
];

/** Testwelt für Aufstieg und Klassenkombination: RULES_WORLD und die weiteren Klassen. */
export const LEVEL_WORLD: RulesPage[] = [...RULES_WORLD, ...LEVEL_PAGES];
