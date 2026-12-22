// Feste Angaben für die Regelbausteine des SRD 5.2.1 (scripts/srd/regelbausteine.mjs), von Hand gelesen.
//
// Hier steht nur Aufbau (Wahlen, Wirkungen, Kennungen) – kein Buchtext. Hinweise (`note`) sind kurze eigene Worte.
// Alles, was sich aus den Feldern der Einträge sicher lesen lässt (Trefferwürfel, Rettungswürfe, Fertigkeiten,
// Rüstung, Startausrüstung …), liest der Umsetzer selbst; hier steht nur, was der Text sagt und kein Feld trägt.
// Kennungen sind SRD-Kennungen (`srd-5.2.1:…`); die Übernahme macht daraus Seitenkennungen.

import { beastEntries, beastLevel, beastSlug } from './tiergestalten.mjs';

export const SRC = 'srd-5.2.1';
export const S = (slug) => `${SRC}:spells:${slug}`;
export const CLS = (slug) => `${SRC}:classes:${slug}`;

/** Die 18 Fertigkeiten (Kennungen wie SKILLS in src/domain/sheet.ts, Namen wie im deutschen Text). */
export const SKILLS = {
  Akrobatik: 'acrobatics', 'Mit Tieren umgehen': 'animal-handling', 'Arkane Kunde': 'arcana', Athletik: 'athletics',
  Täuschen: 'deception', Geschichte: 'history', 'Motiv erkennen': 'insight', Einschüchtern: 'intimidation',
  Nachforschungen: 'investigation', Heilkunde: 'medicine', Naturkunde: 'nature', Wahrnehmung: 'perception',
  Auftreten: 'performance', Überzeugen: 'persuasion', Religion: 'religion', Fingerfertigkeit: 'sleight-of-hand',
  Heimlichkeit: 'stealth', Überlebenskunst: 'survival',
};

/** Schadensarten (Kennungen wie DAMAGE_TYPES in src/domain/ruleBlocks.ts). */
export const DAMAGE = {
  Säure: 'acid', Wucht: 'bludgeoning', Kälte: 'cold', Feuer: 'fire', Energie: 'force', Blitz: 'lightning',
  Nekrotisch: 'necrotic', Stich: 'piercing', Gift: 'poison', Psychisch: 'psychic', Gleißend: 'radiant', Hieb: 'slashing',
  Schall: 'thunder',
};

/** Handwerkszeug (Werkzeuge der Handwerker) – für „eine Art von Handwerkszeug“. */
export const ARTISAN_TOOLS = [
  'alchemists-supplies', 'brewers-supplies', 'calligraphers-supplies', 'carpenters-tools', 'cartographers-tools',
  'cobblers-tools', 'cooks-utensils', 'glassblowers-tools', 'jewelers-tools', 'leatherworkers-tools', 'masons-tools',
  'painters-supplies', 'potters-tools', 'smiths-tools', 'tinkers-tools', 'weavers-tools', 'woodcarvers-tools',
];

/** Namen in der Startausrüstung, die anders heißen als die Seite (Name wie gedruckt → Slug der Ausrüstung). */
export const ITEM_ALIASES = {
  Reisekleidung: 'clothes-travelers',
  'Feine Kleidung': 'clothes-fine',
};

const castAbility = (id = 'ability') => ({
  id,
  label: 'Zauberattribut',
  count: 1,
  from: {
    from: 'list',
    options: [
      { id: 'int', label: 'Intelligenz', effects: [] },
      { id: 'wis', label: 'Weisheit', effects: [] },
      { id: 'cha', label: 'Charisma', effects: [] },
    ],
  },
});

const cantripsOf = (cls, count, ability) => ({
  id: 'cantrips',
  label: 'Zaubertricks',
  count,
  from: { from: 'spells', classPage: CLS(cls), minLevel: 0, maxLevel: 0, mode: 'known', ...(ability ? { ability } : {}) },
});

const fightingStyle = (id = 'style', label = 'Kampfstil') => ({
  id,
  label,
  count: 1,
  from: { from: 'pages', variant: 'feat', featCategory: 'fighting-style' },
});

const mastery = (count) => ({ id: 'mastery', label: 'Waffenmeisterschaft', count, from: { from: 'weapons', mastery: true } });
const expertise = (count, only) => ({ id: 'expertise', label: 'Expertise', count, from: { from: 'skills', expertise: true, ...(only ? { only } : {}) } });
const languages = (count, id = 'languages') => ({ id, label: 'Sprachen', count, from: { from: 'languages' } });
const known = (slug, level) => ({ t: 'spell', spell: S(slug), mode: 'known', ...(level ? { level } : {}) });
const prepared = (slug, level) => ({ t: 'spell', spell: S(slug), mode: 'prepared', ...(level ? { level } : {}) });
const abilityBoost = (only, max) => ({
  id: 'ability',
  label: 'Attributswert',
  count: 1,
  from: { from: 'abilities', amount: 1, max, ...(only ? { only } : {}) },
});

// Kurzformen für Nutzungen, Aktionen und Hinweise (eigene Worte, kein Buchtext).
const uses = (id, label, count, rest = 'long', more = {}) => ({ t: 'uses', id, label, count, rest, ...more });
const act = (activation, usesId) => ({ t: 'action', activation, ...(usesId ? { uses: usesId } : {}) });
const hint = (text) => ({ t: 'note', text });
/** Wert aus einer Spalte der Klassentabelle (Kampfrausch-Schaden, Kampfkunst-Würfel …) auf Karte und Aktion. */
/** Bonus auf Würfe (Wirkung 'checkBonus'); `more` = ids, min, onlyUnproficient, hint. */
const checkBonus = (on, amount, more = {}) => ({ t: 'checkBonus', on, amount, ...more });
/** Vorteil (Wirkung 'advantage'); ids fehlt = alle. */
const advantage = (on, ids) => ({ t: 'advantage', on, ...(ids ? { ids } : {}) });
const col = (column, label, die) => ({ t: 'columnValue', column, label, ...(die ? { die } : {}) });
/** Rettungswurf-SG des Merkmals: 8 + Mod + ÜB (`ability`: Attribut oder 'spell' = Zauber-SG); `save` = Rettungswurf des Ziels. */
const dc = (ability, save) => ({ t: 'saveDc', ability, ...(save ? { save } : {}) });
/** Temporäre TP bzw. Heilung als Knopf am Bogen ('tempHp'/'healFrom', ruleBlocks.ts GainSpec). */
const tempHp = (spec) => ({ t: 'tempHp', ...spec });
const healFrom = (spec) => ({ t: 'healFrom', ...spec });
/** Nutzung `target` zurückholen gegen einen Platz ab Grad `slotMin` bzw. `cost` aus dem Vorrat `uses` ('refill'). */
const refillSlot = (target, slotMin, pact) => ({ t: 'refill', target, by: { slotMin, ...(pact ? { pact: true } : {}) } });
const refillPool = (target, pool, cost = 1, amount) => ({ t: 'refill', target, by: { uses: pool, cost }, ...(amount ? { amount } : {}) });
/** Dasselbe, eigentlich erst, wenn keine Nutzung mehr übrig ist (nur ein Hinweis). */
const whenEmpty = (refill) => ({ ...refill, empty: true });
/** Schaden eines Merkmals ohne Angriffswurf, antippbar zum Würfeln ('damageFrom'). */
const damageFrom = (spec) => ({ t: 'damageFrom', ...spec });
/** Zauberplätze zurückholen ('slotRecovery'). */
const recover = (spec) => ({ t: 'slotRecovery', ...spec });
/** Möglichkeit mit Preis als eigene Aktion ('optionAction'); `pool` = Vorrat, `n` = Kosten, `text` = kurzer Hinweis. */
const optAct = (name, activation, pool, n = 1, text) => ({ t: 'optionAction', name, activation, ...(pool ? { cost: { uses: pool, n } } : {}), ...(text ? { text } : {}) });
/** Tiergestalten zur Wahl: Tiere bis HG 1 aus dem SRD (Werte in src/domain/beastData.ts); die Stufe ist nur ein Hinweis. */
const formChoice = (id, label, count, at) => ({
  id,
  label,
  count,
  at,
  from: { from: 'list', options: beastEntries().map((e) => ({ id: beastSlug(e), label: e.name, text: `HG ${e.cr} · RK ${e.ac} · ${e.speed}`, effects: [], ...(beastLevel(e) > 2 ? { minLevel: beastLevel(e) } : {}) })) },
});
/** Zauberbuch-Zauber einer Schule (Schulmeister-Merkmale des Magiers): 2 bis Grad 2, dann je neuem Grad einer. */
const savantChoices = (school) => {
  const from = (maxLevel) => ({ from: 'spells', classPage: CLS('wizard'), minLevel: 1, maxLevel, mode: 'known', schools: [school] });
  return [
    { id: 'spellbook', label: `Zauberbuch (${school})`, count: 2, at: [3], from: from(2) },
    { id: 'spellbook-2', label: `Zauberbuch (${school}, neuer Grad)`, count: 1, at: [5, 7, 9, 11, 13, 15, 17], from: from(9) },
  ];
};
/** Raffinierter Schlag: Kosten in Würfeln des Hinterhältigen Angriffs (die Zeile würfelt die übrigen); `save` = Rettungswurf des Ziels. */
const cunning = (name, dice, save) => ({ ...optAct(name, 'other', null, 0, `kostet ${dice} Hinterhältiger Angriff`), ...(save ? { save } : {}), takes: { column: 'sneak-attack', n: Number(/^\d+/.exec(dice)[0]) } });
/** Eine Möglichkeit ohne Preis, bei der das Ziel einen Rettungswurf macht. */
const savingAct = (name, save, text) => ({ ...optAct(name, 'other', null, 0, text), ...(save ? { save } : {}) });
/** Zauber immer vorbereitet, dazu einmal je Rast ohne Zauberplatz (eigene Nutzung). */
const freeSpell = (slug, id, label, rest = 'long') => [{ ...prepared(slug), uses: id }, uses(id, label, 1, rest)];
/** Angriffe mit anderem Attribut oder Würfel ('attackStyle'); Waffenarten in ruleBlocks.ts STYLE_WEAPONS. */
const attackStyle = (weapons, spec) => ({ t: 'attackStyle', weapons, ...spec });
/** Zusätzlicher Schaden ('extraDamage'); mit `note` unter einer Bedingung = eigene Zeile zum Würfeln. */
const extraDamage = (on, spec) => ({ t: 'extraDamage', on, ...spec });
/** Dasselbe mit mehr Würfeln ab weiteren Stufen: [[Würfel, Stufe], …]. */
const scaledDamage = (on, spec, steps) => steps.map(([dice, level]) => ({ ...extraDamage(on, { dice, ...spec }), ...(level ? { level } : {}) }));
/** Bonus auf Zauber ('spellBonus'): Schaden, Heilung, SG oder Angriff. */
/** Läuft, solange es eingeschaltet ist (Wirkung 'while', docs/charakterbau.md „Läuft gerade“); `spec` = minutes, until, by … */
const running = (id, spec, ...effects) => ({ t: 'while', id, ...spec, effects });
const PHYSICAL = ['bludgeoning', 'piercing', 'slashing'];
const resist = (...damage) => ({ t: 'resist', damage });
const spellBonus = (to, spec) => ({ t: 'spellBonus', to, ...spec });
/** Zauber ohne Zauberplatz ('spellCast'); ohne `uses` beliebig oft. */
const atWill = (slug, note, more = {}) => [prepared(slug), { t: 'spellCast', spell: S(slug), ...(note ? { note } : {}), ...more }];
/** Mehr Bewegung ohne schwere Rüstung ('speedUnarmored'). */
const fastMeters = (meters) => ({ t: 'speedUnarmored', meters, armor: 'light' });
/** Wahl aus benannten Möglichkeiten mit eigenen Wirkungen. */
const effectChoice = (id, label, options) => ({ id, label, count: 1, from: { from: 'list', options: options.map(([oid, olabel, effects]) => ({ id: oid, label: olabel, effects })) } });
const DAMAGE_LABEL = Object.fromEntries(Object.entries(DAMAGE).map(([name, key]) => [key, name]));
/** Wahl einer Schadensart, gegen die man resistent ist. */
const resistChoice = (id, label, keys) => ({
  id,
  label,
  count: 1,
  from: { from: 'list', options: keys.map((k) => ({ id: k, label: DAMAGE_LABEL[k], effects: [{ t: 'resist', damage: [k] }] })) },
});
/** Wahl aus benannten Möglichkeiten, die nur als Hinweis auf der Karte stehen. */
const noteChoice = (id, label, options) => ({
  id,
  label,
  count: 1,
  from: { from: 'list', options: options.map(([oid, olabel, text]) => ({ id: oid, label: olabel, effects: [hint(text)] })) },
});

/**
 * Merkmale von Klassen und Unterklassen (Schlüssel: letzter Teil der Kennung, z. B. `weapon-mastery`, oder die ganze
 * Kennung ohne `srd-5.2.1:classes:` für Einzelfälle). Wert: { choices?, effects? } oder eine Funktion (klasse) → das.
 * Waffenmeisterschaft, Zauberwirken und Optionslisten (Anrufungen, Metamagie) baut der Umsetzer selbst.
 */
export const FEATURES = {
  'barbarian/unarmored-defense': { effects: [{ t: 'acBase', base: 10, abilities: ['dex', 'con'], shield: true }] },
  'monk/unarmored-defense': { effects: [{ t: 'acBase', base: 10, abilities: ['dex', 'wis'], shield: false }] },
  'barbarian/fast-movement': { effects: [fastMeters(3)] },
  'barbarian/primal-champion': { effects: [{ t: 'ability', ability: 'str', amount: 4, max: 25 }, { t: 'ability', ability: 'con', amount: 4, max: 25 }] },
  'monk/body-and-mind': { effects: [{ t: 'ability', ability: 'dex', amount: 4, max: 25 }, { t: 'ability', ability: 'wis', amount: 4, max: 25 }] },
  'ranger/roving': {
    effects: [
      fastMeters(3),
      { t: 'speedEqual', mode: 'climb', factor: 1 },
      { t: 'speedEqual', mode: 'swim', factor: 1 },
    ],
  },
  'rogue/thief/second-story-work': { effects: [{ t: 'speedEqual', mode: 'climb', factor: 1 }] },
  'fighter/fighting-style': { choices: [fightingStyle()] },
  'fighter/champion/additional-fighting-style': { choices: [fightingStyle()] },
  'paladin/fighting-style': {
    choices: [{
      id: 'style',
      label: 'Kampfstil',
      count: 1,
      from: {
        from: 'list',
        options: [
          { id: 'feat', label: 'Kampfstil-Talent', effects: [], choices: [fightingStyle('style-feat', 'Talent')] },
          { id: 'blessed-warrior', label: 'Gesegneter Krieger', effects: [], choices: [{ ...cantripsOf('cleric', 2, 'cha'), id: 'blessed-cantrips' }] },
        ],
      },
    }],
  },
  'ranger/fighting-style': {
    choices: [{
      id: 'style',
      label: 'Kampfstil',
      count: 1,
      from: {
        from: 'list',
        options: [
          { id: 'feat', label: 'Kampfstil-Talent', effects: [], choices: [fightingStyle('style-feat', 'Talent')] },
          { id: 'druidic-warrior', label: 'Druidischer Krieger', effects: [], choices: [{ ...cantripsOf('druid', 2, 'wis'), id: 'druidic-cantrips' }] },
        ],
      },
    }],
  },
  'bard/expertise': { choices: [expertise(2)] },
  'rogue/expertise': { choices: [expertise(2)] },
  'ranger/expertise': { choices: [expertise(2)] },
  'wizard/scholar': { choices: [expertise(1, ['arcana', 'history', 'medicine', 'investigation', 'nature', 'religion'])] },
  'ranger/deft-explorer': { choices: [expertise(1), languages(2)] },
  'rogue/thieves-cant': { effects: [{ t: 'prof', what: 'language', ids: ['thieves-cant'] }], choices: [languages(1)] },
  'druid/druidic': { effects: [{ t: 'prof', what: 'language', ids: ['druidic'] }, prepared('speak-with-animals')] },
  'ranger/favored-enemy': {
    effects: [
      { ...prepared('hunters-mark'), uses: 'favored-enemy' },
      { t: 'uses', id: 'favored-enemy', label: 'Ohne Zauberplatz', count: { column: 'favored-enemy' }, rest: 'long' },
    ],
  },
  'cleric/divine-order': {
    choices: [{
      id: 'order',
      label: 'Göttliche Ordnung',
      count: 1,
      from: {
        from: 'list',
        options: [
          { id: 'protector', label: 'Beschützer', effects: [{ t: 'prof', what: 'weapon', ids: ['martial'] }, { t: 'prof', what: 'armor', ids: ['heavy'] }] },
          {
            id: 'thaumaturge',
            label: 'Thaumaturg',
            effects: [checkBonus('skill', { ability: 'wis' }, { ids: ['arcana', 'religion'], min: 1 })],
            choices: [{ ...cantripsOf('cleric', 1), id: 'order-cantrip', label: 'Zusätzlicher Zaubertrick' }],
          },
        ],
      },
    }],
  },
  'druid/primal-order': {
    choices: [{
      id: 'order',
      label: 'Urtümliche Ordnung',
      count: 1,
      from: {
        from: 'list',
        options: [
          {
            id: 'magician',
            label: 'Magier',
            effects: [checkBonus('skill', { ability: 'wis' }, { ids: ['arcana', 'nature'], min: 1 })],
            choices: [{ ...cantripsOf('druid', 1), id: 'order-cantrip', label: 'Zusätzlicher Zaubertrick' }],
          },
          { id: 'warden', label: 'Wächter', effects: [{ t: 'prof', what: 'weapon', ids: ['martial'] }, { t: 'prof', what: 'armor', ids: ['medium'] }] },
        ],
      },
    }],
  },
  'bard/college-of-lore/bonus-proficiencies': { choices: [{ id: 'skills', label: 'Fertigkeiten', count: 3, from: { from: 'skills' } }] },
  'sorcerer/draconic-sorcery/draconic-resilience': {
    effects: [{ t: 'hpPerLevel', amount: 1 }, { t: 'acBase', base: 10, abilities: ['dex', 'cha'], shield: true }],
  },
  // Spielen mit dem Bogen: begrenzte Nutzungen, Aktionen, Angriffe je Aktion, Rettungswurf-Hinweise (eigene Worte).
  'barbarian/rage': {
    effects: [
      { t: 'uses', id: 'rage', label: 'Kampfrausch', count: { column: 'rages' }, rest: 'long', shortRegain: 1 },
      { t: 'action', activation: 'bonus', uses: 'rage' },
      col('rage-damage', 'Schadensbonus'),
      running('rage', { minutes: 10, ends: 'incapacitated', noConcentration: true },
        extraDamage('strength', { column: 'rage-damage' }), advantage('ability', ['str']), advantage('save', ['str']), resist(...PHYSICAL),
        hint('Du kannst keine Zauber wirken.')),
    ],
  },
  'barbarian/relentless-rage': { effects: [{ t: 'zeroHp', uses: 'relentless-rage', hp: { classLevel: 2 }, save: { ability: 'con', dc: 10, step: 5 }, running: 'rage' }] },
  'barbarian/persistent-rage': {
    effects: [uses('persistent-rage', 'Anhaltender Kampfrausch', 1), optAct('Kampfrausch auffüllen', 'other', 'persistent-rage', 1, 'beim Auswürfeln der Initiative'), { t: 'usesRefill', uses: 'persistent-rage', target: 'rage', initiative: true }],
  },
  'barbarian/reckless-attack': { effects: [{ t: 'action', activation: 'other' }, running('reckless', { until: 'turn' }, { t: 'attackMode', way: 'advantage', with: 'strength' }, hint('Angriffe gegen dich sind ebenfalls im Vorteil.'))] },
  'barbarian/path-of-the-berserker/mindless-rage': { effects: [running('mindless', { during: CLS('barbarian/rage') }, { t: 'conditionImmune', conditions: ['charmed', 'frightened'] })] },
  'barbarian/danger-sense': { effects: [{ ...advantage('save', ['dex']), able: true }] },
  'bard/bardic-inspiration': {
    effects: [
      { t: 'uses', id: 'bardic-inspiration', label: 'Bardische Inspiration', count: { ability: 'cha' }, rest: 'long' },
      { t: 'action', activation: 'bonus', uses: 'bardic-inspiration' },
      col('bardic-die', 'Inspirationswürfel'),
    ],
  },
  'bard/font-of-inspiration': { effects: [{ t: 'uses', id: 'bardic-inspiration', label: 'Bardische Inspiration', count: { ability: 'cha' }, rest: 'short' }, refillSlot('bardic-inspiration', 1)] },
  'cleric/channel-divinity': {
    effects: [
      { t: 'uses', id: 'channel-divinity', label: 'Göttliche Macht fokussieren', count: { column: 'channel-divinity' }, rest: 'long', shortRegain: 1 },
      dc('spell'),
      ...[['1W8'], ['2W8', 7], ['3W8', 13], ['4W8', 18]].map(([dice, level]) => ({ ...healFrom({ dice, bonus: [{ ability: 'wis' }], uses: 'channel-divinity', activation: 'action', label: 'Göttlicher Funke', others: true }), ...(level ? { level } : {}) })),
      ...[['1W8'], ['2W8', 7], ['3W8', 13], ['4W8', 18]].map(([dice, level]) => ({ ...damageFrom({ dice, bonus: 'wis', damage: ['radiant', 'necrotic'], save: 'con', half: true, at: 'Göttlicher Funke', label: 'Göttlicher Funke' }), ...(level ? { level } : {}) })),
      optAct('Untote vertreiben', 'action', 'channel-divinity', 1),
    ],
  },
  'paladin/channel-divinity': {
    effects: [
      { t: 'uses', id: 'channel-divinity', label: 'Göttliche Macht fokussieren', count: { column: 'channel-divinity' }, rest: 'long', shortRegain: 1 },
      optAct('Göttliches Gespür', 'bonus', 'channel-divinity', 1),
    ],
  },
  'paladin/lay-on-hands': {
    effects: [
      { t: 'uses', id: 'lay-on-hands', label: 'Heilvorrat (TP)', count: { perLevel: 5 }, rest: 'long' },
      { t: 'action', activation: 'bonus', uses: 'lay-on-hands', heal: { mode: 'points', cure: { conditions: ['poisoned'], cost: 5 } } },
    ],
  },
  'paladin/aura-of-protection': { effects: [{ t: 'saveBonusAbility', ability: 'cha', saves: 'all', min: 1 }, hint('Gilt auch für Verbündete in der Aura; nicht, solange du kampfunfähig bist.')] },
  'druid/wild-shape': {
    effects: [
      { t: 'uses', id: 'wild-shape', label: 'Tiergestalt', count: { column: 'wild-shape' }, rest: 'long', shortRegain: 1 },
      { t: 'action', activation: 'bonus', uses: 'wild-shape' },
      // Halbe Druidenstufe in Stunden; genau genug für die Rasten. Zaubern in Tiergestalt ab Stufe 18 (Tierzauber).
      ...[[60, 2], [120, 4], [540, 18]].map(([minutes, level]) => ({
        ...running('wild-shape', { minutes, ends: 'incapacitated', pick: { what: 'form', choice: 'forms', temp: 1 } }, { t: 'form' }, hint(level < 18 ? 'Keine Zauber wirken; die Konzentration bleibt.' : 'Zauber gehen, außer mit teurer oder verbrauchter Materialkomponente.')),
        level,
      })),
    ],
    choices: [formChoice('forms', 'Bekannte Gestalten', 4, [2]), formChoice('forms-2', 'Bekannte Gestalten (weitere)', 2, [4, 8])],
  },
  'fighter/second-wind': {
    effects: [
      { t: 'uses', id: 'second-wind', label: 'Durchschnaufen', count: { column: 'second-wind' }, rest: 'long', shortRegain: 1 },
      { t: 'action', activation: 'bonus', uses: 'second-wind', heal: { mode: 'roll', dice: '1W10', bonus: { classLevel: true } } },
    ],
  },
  'fighter/tactical-mind': { effects: [optAct('Attributswurf verbessern', 'other', 'second-wind', 1, 'nach einem Misserfolg +1W10; scheitert er trotzdem, bleibt die Nutzung')] },
  'fighter/action-surge': {
    effects: [
      { t: 'uses', id: 'action-surge', label: 'Tatendrang', count: 1, rest: 'short' },
      { t: 'uses', id: 'action-surge', label: 'Tatendrang', count: 2, rest: 'short', level: 17 },
      { t: 'action', activation: 'other', uses: 'action-surge' },
    ],
  },
  'fighter/indomitable': {
    effects: [
      { t: 'uses', id: 'indomitable', label: 'Unbeugsamkeit', count: 1, rest: 'long' },
      { t: 'uses', id: 'indomitable', label: 'Unbeugsamkeit', count: 2, rest: 'long', level: 13 },
      { t: 'uses', id: 'indomitable', label: 'Unbeugsamkeit', count: 3, rest: 'long', level: 17 },
      act('other', 'indomitable'),
      checkBonus('save', { classLevel: true }, { hint: true }),
    ],
  },
  'extra-attack': { effects: [{ t: 'extraAttack', count: 2 }] },
  'two-extra-attacks': { effects: [{ t: 'extraAttack', count: 3 }] },
  'three-extra-attacks': { effects: [{ t: 'extraAttack', count: 4 }] },
  'monk/monks-focus': {
    effects: [
      { t: 'uses', id: 'focus', label: 'Fokuspunkte', count: { column: 'focus-points' }, rest: 'short' },
      optAct('Schlaghagel', 'bonus', 'focus', 1, 'zwei waffenlose Angriffe'),
      optAct('Geduldige Verteidigung', 'bonus', 'focus', 1, 'Rückzug und Ausweichen; ohne Punkt nur Rückzug'),
      optAct('Windschritt', 'bonus', 'focus', 1, 'Rückzug und Spurt, Sprung doppelt; ohne Punkt nur Spurt'),
    ],
  },
  'monk/heightened-focus': {
    effects: [
      tempHp({ column: 'martial-arts', rolls: 2, uses: 'focus', activation: 'bonus', label: 'Geduldige Verteidigung' }),
      optAct('Schlaghagel', 'bonus', 'focus', 1, 'drei waffenlose Angriffe'),
      hint('Windschritt: mit Fokuspunkt eine bereitwillige Kreatur mitnehmen.'),
    ],
  },
  'monk/perfect-focus': { effects: [{ t: 'onInitiative', target: 'focus', refillTo: 4 }, hint('Nicht, wenn du Unglaublichen Stoffwechsel nutzt.')] },
  // ---- Werte aus der Klassentabelle (Spalten mit Text oder Bonus) und Rettungswurf-SG auf Karte und Aktion.
  'barbarian/path-of-the-berserker/frenzy': { effects: [extraDamage('strength', { column: 'rage-damage', die: 6, note: 'im Kampfrausch mit Rücksichtslosem Angriff, erstes getroffenes Ziel im Zug' })] },
  'barbarian/brutal-strike': { effects: scaledDamage('strength', { note: 'statt des Vorteils aus Rücksichtslosem Angriff, bei einem Treffer' }, [['1W10'], ['2W10', 17]]) },
  'monk/martial-arts': { effects: [col('martial-arts', 'Kampfkunst-Würfel'), attackStyle('monk', { unarmed: true, abilities: ['dex'], column: 'martial-arts', unarmored: true }), { ...optAct('Waffenloser Bonusangriff', 'bonus', undefined, 1, 'ohne Rüstung und Schild'), unarmed: true }] },
  'rogue/sneak-attack': { effects: [col('sneak-attack', 'Schaden'), extraDamage('weapon', { column: 'sneak-attack', note: 'einmal pro Zug mit Finesse- oder Fernkampfwaffe, bei Vorteil oder mit Verbündetem am Ziel' })] },
  'rogue/cunning-strike': { effects: [col('sneak-attack', 'Hinterhältiger Angriff'), dc('dex'), cunning('Fällen', '1W6', 'dex'), cunning('Gift', '1W6', 'con'), cunning('Zurückziehen', '1W6')] },
  'rogue/devious-strikes': { effects: [dc('dex'), cunning('Irritieren', '2W6', 'con'), cunning('Lahmlegen', '6W6', 'con'), cunning('Verdunkeln', '3W6', 'dex')] },
  'rogue/thief/supreme-sneak': { effects: [cunning('Heimlicher Angriff', '1W6')] },
  'bard/superior-inspiration': { effects: [col('bardic-die', 'Inspirationswürfel'), { t: 'onInitiative', target: 'bardic-inspiration', refillTo: 2 }] },
  'cleric/sear-undead': { effects: [damageFrom({ dice: '1W8', times: 'wis', damage: ['radiant'], at: 'Untote vertreiben', label: 'Untote versengen' })] },
  'druid/circle-of-the-land/lands-aid': {
    effects: [
      healFrom({ dice: '2W6', uses: 'wild-shape', activation: 'action' }),
      { ...healFrom({ dice: '3W6', uses: 'wild-shape', activation: 'action' }), level: 10 },
      { ...healFrom({ dice: '4W6', uses: 'wild-shape', activation: 'action' }), level: 14 },
      ...[['2W6'], ['3W6', 10], ['4W6', 14]].map(([dice, level]) => ({ ...damageFrom({ dice, damage: ['necrotic'], save: 'con', half: true }), ...(level ? { level } : {}) })),
      dc('spell', 'con'),
    ],
  },
  'monk/deflect-attacks': { effects: [act('reaction'), hint('Schaden um 1W10 + Ges + Mönchsstufe verringern. Auf 0 gesenkt: für 1 Fokuspunkt zurückwerfen, zwei Kampfkunst-Würfel + Ges.')] },
  'monk/evasion': { effects: [{ t: 'saveNote', abilities: ['dex'], text: 'Entrinnen: bei Erfolg kein Schaden, bei Misserfolg halber' }] },
  'rogue/evasion': { effects: [{ t: 'saveNote', abilities: ['dex'], text: 'Entrinnen: bei Erfolg kein Schaden, bei Misserfolg halber' }] },
  'rogue/cunning-action': { effects: [{ t: 'action', activation: 'bonus' }] },
  'rogue/uncanny-dodge': { effects: [{ t: 'action', activation: 'reaction' }] },
  'sorcerer/font-of-magic': {
    effects: [
      { t: 'uses', id: 'sorcery-points', label: 'Zaubereipunkte', count: { column: 'sorcery-points' }, rest: 'long' },
      { t: 'convert', from: 'sorcery-points', to: 'slots', table: [[1, 2, 2], [2, 3, 3], [3, 5, 5], [4, 6, 7], [5, 7, 9]].map(([level, cost, minLevel]) => ({ level, cost, minLevel })) },
    ],
  },
  // ---- Würfe: Boni auf Fertigkeiten und Rettungswürfe, Vorteil-Zeichen, Mindestwurf (eigene Worte).
  'bard/jack-of-all-trades': { effects: [checkBonus('skill', { halfPb: true }, { onlyUnproficient: true })] },
  'rogue/reliable-talent': { effects: [{ t: 'rollFloor', on: 'proficientSkills', min: 10 }, hint('Auch bei Würfen mit Werkzeugübung.')] },
  'bard/college-of-lore/peerless-skill': { effects: [act('other', 'bardic-inspiration'), col('bardic-die', 'Inspirationswürfel'), hint('Nur verbraucht, wenn der Wurf damit gelingt.')] },
  'fighter/champion/remarkable-athlete': { effects: [advantage('initiative'), advantage('skill', ['athletics']), hint('Nach einem kritischen Treffer: bis zur halben Bewegungsrate ohne Gelegenheitsangriffe.')] },
  'barbarian/feral-instinct': { effects: [advantage('initiative')] },
  'barbarian/indomitable-might': { effects: [{ t: 'rollFloor', on: 'ability', ids: ['str'], min: 'score' }, { t: 'rollFloor', on: 'save', ids: ['str'], min: 'score' }] },
  'fighter/champion/survivor': { effects: [advantage('deathSave'), hint('Todesrettungswurf 18–20 zählt wie eine 20; zu Beginn des Zuges 5 + Kon-Mod TP, wenn blutig (mindestens 1 TP).')] },
  'wizard/arcane-recovery': {
    effects: [{ t: 'uses', id: 'arcane-recovery', label: 'Arkane Erholung', count: 1, rest: 'long' }, recover({ upTo: 'halfClassLevel', maxLevel: 5, rest: 'short', uses: 'arcane-recovery' })],
  },
  'warlock/magical-cunning': {
    effects: [{ t: 'uses', id: 'magical-cunning', label: 'Magische Raffinesse', count: 1, rest: 'long' }, recover({ upTo: 'halfMax', pact: true, uses: 'magical-cunning' })],
  },
  // Mystischer Meister: Magische Raffinesse holt alle Paktplätze zurück (gleiche Nutzung, ersetzt die Hälfte).
  'warlock/eldritch-master': { effects: [recover({ upTo: 'all', pact: true, uses: 'magical-cunning', label: 'Magische Raffinesse' })] },
  // Mystisches Arkanum: je ein Zauber des 6.–9. Grades (Hexenmeisterstufe 11/13/15/17), jeder einmal je Langer Rast ohne Platz.
  'warlock/mystic-arcanum': {
    choices: [[6, 11], [7, 13], [8, 15], [9, 17]].map(([g, at]) => ({
      id: `arcanum-${g}`, label: `Mystisches Arkanum (${g}. Grad)`, count: 1, at: [at],
      from: { from: 'spells', minLevel: g, maxLevel: g, mode: 'known', uses: `arcanum-${g}` },
    })),
    effects: [[6, 11], [7, 13], [8, 15], [9, 17]].map(([g, at]) => ({ t: 'uses', id: `arcanum-${g}`, label: `Arkanum ${g}. Grad`, count: 1, rest: 'long', level: at })),
  },
  // „… oder ein anderes Talent deiner Wahl, für das du qualifiziert bist“: ohne Kategorie, der Bau gruppiert und prüft.
  'ability-score-improvement': { choices: [{ id: 'feat', label: 'Talent', count: 1, from: { from: 'pages', variant: 'feat' } }] },
  'epic-boon': { choices: [{ id: 'feat', label: 'Epische Gabe', count: 1, from: { from: 'pages', variant: 'feat' } }] },
  // ---- Nutzungen und Aktionsart.
  'barbarian/path-of-the-berserker/retaliation': { effects: [act('reaction')] },
  'barbarian/path-of-the-berserker/intimidating-presence': {
    effects: [uses('intimidating-presence', 'Einschüchternde Präsenz', 1), act('bonus', 'intimidating-presence'), refillPool('intimidating-presence', 'rage'), dc('str', 'wis')],
  },
  'bard/countercharm': { effects: [act('reaction')] },
  'bard/college-of-lore/cutting-words': { effects: [act('reaction', 'bardic-inspiration'), { ...col('bardic-die', 'Inspirationswürfel'), spend: 'bardic-inspiration' }] },
  'cleric/divine-intervention': { effects: [uses('divine-intervention', 'Göttliche Intervention', 1), act('action', 'divine-intervention')] },
  'cleric/life-domain/preserve-life': {
    effects: [healFrom({ bonus: [{ classLevel: 5 }], uses: 'channel-divinity', activation: 'action', half: true }), hint('Auf blutige Ziele aufteilen; höchstens bis zur Hälfte ihrer Höchst-TP.')],
  },
  'paladin/abjure-foes': { effects: [optAct('Gegner verdammen', 'action', 'channel-divinity', 1), dc('spell', 'wis')] },
  'paladin/oath-of-devotion/sacred-weapon': { effects: [
    optAct('Heilige Waffe', 'other', 'channel-divinity', 1),
    running('sacred-weapon', { by: 'Heilige Waffe', minutes: 10, pick: { what: 'weapon', group: 'melee' } }, { t: 'oneWeapon', attack: { ability: 'cha' }, min: 1 }, hint('Schaden auf Wunsch gleißend.')),
  ] },
  'paladin/radiant-strikes': { effects: [extraDamage('meleeUnarmed', { dice: '1W8', damage: ['radiant'] })] },
  'paladin/oath-of-devotion/holy-nimbus': { effects: [uses('holy-nimbus', 'Heiliger Nimbus', 1), act('bonus', 'holy-nimbus'), refillSlot('holy-nimbus', 5), running('holy-nimbus', { minutes: 10 }, { ...advantage('save'), note: 'gegen Unholde und Untote' })] },
  'rogue/steady-aim': { effects: [act('bonus'), running('steady-aim', { until: 'attack' }, { t: 'attackMode', way: 'advantage', with: 'all' }, hint('Bewegung 0 bis zum Ende des Zugs.'))] },
  'rogue/thief/fast-hands': { effects: [act('bonus')] },
  'rogue/stroke-of-luck': { effects: [uses('stroke-of-luck', 'Glückstreffer', 1, 'short'), act('other', 'stroke-of-luck')] },
  'fighter/tactical-shift': { effects: [hint('Beim Durchschnaufen: bis zur halben Bewegungsrate ohne Gelegenheitsangriffe.')] },
  'druid/wild-companion': { effects: [act('action', 'wild-shape'), hint('Statt Tiergestalt geht auch ein Zauberplatz.')] },
  // Wilde Wiederkehr: ohne Tiergestalt übrig eine gegen einen Platz zurück; einmal je Langer Rast eine Tiergestalt gegen einen Platz des 1. Grades.
  'druid/wild-resurgence': {
    effects: [
      uses('wild-resurgence', 'Tiergestalt gegen Platz 1. Grades', 1),
      whenEmpty(refillSlot('wild-shape', 1)),
      recover({ upTo: 1, maxLevel: 1, uses: 'wild-resurgence', cost: { uses: 'wild-shape', n: 1 }, label: 'Platz 1. Grades gegen Tiergestalt' }),
    ],
  },
  'druid/circle-of-the-land/natural-recovery': {
    effects: [
      uses('natural-recovery-spell', 'Zirkelzauber ohne Zauberplatz', 1),
      { t: 'spellCast', all: true, uses: 'natural-recovery-spell', note: 'Natürliche Erholung' },
      uses('natural-recovery', 'Plätze bei Kurzer Rast', 1),
      recover({ upTo: 'halfClassLevel', maxLevel: 5, rest: 'short', uses: 'natural-recovery' }),
    ],
  },
  // Erzdruide: beim Initiativewurf ohne Tiergestalt eine zurück; einmal je Langer Rast Tiergestalten in einen Platz (je 2 Grade).
  'druid/archdruid': { effects: [{ t: 'onInitiative', target: 'wild-shape', refillTo: 1 }, uses('nature-magician', 'Naturmagier', 1), { t: 'usesToSlot', from: 'wild-shape', grades: 2, uses: 'nature-magician' }] },
  'druid/circle-of-the-land/natures-sanctuary': { effects: [act('action', 'wild-shape')] },
  // Verkörperte Zauberei: ohne Nutzung übrig eine Intuitive Zauberei gegen 2 Zaubereipunkte.
  'sorcerer/sorcery-incarnate': { effects: [whenEmpty(refillPool('innate-sorcery', 'sorcery-points', 2))] },
  'sorcerer/innate-sorcery': { effects: [uses('innate-sorcery', 'Intuitive Zauberei', 2), act('bonus', 'innate-sorcery'), running('innate-sorcery', { minutes: 1 }, spellBonus('dc', { amount: 1, classOnly: true }), { t: 'attackMode', way: 'advantage', with: 'spell', classOnly: true })] },
  'sorcerer/sorcerous-restoration': { effects: [uses('sorcerous-restoration', 'Zaubereiauffrischung', 1), refillPool('sorcery-points', 'sorcerous-restoration', 1, 'halfClassLevelDown'), hint('Nach einer Kurzen Rast.')] },
  'sorcerer/draconic-sorcery/dragon-wings': { effects: [uses('dragon-wings', 'Drachenflügel', 1), act('bonus', 'dragon-wings'), refillPool('dragon-wings', 'sorcery-points', 3), running('dragon-wings', { minutes: 60 }, { t: 'speed', mode: 'fly', meters: 18, op: 'set' })] },
  'sorcerer/draconic-sorcery/dragon-companion': { effects: [{ ...known('summon-dragon'), uses: 'dragon-companion' }, uses('dragon-companion', 'Ohne Zauberplatz', 1)] },
  'monk/slow-fall': { effects: [act('reaction')] },
  'monk/stunning-strike': { effects: [optAct('Betäubender Schlag', 'other', 'focus', 1, 'einmal pro Zug nach einem Treffer'), dc('wis', 'con')] },
  'monk/warrior-of-the-open-hand/open-hand-technique': { effects: [dc('wis'), savingAct('Verdattern', null, 'nach einem Treffer mit Schlaghagel'), savingAct('Stoßen', 'str', 'nach einem Treffer mit Schlaghagel, bis 4,5 m weg'), savingAct('Umstoßen', 'dex', 'nach einem Treffer mit Schlaghagel')] },
  'monk/uncanny-metabolism': {
    effects: [
      uses('uncanny-metabolism', 'Unglaublicher Stoffwechsel', 1),
      healFrom({ column: 'martial-arts', bonus: [{ classLevel: 1 }], uses: 'uncanny-metabolism' }),
      col('martial-arts', 'Kampfkunst-Würfel'),
      { t: 'usesRefill', uses: 'uncanny-metabolism', target: 'focus', initiative: true },
      hint('Beim Auswürfeln der Initiative.'),
    ],
  },
  'monk/disciplined-survivor': { effects: [{ t: 'prof', what: 'save', ids: ['str', 'dex', 'con', 'int', 'wis', 'cha'] }, optAct('Rettungswurf wiederholen', 'other', 'focus', 1, 'nach einem Misserfolg; das neue Ergebnis gilt')] },
  'monk/superior-defense': { effects: [optAct('Überlegene Verteidigung', 'other', 'focus', 3, 'resistent gegen alles außer Energieschaden'), running('superior-defense', { by: 'Überlegene Verteidigung', minutes: 1, ends: 'incapacitated' }, resist(...Object.values(DAMAGE).filter((x) => x !== 'force')))] },
  'monk/warrior-of-the-open-hand/wholeness-of-body': { effects: [uses('wholeness-of-body', 'Unversehrtheit des Körpers', { ability: 'wis' }), healFrom({ column: 'martial-arts', bonus: [{ ability: 'wis' }], min: 1, uses: 'wholeness-of-body', activation: 'bonus' })] },
  'monk/warrior-of-the-open-hand/fleet-step': { effects: [act('other')] },
  'monk/warrior-of-the-open-hand/quivering-palm': { effects: [optAct('Vibrierende Handfläche', 'other', 'focus', 4, 'nach einem waffenlosen Treffer'), dc('wis', 'con'), extraDamage('feature', { dice: '10W12', damage: ['force'], note: 'wenn du die Vibrationen beendest; bei Erfolg halber Schaden' })] },
  'ranger/tireless': { effects: [uses('tireless', 'Temporäre TP', { ability: 'wis' }), tempHp({ dice: '1W8', bonus: [{ ability: 'wis' }], min: 1, uses: 'tireless', activation: 'action' }), { t: 'restGain', rest: 'short', what: 'exhaustion' }] },
  'ranger/natures-veil': { effects: [uses('natures-veil', 'Naturschleier', { ability: 'wis' }), act('bonus', 'natures-veil'), running('natures-veil', { until: 'turn' }, { t: 'condition', conditions: ['invisible'] })] },
  'ranger/hunter/superior-hunters-defense': { effects: [act('reaction'), running('superior-hunters-defense', { until: 'turn', pick: { what: 'damage' } }, resist())] },
  'ranger/precise-hunter': { effects: [{ ...advantage('attack'), note: 'gegen das Ziel von Zeichen des Jägers' }] },
  'ranger/foe-slayer': { effects: [{ t: 'spellDie', spell: S('hunters-mark'), dice: '1W10' }] },
  'ranger/relentless-hunter': { effects: [{ t: 'concentrationKeep', spell: S('hunters-mark') }] },
  'warlock/fiend-patron/dark-ones-blessing': { effects: [tempHp({ bonus: [{ ability: 'cha' }, { classLevel: 1 }], min: 1 })] },
  // Erquickende Berührung: ein zweiter Eintrag am Vorrat von Handauflegen, der mehr Zustände entfernt.
  'paladin/restoring-touch': {
    effects: [{ t: 'action', activation: 'bonus', uses: 'lay-on-hands', heal: { mode: 'points', cure: { conditions: ['poisoned', 'blinded', 'charmed', 'deafened', 'frightened', 'paralyzed', 'stunned'], cost: 5 } } }],
  },
  'warlock/fiend-patron/dark-ones-own-luck': { effects: [uses('dark-ones-own-luck', 'Schicksal des Dunklen Meisters', { ability: 'cha' }), act('other', 'dark-ones-own-luck')] },
  'warlock/fiend-patron/hurl-through-hell': { effects: [uses('hurl-through-hell', 'Schlund des Wahnsinns', 1), act('other', 'hurl-through-hell'), refillSlot('hurl-through-hell', 1, true), dc('spell', 'cha'), extraDamage('feature', { dice: '8W10', damage: ['psychic'], note: 'bei misslungenem Rettungswurf, nicht gegen Unholde' })] },
  'wizard/evoker/evocation-savant': { choices: savantChoices('Hervorrufungsmagie') },
  'wizard/evoker/overchannel': { effects: [uses('overchannel', 'Ohne Rückschlag', 1), act('other', 'overchannel'), hint('Weitere Einsätze vor der Langen Rast kosten nekrotischen Schaden.')] },
  // ---- Feste Wirkungen (Übung, Sinn, Zustandsimmunität, Resistenz, kleine Wahl). Auren gelten hier nur für die Figur.
  'barbarian/primal-knowledge': {
    choices: [{ id: 'primal-skill', label: 'Fertigkeit', count: 1, from: { from: 'skills', only: ['animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'] } }],
  },
  'rogue/slippery-mind': { effects: [{ t: 'prof', what: 'save', ids: ['wis', 'cha'] }] },
  'ranger/feral-senses': { effects: [{ t: 'sense', sense: 'blindsight', meters: 9 }] },
  'paladin/aura-of-courage': { effects: [{ t: 'conditionImmune', conditions: ['frightened'] }, hint('Gilt auch für Verbündete in der Aura.')] },
  'paladin/oath-of-devotion/aura-of-devotion': { effects: [{ t: 'conditionImmune', conditions: ['charmed'] }, hint('Gilt auch für Verbündete in der Aura.')] },
  'druid/circle-of-the-land/natures-ward': {
    effects: [{ t: 'conditionImmune', conditions: ['poisoned'] }],
    choices: [{
      id: 'ward',
      label: 'Resistenz nach Art des Landes',
      count: 1,
      from: {
        from: 'list',
        options: [
          { id: 'gemaessigtes-land', label: 'Gemäßigtes Land', effects: [{ t: 'resist', damage: ['lightning'] }] },
          { id: 'polares-land', label: 'Polares Land', effects: [{ t: 'resist', damage: ['cold'] }] },
          { id: 'trockenes-land', label: 'Trockenes Land', effects: [{ t: 'resist', damage: ['fire'] }] },
          { id: 'tropisches-land', label: 'Tropisches Land', effects: [{ t: 'resist', damage: ['poison'] }] },
        ],
      },
    }],
  },
  'sorcerer/draconic-sorcery/elemental-affinity': {
    choices: [effectChoice('affinity', 'Schadensart', ['acid', 'cold', 'fire', 'lightning', 'poison'].map((k) => [k, DAMAGE_LABEL[k], [{ t: 'resist', damage: [k] }, spellBonus('damage', { amount: { ability: 'cha' }, damage: [k] })]]))],
  },
  'warlock/fiend-patron/fiendish-resilience': {
    choices: [resistChoice('resilience', 'Schadensart', ['acid', 'bludgeoning', 'cold', 'fire', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'])],
    effects: [hint('Nach jeder Kurzen oder Langen Rast neu wählbar.')],
  },
  'ranger/hunter/defensive-tactics': {
    choices: [noteChoice('tactics', 'Defensive Taktik', [
      ['escape-the-horde', 'Der Horde entkommen', 'Gelegenheitsangriffe gegen dich haben Nachteil.'],
      ['multiattack-defense', 'Verteidigung gegen Mehrfachangriffe', 'Nach einem Treffer gegen dich hat der Angreifer in diesem Zug Nachteil.'],
    ])],
    effects: [hint('Nach jeder Kurzen oder Langen Rast neu wählbar.')],
  },
  'cleric/blessed-strikes': {
    choices: [effectChoice('blessed-strikes', 'Gesegnete Schläge', [
      ['divine-strike', 'Göttlicher Schlag', scaledDamage('weapon', { damage: ['radiant', 'necrotic'], label: 'Göttlicher Schlag', note: 'einmal in jedem deiner Züge bei einem Waffentreffer' }, [['1W8'], ['2W8', 14]])],
      ['potent-spellcasting', 'Verstärkte Zaubertricks', [spellBonus('damage', { amount: { ability: 'wis' }, cantrips: true, classOnly: true }), { ...hint('Bei Schaden mit einem Klerikerzaubertrick: dir oder einer Kreatur innerhalb von 18 m temporäre TP in Höhe des doppelten Wei-Mod.'), level: 14 }]],
    ])],
  },
  'druid/elemental-fury': {
    choices: [effectChoice('elemental-fury', 'Elementare Wut', [
      ['potent-spellcasting', 'Verstärkte Zaubertricks', [spellBonus('damage', { amount: { ability: 'wis' }, cantrips: true, classOnly: true }), { ...hint('Druidenzaubertricks mit mindestens 3 m Reichweite reichen 90 m weiter.'), level: 15 }]],
      ['primal-strike', 'Urschlag', scaledDamage('weapon', { damage: ['cold', 'fire', 'lightning', 'thunder'], label: 'Urschlag', note: 'einmal in jedem deiner Züge bei einem Treffer, auch in Tiergestalt' }, [['1W8'], ['2W8', 15]])],
    ])],
  },
  'rogue/thief/use-magic-device': { effects: [{ t: 'attunement', max: 4 }, hint('Kostet eine Eigenschaft Ladungen: bei einer 6 auf 1W6 kostet sie keine.')] },
  'fighter/champion/improved-critical': { effects: [{ t: 'critRange', from: 19 }] },
  'fighter/champion/superior-critical': { effects: [{ t: 'critRange', from: 18 }] },
  // ---- Boni auf Zauber.
  'cleric/life-domain/disciple-of-life': { effects: [spellBonus('heal', { amount: 2, perGrade: true })] },
  'cleric/life-domain/supreme-healing': { effects: [spellBonus('heal', { max: true, uses: 'channel-divinity' })] },
  'wizard/evoker/empowered-evocation': { effects: [spellBonus('damage', { amount: { ability: 'int' }, school: 'Hervorrufungsmagie', classOnly: true })] },
  // Magische Entdeckungen: zwei Zauber (auch Zaubertricks) aus drei Listen, stets vorbereitet.
  'bard/college-of-lore/magical-discoveries': {
    choices: [{ id: 'discoveries', label: 'Magische Entdeckungen', count: 2, from: { from: 'spells', classPage: CLS('cleric'), alsoClasses: [CLS('druid'), CLS('wizard')], minLevel: 0, maxLevel: 9, mode: 'prepared', always: true } }],
  },
  // Zaubermeisterschaft: je ein Zauber des 1. und 2. Grades, stets vorbereitet und beliebig oft ohne Platz.
  'wizard/spell-mastery': {
    choices: [1, 2].map((n) => ({ id: `mastery-${n}`, label: `Gemeisterter Zauber (${n}. Grad)`, count: 1, from: { from: 'spells', minLevel: n, maxLevel: n, mode: 'prepared', always: true } })),
    effects: [1, 2].map((n) => ({ t: 'spellCast', choice: `mastery-${n}` })),
  },
  // ---- Zauber aus Merkmalen: immer vorbereitet, einmal je Rast ohne Platz.
  'paladin/paladins-smite': { effects: freeSpell('divine-smite', 'paladins-smite', 'Ohne Zauberplatz') },
  'paladin/faithful-steed': { effects: freeSpell('find-steed', 'faithful-steed', 'Ohne Zauberplatz') },
  'warlock/contact-patron': { effects: freeSpell('contact-other-plane', 'contact-patron', 'Ohne Zauberplatz') },
  'bard/words-of-creation': { effects: [prepared('power-word-heal'), prepared('power-word-kill')] },
  // Lieblingszauber: zwei Zauber des 3. Grades, jeder einmal je Kurzer Rast ohne Platz (je eine eigene Nutzung).
  'wizard/signature-spells': {
    choices: [1, 2].map((n) => ({ id: `signature-${n}`, label: `Lieblingszauber ${n}`, count: 1, from: { from: 'spells', minLevel: 3, maxLevel: 3, mode: 'prepared', uses: `signature-${n}`, always: true } })),
    effects: [1, 2].map((n) => uses(`signature-${n}`, `Lieblingszauber ${n}`, 1, 'short')),
  },
};

/** Vorbereitete Zauber auch aus fremden Listen ab einer Klassenstufe (Barde: Magische Geheimnisse). */
export const MAGICAL_SECRETS = { bard: { alsoClasses: ['cleric', 'druid', 'wizard'].map(CLS), alsoFrom: 10 } };

/** Waffenmeisterschaft ohne eigene Spalte im Stufen-Block: Anzahl wie im Text. */
export const MASTERY_COUNT = { paladin: 2, ranger: 2, rogue: 2 };

/** Merkmale mit Optionen als Überschriften (Stufe 3) nach einer Überschrift (Stufe 2): Anzahl und Schlüssel der Wahl. */
export const OPTION_FEATURES = {
  'warlock/eldritch-invocations': { id: 'invocations', label: 'Schauerliche Anrufungen', count: { column: 'invocations' } },
  'sorcerer/metamagic': { id: 'metamagic', label: 'Metamagie', count: 2 },
};

/** Metamagie: jede Möglichkeit eine Aktion mit ihrem Preis in Zaubereipunkten (Kennung der Möglichkeit, Name, Kosten). */
const METAMAGIC = [
  ['bedachter-zauber', 'Bedachter Zauber', 1], ['beschleunigter-zauber', 'Beschleunigter Zauber', 2], ['gespiegelter-zauber', 'Gespiegelter Zauber', 1],
  ['konzentrierter-zauber', 'Konzentrierter Zauber', 2], ['maechtiger-zauber', 'Mächtiger Zauber', 1], ['subtiler-zauber', 'Subtiler Zauber', 1],
  ['verlaengerter-zauber', 'Verlängerter Zauber', 1], ['verwandelter-zauber', 'Verwandelter Zauber', 1], ['weitreichender-zauber', 'Weitreichender Zauber', 1],
  ['zielsuchzauber', 'Zielsuchzauber', 1],
];

/** Wirkungen einzelner Optionen solcher Merkmale (Schlüssel: Merkmal, dann Kennung der Option). */
export const OPTION_EFFECTS = {
  'sorcerer/metamagic': Object.fromEntries(METAMAGIC.map(([id, name, n]) => [id, [optAct(name, 'other', 'sorcery-points', n)]])),
  'warlock/eldritch-invocations': {
    'gabe-der-tiefen': [{ t: 'speedEqual', mode: 'swim', factor: 1 }, { ...prepared('water-breathing'), uses: 'water-breathing' }, uses('water-breathing', 'Wasser atmen ohne Platz', 1)],
    hexensicht: [{ t: 'sense', sense: 'truesight', meters: 9 }],
    teufelssicht: [{ t: 'sense', sense: 'darkvision', meters: 36 }, hint('Normale Sicht auch in magischer Dunkelheit.')],
    'schauerlicher-verstand': [{ t: 'saveNote', abilities: ['con'], text: 'Vorteil beim Aufrechterhalten der Konzentration' }],
    'gabe-des-kettenmeisters': [dc('spell')],
    'pakt-der-kette': [known('find-familiar'), { t: 'spellCast', spell: S('find-familiar'), note: 'als Aktion' }],
    // Zauber beliebig oft ohne Zauberplatz.
    'aufsteigender-schritt': atWill('levitate', 'nur auf dich'),
    'ausserweltlicher-sprung': atWill('jump', 'nur auf dich'),
    grabesfluestern: atWill('speak-with-dead'),
    'maske-der-vielen-gesichter': atWill('disguise-self'),
    'meister-der-myriaden-formen': atWill('alter-self'),
    'mit-den-schatten-verschmelzen': atWill('invisibility', 'nur auf dich, in dämmrigem Licht oder Dunkelheit'),
    'neblige-visionen': atWill('silent-image'),
    schattenruestung: atWill('mage-armor', 'nur auf dich'),
    'unholdische-vitalitaet': atWill('false-life', 'nur auf dich, höchstes Würfelergebnis', { max: true }),
    'visionen-von-fernen-gefilden': atWill('arcane-eye'),
    'pakt-des-buches': {
      effects: [],
      choices: [
        { id: 'tome-cantrips', label: 'Zaubertricks im Buch', count: 3, from: { from: 'spells', anyClass: true, minLevel: 0, maxLevel: 0, mode: 'known', ability: 'cha' } },
        { id: 'tome-rituals', label: 'Rituale im Buch (1. Grad)', count: 2, from: { from: 'spells', anyClass: true, ritual: true, minLevel: 1, maxLevel: 1, mode: 'prepared', ability: 'cha' } },
      ],
    },
    'pakt-der-klinge': {
      effects: [attackStyle('choice', { choice: 'pact-weapon', abilities: ['cha'], conjured: true }), hint('Schaden der Paktwaffe auf Wunsch gleißend, nekrotisch oder psychisch.')],
      choices: [{ id: 'pact-weapon', label: 'Paktwaffe', count: 1, from: { from: 'weapons', melee: true } }],
    },
    'duerstende-klinge': [{ t: 'extraAttack', count: 2 }, hint('Zwei Angriffe nur mit der Paktwaffe.')],
    'verschlingende-klinge': [{ t: 'extraAttack', count: 3 }, hint('Drei Angriffe nur mit der Paktwaffe.')],
    lebenstrinker: [extraDamage('weapon', { dice: '1W6', damage: ['radiant', 'necrotic', 'psychic'], label: 'Lebenstrinker', note: 'einmal pro Zug bei einem Treffer mit der Paktwaffe; dazu einen Trefferwürfel + Kon heilen' })],
    'qualvoller-strahl': {
      effects: [spellBonus('damage', { amount: { ability: 'cha' }, choice: 'agonizing' })],
      choices: [{ id: 'agonizing', label: 'Zaubertrick', count: 1, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known', owned: true } }],
    },
    // Wert mit Wahlen: { effects, choices } (eine Ebene tief wie bei allen Möglichkeiten).
    'lektionen-der-aeltesten': { effects: [], choices: [{ id: 'lessons-feat', label: 'Herkunftstalent', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'origin' } }] },
  },
};

/** Merkmale mit Optionen als Absätze „**Name:** …“: die Wahl (eine aus den Absätzen). */
export const PARAGRAPH_OPTIONS = {
  'ranger/hunter/hunters-prey': {
    id: 'prey',
    label: 'Beute des Jägers',
    effects: { kolossschlaechter: [extraDamage('weapon', { dice: '1W8', label: 'Kolossschlächter', note: 'einmal pro Zug, wenn das Ziel schon verletzt ist' })] },
  },
};

/** Merkmale mit Tabellen „Stufe | Zauber“ je Möglichkeit (Zirkel des Landes): eine Wahl, Zauber stets vorbereitet. */
export const TABLE_SPELL_OPTIONS = {
  'druid/circle-of-the-land/circle-of-the-land-spells': {
    id: 'land',
    label: 'Art des Landes',
    note: 'Nach jeder langen Rast neu wählbar.',
  },
};

/** Talente: Wahlen und Wirkungen (Kategorie, Voraussetzung, wiederholbar liest der Umsetzer selbst). */
export const FEATS = {
  'ability-score-improvement': { choices: [{ id: 'asi', label: 'Attributswerte (+2 oder +1/+1)', count: 2, from: { from: 'abilities', amount: 1, maxPer: 2, max: 20 } }] },
  grappler: { choices: [abilityBoost(['str', 'dex'], 20)], effects: [{ ...advantage('attack'), note: 'gegen Kreaturen, die du gepackt hältst' }] },
  'two-weapon-fighting': { effects: [{ t: 'offhandMod' }] },
  skilled: {
    choices: [{ id: 'skills', label: 'Fertigkeiten', count: 3, from: { from: 'skills' } }],
    effects: [{ t: 'note', text: 'Statt einer Fertigkeit darf es auch ein Werkzeug sein – dann selbst eintragen.' }],
  },
  'magic-initiate': {
    choices: [
      { id: 'cantrips', label: 'Zaubertricks', count: 2, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known', abilityChoice: 'ability' } },
      { id: 'spell', label: 'Zauber des 1. Grades', count: 1, from: { from: 'spells', minLevel: 1, maxLevel: 1, mode: 'prepared', uses: 'magic-initiate', abilityChoice: 'ability' } },
      castAbility(),
    ],
    effects: [uses('magic-initiate', 'Ohne Zauberplatz', 1), { t: 'note', text: 'Zauberliste: Druide, Kleriker oder Magier – die Zauber kommen alle aus derselben Liste.' }],
  },
  alert: { effects: [{ t: 'initiative', amount: { pb: true } }] },
  defense: { effects: [{ t: 'acBonus', amount: 1, armored: true }] },
  'great-weapon-fighting': { effects: [{ t: 'damageFloor', min: 3 }] },
  archery: { effects: [{ t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'ranged' }] },
  'boon-of-dimensional-travel': { choices: [abilityBoost(null, 30)] },
  'boon-of-combat-prowess': { choices: [abilityBoost(null, 30)] },
  'boon-of-the-night-spirit': { choices: [abilityBoost(null, 30)] },
  'boon-of-fate': {
    choices: [abilityBoost(null, 30)],
    effects: [uses('improve-fate', 'Schicksal verbessern', 1, 'short'), act('other', 'improve-fate'), hint('Auch nach einem Initiativewurf wieder verfügbar.')],
  },
  'boon-of-irresistible-offense': { choices: [abilityBoost(['str', 'dex'], 30)] },
  'boon-of-truesight': { choices: [abilityBoost(null, 30)], effects: [{ t: 'sense', sense: 'truesight', meters: 18 }] },
  'boon-of-spell-recall': {
    choices: [abilityBoost(['int', 'wis', 'cha'], 30)],
    effects: [hint('Platz des 1.–4. Grades: 1W4 würfeln – zeigt er den Grad, bleibt der Platz.')],
  },
};

/** Hintergründe: Talent mit Zusatz („Kleriker“) → Klasse der Zauberliste. */
export const FEAT_PARAM_CLASS = { Kleriker: 'cleric', Magier: 'wizard', Druide: 'druid' };

/**
 * Merkmale der Spezies (Schlüssel: `<species-slug>#<Name des Merkmals>`). Dunkelsicht liest der Umsetzer selbst.
 * `levels`: ab welcher Charakterstufe (Vorgabe 1). Tabellen der Abstammungen baut der Umsetzer (LINEAGES).
 */
export const TRAITS = {
  'dragonborn#Drakonischer Flug': { levels: [5], effects: [uses('draconic-flight', 'Drakonischer Flug', 1), act('bonus', 'draconic-flight'), running('draconic-flight', { minutes: 10, ends: 'incapacitated' }, { t: 'speedEqual', mode: 'fly', factor: 1 })] },
  'dragonborn#Odemwaffe': { effects: [uses('breath-weapon', 'Odemwaffe', { pb: true }), act('action', 'breath-weapon'), hint('Ersetzt einen Angriff der Angriffsaktion.'), dc('con', 'dex'), ...scaledDamage('feature', { label: 'Odemwaffe', damageChoice: 'ancestry', note: 'bei Erfolg halber Schaden' }, [['1W10'], ['2W10', 5], ['3W10', 11], ['4W10', 17]])] },
  'goliath#Große Gestalt': { levels: [5], effects: [uses('large-form', 'Große Gestalt', 1), act('bonus', 'large-form'), running('large-form', { minutes: 10 }, { t: 'speed', mode: 'walk', meters: 3, op: 'add' }, advantage('ability', ['str']))] },
  'goliath#Kräftiger Körperbau': { effects: [hint('Vorteil auf Würfe, um Gepackt zu beenden.')] },
  'orc#Adrenalinrausch': { effects: [uses('adrenaline-rush', 'Adrenalinrausch', { pb: true }, 'short'), tempHp({ bonus: [{ pb: true }], uses: 'adrenaline-rush', activation: 'bonus' })] },
  'orc#Durchhaltevermögen': { effects: [uses('relentless-endurance', 'Durchhaltevermögen', 1), act('other', 'relentless-endurance'), { t: 'zeroHp', uses: 'relentless-endurance', hp: 1 }] },
  'dwarf#Steingespür': { effects: [uses('stonecunning', 'Steingespür', { pb: true }), act('bonus', 'stonecunning'), running('stonecunning', { minutes: 10 }, { t: 'sense', sense: 'tremorsense', meters: 18 }, hint('Nur auf oder an Stein.'))] },
  'elf#Feenblut': { effects: [{ t: 'saveNote', abilities: 'all', text: 'Vorteil gegen den Zustand Bezaubert' }] },
  'gnome#Gnomische Gerissenheit': { effects: [{ t: 'saveNote', abilities: ['int', 'wis', 'cha'], text: 'Vorteil' }] },
  'halfling#Halblingsglück': { effects: [{ t: 'd20Reroll' }] },
  'halfling#Tapferkeit': { effects: [{ t: 'saveNote', abilities: 'all', text: 'Vorteil gegen den Zustand Verängstigt' }] },
  'elf#Scharfe Sinne': { choices: [{ id: 'keen-senses', label: 'Fertigkeit', count: 1, from: { from: 'skills', only: ['insight', 'perception', 'survival'] } }] },
  'human#Geschickt': { choices: [{ id: 'skillful', label: 'Fertigkeit', count: 1, from: { from: 'skills' } }] },
  'human#Einfallsreich': { effects: [{ t: 'restGain', rest: 'long', what: 'inspiration' }] },
  'human#Vielseitig': { choices: [{ id: 'versatile', label: 'Herkunftstalent', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'origin' } }] },
  'tiefling#Außerweltliche Präsenz': { effects: [known('thaumaturgy')] },
  'dwarf#Zwergische Unverwüstlichkeit': { effects: [{ t: 'resist', damage: ['poison'] }, { t: 'saveNote', abilities: 'all', text: 'Vorteil gegen den Zustand Vergiftet' }] },
  'dwarf#Zwergische Zähigkeit': { effects: [{ t: 'hpPerLevel', amount: 1 }] },
  'gnome#Gnomische Abstammung': {
    choices: [{
      id: 'lineage',
      label: 'Gnomische Abstammung',
      count: 1,
      from: {
        from: 'list',
        options: [
          { id: 'forest-gnome', label: 'Waldgnom', effects: [{ ...known('minor-illusion'), abilityChoice: 'forest-gnome-ability' }, { ...prepared('speak-with-animals'), uses: 'forest-gnome', abilityChoice: 'forest-gnome-ability' }, uses('forest-gnome', 'Mit Tieren sprechen ohne Platz', { pb: true })], choices: [castAbility('forest-gnome-ability')] },
          { id: 'rock-gnome', label: 'Felsengnom', effects: [{ ...known('mending'), abilityChoice: 'rock-gnome-ability' }, { ...known('prestidigitation'), abilityChoice: 'rock-gnome-ability' }], choices: [castAbility('rock-gnome-ability')] },
        ],
      },
    }],
  },
};

/**
 * Abstammungen als Tabelle (Name | 1. Stufe | 3. Stufe | 5. Stufe): Zauber aus den Verweisen der Zellen (Stufe 1 bekannt,
 * Stufe 3/5 stets vorbereitet; mit `free` je Stufe einmal je Langer Rast ohne Platz, Nutzung `<id>-3` bzw. `<id>-5`), dazu je Zeile die Wirkungen der ersten Stufe, die sich nicht aus Verweisen lesen lassen.
 */
export const LINEAGES = {
  'elf#Elfische Abstammung': {
    id: 'lineage',
    free: true,
    rows: {
      Drow: [{ t: 'sense', sense: 'darkvision', meters: 36 }],
      Hochelf: [{ t: 'note', text: 'Taschenspielerei nach jeder langen Rast gegen einen anderen Zaubertrick des Magiers tauschbar.' }],
      Waldelf: [{ t: 'speed', mode: 'walk', meters: 10, op: 'set' }],
    },
  },
  'tiefling#Unholdisches Erbe': {
    id: 'legacy',
    free: true,
    // Thaumaturgie aus Außerweltlicher Präsenz: gewirkt mit dem Attribut des Erbes.
    also: ['thaumaturgy'],
    rows: {
      Abyssisch: [{ t: 'resist', damage: ['poison'] }],
      Chthonisch: [{ t: 'resist', damage: ['necrotic'] }],
      Infernalisch: [{ t: 'resist', damage: ['fire'] }],
    },
  },
};

/** Drakonische Abstammung: Tabelle „Drache | Schadensart“ → Resistenz. */
export const DRAGON_ANCESTRY = 'dragonborn#Drakonische Abstammung';

/**
 * Riesische Abstammung: Absätze „**Name (Riese):** …“ → eine Wahl; `effects` je Möglichkeit (Kennung = Slug des Namens):
 * jede Möglichkeit zählt ihre Nutzungen (so oft wie der Übungsbonus je Langer Rast) unter eigener Kennung.
 */
const giant = (id, activation, ...more) => [uses(`giant-${id}`, 'Riesische Abstammung', { pb: true }), act(activation, `giant-${id}`), ...more];
export const PARAGRAPH_TRAITS = {
  'goliath#Riesische Abstammung': {
    id: 'ancestry',
    label: 'Riesische Abstammung',
    effects: {
      'eiseskaelte-frostriese': giant('frost', 'other', extraDamage('feature', { dice: '1W6', damage: ['cold'], label: 'Eiseskälte', note: 'nach einem Treffer, kostet eine Nutzung; Ziel bis zu deinem nächsten Zug 3 m langsamer' })),
      'felsenfestigkeit-steinriese': giant('stone', 'reaction', hint('Schaden um 1W12 + Kon verringern.')),
      'feuersbrunst-feuerriese': giant('fire', 'other', extraDamage('feature', { dice: '1W10', damage: ['fire'], label: 'Feuersbrunst', note: 'nach einem Treffer, kostet eine Nutzung' })),
      'huegelsturz-huegelriese': giant('hill', 'other'),
      'sturmdonner-sturmriese': giant('storm', 'reaction', extraDamage('feature', { dice: '1W8', damage: ['thunder'], label: 'Sturmdonner', note: 'als Reaktion auf Schaden, kostet eine Nutzung' })),
      'wolkensprung-wolkenriese': giant('cloud', 'bonus'),
    },
  },
};

/** Vorlagen (structure.json): Kennung → Variante des leeren Regelbausteins. */
export const TEMPLATE_RULES = {
  'srd-5.2.1:template:class': 'class',
  'srd-5.2.1:template:subclass': 'subclass',
  'srd-5.2.1:template:feature': 'feature',
  'srd-5.2.1:template:species': 'species',
  'srd-5.2.1:template:background': 'background',
  'srd-5.2.1:template:feat': 'feat',
};

/**
 * Klassenkombination (SRD 5.2.1, Abschnitt „Klassenkombination“ jeder Klasse – Feld `multiclass` in classes.json, von
 * Hand gelesen, eigene Daten, kein Buchtext): was eine Klasse als **weitere** Klasse gibt. `skill` = 1 Fertigkeit aus
 * der Fertigkeitenliste der Klasse; `tools` = Wahl eines Werkzeugs aus diesen. Die Voraussetzung (Hauptattribut 13,
 * „oder“ im Text = eines reicht) liest der Umsetzer aus den Feldern der Klasse.
 */
const prof = (what, ids) => ({ t: 'prof', what, ids });
export const MULTICLASS = {
  barbarian: { effects: [prof('armor', ['shield']), prof('weapon', ['martial'])] },
  bard: { effects: [prof('armor', ['light'])], skill: 'any', tools: ['musical-instrument'] },
  cleric: { effects: [prof('armor', ['light', 'medium', 'shield'])] },
  druid: { effects: [prof('armor', ['light', 'shield'])] },
  fighter: { effects: [prof('armor', ['light', 'medium', 'shield']), prof('weapon', ['martial'])] },
  monk: { effects: [] },
  paladin: { effects: [prof('armor', ['light', 'medium', 'shield']), prof('weapon', ['martial'])] },
  ranger: { effects: [prof('armor', ['light', 'medium', 'shield']), prof('weapon', ['martial'])], skill: 'class' },
  rogue: { effects: [prof('armor', ['light']), prof('tool', ['thieves-tools'])], skill: 'class' },
  sorcerer: { effects: [] },
  warlock: { effects: [prof('armor', ['light'])] },
  wizard: { effects: [] },
};

// ---------------------------------------------------------------- Zauber

const casting = (...effects) => running('spell', {}, ...effects);
const speed = (mode, meters, op = 'set') => ({ t: 'speed', mode, meters, op });
const longer = (...steps) => ({ t: 'spellDuration', steps: steps.map(([grade, minutes]) => ({ grade, minutes })) });
const immune = (...conditions) => ({ t: 'conditionImmune', conditions });
const rollDie = (minus, on, ids) => ({ t: 'rollDie', on, ...(ids ? { ids } : {}), dice: '1W4', ...(minus ? { minus: true } : {}) });

/**
 * Zauber mit fester Wirkung auf den Bogen (Slug → Wirkungen): gelten, solange der Zauber läuft. Durchgesehen ist das ganze
 * Verzeichnis; was fehlt, wirkt nur auf andere, hängt an der Lage am Tisch oder ersetzt den ganzen Wertekasten.
 */
export const SPELL_RULES = {
  aid: [casting({ t: 'hpMax', amount: 5, perGrade: true })],
  'aura-of-life': [casting(resist('necrotic'))],
  bane: [running('spell', { hostile: true }, rollDie(true, ['attack', 'save']))],
  barkskin: [casting({ t: 'acMin', value: 17 })],
  'beacon-of-hope': [casting(advantage('save', ['wis']), advantage('deathSave'), hint('Heilung stellt immer die Höchstzahl her.'))],
  'bestow-curse': [longer([4, 10])],
  bless: [casting(rollDie(false, ['attack', 'save']))],
  darkvision: [casting({ t: 'sense', sense: 'darkvision', meters: 45 })],
  'divine-favor': [casting(extraDamage('weapon', { dice: '1W4', damage: ['radiant'] }))],
  'dominate-beast': [longer([5, 10], [6, 60], [7, 480])],
  'dominate-monster': [longer([9, 480])],
  'dominate-person': [longer([6, 10], [7, 60], [8, 480])],
  'enhance-ability': [running('spell', { pick: { what: 'ability', only: ['str', 'dex', 'int', 'wis', 'cha'] } }, advantage('ability'))],
  'enlarge-reduce': [running('spell', { label: 'Vergrößern' }, advantage('ability', ['str']), advantage('save', ['str']), extraDamage('weapon', { dice: '1W4' }), hint('Eine Größenkategorie größer.'))],
  'fire-shield': [running('spell', { pick: { what: 'damage', only: ['cold', 'fire'] } }, resist(), hint('Wer dich im Nahkampf trifft, erleidet 2W8 Schaden der anderen Art.'))],
  fly: [casting(speed('fly', 18))],
  foresight: [casting(advantage('ability'), advantage('initiative'), advantage('save'), advantage('deathSave'), advantage('attack'), hint('Angriffe gegen dich sind im Nachteil.'))],
  'freedom-of-movement': [casting({ t: 'speedEqual', mode: 'swim', factor: 1 }, hint('Magie kann dich weder verlangsamen noch lähmen oder festsetzen.'))],
  'gaseous-form': [casting(speed('fly', 3), resist(...PHYSICAL), immune('prone'), advantage('save', ['str', 'dex', 'con']), hint('Nur Fliegen; kein Angriff, kein Zauber.'))],
  'greater-invisibility': [casting({ t: 'condition', conditions: ['invisible'] })],
  guidance: [running('spell', { pick: { what: 'skill' } }, rollDie(false, ['check']))],
  haste: [casting({ t: 'speedFactor', factor: 2 }, { t: 'acBonus', amount: 2 }, advantage('save', ['dex']), hint('Eine zusätzliche Aktion je Zug. Danach bis zum Ende des nächsten Zugs kampfunfähig, Bewegung 0.'))],
  'heroes-feast': [running('spell', { minutes: 1440 }, resist('poison'), immune('frightened', 'poisoned'), hint('TP-Höchstwert dazu 2W10, am Tisch gewürfelt.'))],
  heroism: [casting(immune('frightened'), hint('Zu Beginn jedes Zugs temporäre TP in Höhe des Zauberattributs des Wirkers.'))],
  hex: [longer([2, 240], [3, 480], [5, 1440]), running('spell', { self: true }, extraDamage('weapon', { dice: '1W6', damage: ['necrotic'], note: 'bei jedem Treffer gegen das Ziel' }))],
  'holy-aura': [casting(advantage('save'), hint('Angriffe gegen dich sind im Nachteil.'))],
  'hunters-mark': [longer([3, 480], [5, 1440]), running('spell', { self: true }, extraDamage('weapon', { dice: '1W6', damage: ['force'], note: 'bei jedem Treffer gegen das Ziel' }))],
  invisibility: [running('spell', { until: 'attack' }, { t: 'condition', conditions: ['invisible'] }, hint('Endet auch, wenn du Schaden bewirkst oder zauberst.'))],
  longstrider: [casting(speed('walk', 3, 'add'))],
  'mage-armor': [casting({ t: 'acBase', base: 13, abilities: ['dex'], shield: true })],
  'magic-weapon': [running('spell', { pick: { what: 'weapon', group: 'all' } }, ...[undefined, 3, 6].map((level) => ({ t: 'oneWeapon', attack: 1, damage: 1, ...(level ? { level } : {}) })))],
  'mind-blank': [casting({ ...resist('psychic'), immune: true }, immune('charmed'))],
  'protection-from-energy': [running('spell', { pick: { what: 'damage', only: ['acid', 'cold', 'fire', 'lightning', 'thunder'] } }, resist())],
  'protection-from-poison': [casting(resist('poison'), { ...advantage('save'), note: 'gegen den Zustand Vergiftet' })],
  shield: [running('spell', { until: 'turn' }, { t: 'acBonus', amount: 5 }, hint('Magisches Geschoss schadet dir nicht.'))],
  'shield-of-faith': [casting({ t: 'acBonus', amount: 2 })],
  slow: [running('spell', { hostile: true }, { t: 'speedFactor', factor: 0.5 }, { t: 'acBonus', amount: -2 }, { t: 'saveBonus', abilities: ['dex'], amount: -2 }, hint('Keine Reaktionen; Aktion oder Bonusaktion; nur ein Angriff.'))],
  'spider-climb': [casting({ t: 'speedEqual', mode: 'climb', factor: 1 })],
  stoneskin: [casting(resist(...PHYSICAL))],
  'true-seeing': [casting({ t: 'sense', sense: 'truesight', meters: 36 })],
  'warding-bond': [casting({ t: 'acBonus', amount: 1 }, { t: 'saveBonus', abilities: 'all', amount: 1 }, resist(...Object.values(DAMAGE)))],
  'wind-walk': [running('spell', { self: true }, speed('fly', 90), resist(...PHYSICAL), immune('prone'), hint('Nur Spurt oder Rückverwandlung.'))],
};
