// Feste Angaben für die Regelbausteine des SRD 5.2.1 (scripts/srd/regelbausteine.mjs), von Hand gelesen.
//
// Hier steht nur Aufbau (Wahlen, Wirkungen, Kennungen) – kein Buchtext. Hinweise (`note`) sind kurze eigene Worte.
// Alles, was sich aus den Feldern der Einträge sicher lesen lässt (Trefferwürfel, Rettungswürfe, Fertigkeiten,
// Rüstung, Startausrüstung …), liest der Umsetzer selbst; hier steht nur, was der Text sagt und kein Feld trägt.
// Kennungen sind SRD-Kennungen (`srd-5.2.1:…`); die Übernahme macht daraus Seitenkennungen.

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

const fightingStyle = (id = 'style') => ({
  id,
  label: 'Kampfstil',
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

/**
 * Merkmale von Klassen und Unterklassen (Schlüssel: letzter Teil der Kennung, z. B. `weapon-mastery`, oder die ganze
 * Kennung ohne `srd-5.2.1:classes:` für Einzelfälle). Wert: { choices?, effects? } oder eine Funktion (klasse) → das.
 * Waffenmeisterschaft, Zauberwirken und Optionslisten (Anrufungen, Metamagie) baut der Umsetzer selbst.
 */
export const FEATURES = {
  'barbarian/unarmored-defense': { effects: [{ t: 'acBase', base: 10, abilities: ['dex', 'con'], shield: true }] },
  'monk/unarmored-defense': { effects: [{ t: 'acBase', base: 10, abilities: ['dex', 'wis'], shield: false }] },
  'barbarian/fast-movement': { effects: [{ t: 'speed', mode: 'walk', meters: 3, op: 'add' }, { t: 'note', text: 'Gilt nicht in schwerer Rüstung.' }] },
  'barbarian/primal-champion': { effects: [{ t: 'ability', ability: 'str', amount: 4, max: 25 }, { t: 'ability', ability: 'con', amount: 4, max: 25 }] },
  'monk/body-and-mind': { effects: [{ t: 'ability', ability: 'dex', amount: 4, max: 25 }, { t: 'ability', ability: 'wis', amount: 4, max: 25 }] },
  'ranger/roving': {
    effects: [{ t: 'speed', mode: 'walk', meters: 3, op: 'add' }, { t: 'note', text: 'Klettern und Schwimmen so schnell wie die Bewegungsrate; nicht in schwerer Rüstung.' }],
  },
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
          { id: 'feat', label: 'Kampfstil-Talent', effects: [], choices: [fightingStyle('style-feat')] },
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
          { id: 'feat', label: 'Kampfstil-Talent', effects: [], choices: [fightingStyle('style-feat')] },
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
            effects: [{ t: 'note', text: 'Bonus auf Intelligenzwürfe (Arkane Kunde, Religion) in Höhe des Weisheitsmodifikators (mindestens +1).' }],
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
            effects: [{ t: 'note', text: 'Bonus auf Intelligenzwürfe (Arkane Kunde, Naturkunde) in Höhe des Weisheitsmodifikators (mindestens +1).' }],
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
    ],
  },
  'barbarian/reckless-attack': { effects: [{ t: 'action', activation: 'other' }] },
  'barbarian/danger-sense': { effects: [{ t: 'saveNote', abilities: ['dex'], text: 'Vorteil, solange du nicht kampfunfähig bist' }] },
  'bard/bardic-inspiration': {
    effects: [
      { t: 'uses', id: 'bardic-inspiration', label: 'Bardische Inspiration', count: { ability: 'cha' }, rest: 'long' },
      { t: 'action', activation: 'bonus', uses: 'bardic-inspiration' },
    ],
  },
  'bard/font-of-inspiration': { effects: [{ t: 'uses', id: 'bardic-inspiration', label: 'Bardische Inspiration', count: { ability: 'cha' }, rest: 'short' }] },
  'cleric/channel-divinity': { effects: [{ t: 'uses', id: 'channel-divinity', label: 'Göttliche Macht fokussieren', count: { column: 'channel-divinity' }, rest: 'long', shortRegain: 1 }] },
  'paladin/channel-divinity': { effects: [{ t: 'uses', id: 'channel-divinity', label: 'Göttliche Macht fokussieren', count: { column: 'channel-divinity' }, rest: 'long', shortRegain: 1 }] },
  'paladin/lay-on-hands': {
    effects: [
      { t: 'uses', id: 'lay-on-hands', label: 'Heilvorrat (TP)', count: { perLevel: 5 }, rest: 'long' },
      { t: 'action', activation: 'bonus', uses: 'lay-on-hands', heal: { mode: 'points', cure: { conditions: ['poisoned'], cost: 5 } } },
    ],
  },
  'paladin/aura-of-protection': { effects: [{ t: 'saveNote', abilities: 'all', text: 'Bonus in Höhe deines Charisma-Modifikators (mindestens +1), auch für Verbündete in der Aura' }] },
  'druid/wild-shape': {
    effects: [
      { t: 'uses', id: 'wild-shape', label: 'Tiergestalt', count: { column: 'wild-shape' }, rest: 'long', shortRegain: 1 },
      { t: 'action', activation: 'bonus', uses: 'wild-shape' },
    ],
  },
  'fighter/second-wind': {
    effects: [
      { t: 'uses', id: 'second-wind', label: 'Durchschnaufen', count: { column: 'second-wind' }, rest: 'long', shortRegain: 1 },
      { t: 'action', activation: 'bonus', uses: 'second-wind', heal: { mode: 'roll', dice: '1W10', bonus: { classLevel: true } } },
    ],
  },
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
    ],
  },
  'extra-attack': { effects: [{ t: 'extraAttack', count: 2 }] },
  'two-extra-attacks': { effects: [{ t: 'extraAttack', count: 3 }] },
  'three-extra-attacks': { effects: [{ t: 'extraAttack', count: 4 }] },
  'monk/monks-focus': { effects: [{ t: 'uses', id: 'focus', label: 'Fokuspunkte', count: { column: 'focus-points' }, rest: 'short' }] },
  'monk/deflect-attacks': { effects: [{ t: 'action', activation: 'reaction' }] },
  'monk/evasion': { effects: [{ t: 'saveNote', abilities: ['dex'], text: 'Entrinnen: bei Erfolg kein Schaden, bei Misserfolg halber' }] },
  'rogue/evasion': { effects: [{ t: 'saveNote', abilities: ['dex'], text: 'Entrinnen: bei Erfolg kein Schaden, bei Misserfolg halber' }] },
  'rogue/cunning-action': { effects: [{ t: 'action', activation: 'bonus' }] },
  'rogue/uncanny-dodge': { effects: [{ t: 'action', activation: 'reaction' }] },
  'sorcerer/font-of-magic': { effects: [{ t: 'uses', id: 'sorcery-points', label: 'Zaubereipunkte', count: { column: 'sorcery-points' }, rest: 'long' }] },
  'wizard/arcane-recovery': { effects: [{ t: 'uses', id: 'arcane-recovery', label: 'Arkane Erholung', count: 1, rest: 'long' }] },
  'warlock/magical-cunning': { effects: [{ t: 'uses', id: 'magical-cunning', label: 'Magische Raffinesse', count: 1, rest: 'long' }] },
  // Mystisches Arkanum: je ein Zauber des 6.–9. Grades (Hexenmeisterstufe 11/13/15/17), jeder einmal je Langer Rast ohne Platz.
  'warlock/mystic-arcanum': {
    choices: [[6, 11], [7, 13], [8, 15], [9, 17]].map(([g, at]) => ({
      id: `arcanum-${g}`, label: `Mystisches Arkanum (${g}. Grad)`, count: 1, at: [at],
      from: { from: 'spells', minLevel: g, maxLevel: g, mode: 'known', uses: `arcanum-${g}` },
    })),
    effects: [[6, 11], [7, 13], [8, 15], [9, 17]].map(([g, at]) => ({ t: 'uses', id: `arcanum-${g}`, label: `Arkanum ${g}. Grad`, count: 1, rest: 'long', level: at })),
  },
  'ability-score-improvement': { choices: [{ id: 'feat', label: 'Talent', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'general' } }] },
  'epic-boon': { choices: [{ id: 'feat', label: 'Epische Gabe', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'epic-boon' } }] },
};

/** Waffenmeisterschaft ohne eigene Spalte im Stufen-Block: Anzahl wie im Text. */
export const MASTERY_COUNT = { paladin: 2, ranger: 2, rogue: 2 };

/** Merkmale mit Optionen als Überschriften (Stufe 3) nach einer Überschrift (Stufe 2): Anzahl und Schlüssel der Wahl. */
export const OPTION_FEATURES = {
  'warlock/eldritch-invocations': { id: 'invocations', label: 'Schauerliche Anrufungen', count: { column: 'invocations' } },
  'sorcerer/metamagic': { id: 'metamagic', label: 'Metamagie', count: 2 },
};

/** Merkmale mit Optionen als Absätze „**Name:** …“: die Wahl (eine aus den Absätzen). */
export const PARAGRAPH_OPTIONS = {
  'ranger/hunter/hunters-prey': { id: 'prey', label: 'Beute des Jägers' },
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
  grappler: { choices: [abilityBoost(['str', 'dex'], 20)] },
  skilled: {
    choices: [{ id: 'skills', label: 'Fertigkeiten', count: 3, from: { from: 'skills' } }],
    effects: [{ t: 'note', text: 'Statt einer Fertigkeit darf es auch ein Werkzeug sein – dann selbst eintragen.' }],
  },
  'magic-initiate': {
    choices: [
      { id: 'cantrips', label: 'Zaubertricks', count: 2, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } },
      { id: 'spell', label: 'Zauber des 1. Grades', count: 1, from: { from: 'spells', minLevel: 1, maxLevel: 1, mode: 'prepared' } },
      castAbility(),
    ],
    effects: [{ t: 'note', text: 'Zauberliste: Druide, Kleriker oder Magier – die Zauber kommen alle aus derselben Liste.' }],
  },
  alert: { effects: [{ t: 'initiative', amount: { pb: true } }] },
  defense: { effects: [{ t: 'acBonus', amount: 1, armored: true }] },
  archery: { effects: [{ t: 'weaponBonus', amount: 2, to: 'attack', weapons: 'ranged' }] },
  'boon-of-dimensional-travel': { choices: [abilityBoost(null, 30)] },
  'boon-of-combat-prowess': { choices: [abilityBoost(null, 30)] },
  'boon-of-the-night-spirit': { choices: [abilityBoost(null, 30)] },
  'boon-of-fate': { choices: [abilityBoost(null, 30)] },
  'boon-of-irresistible-offense': { choices: [abilityBoost(['str', 'dex'], 30)] },
  'boon-of-truesight': { choices: [abilityBoost(null, 30)], effects: [{ t: 'sense', sense: 'truesight', meters: 18 }] },
  'boon-of-spell-recall': { choices: [abilityBoost(['int', 'wis', 'cha'], 30)] },
};

/** Hintergründe: Talent mit Zusatz („Kleriker“) → Klasse der Zauberliste. */
export const FEAT_PARAM_CLASS = { Kleriker: 'cleric', Magier: 'wizard', Druide: 'druid' };

/**
 * Merkmale der Spezies (Schlüssel: `<species-slug>#<Name des Merkmals>`). Dunkelsicht liest der Umsetzer selbst.
 * `levels`: ab welcher Charakterstufe (Vorgabe 1). Tabellen der Abstammungen baut der Umsetzer (LINEAGES).
 */
export const TRAITS = {
  'dragonborn#Drakonischer Flug': { levels: [5] },
  'goliath#Große Gestalt': { levels: [5] },
  'elf#Scharfe Sinne': { choices: [{ id: 'keen-senses', label: 'Fertigkeit', count: 1, from: { from: 'skills', only: ['insight', 'perception', 'survival'] } }] },
  'human#Geschickt': { choices: [{ id: 'skillful', label: 'Fertigkeit', count: 1, from: { from: 'skills' } }] },
  'human#Einfallsreich': { effects: [{ t: 'restGain', rest: 'long', what: 'inspiration' }] },
  'human#Vielseitig': { choices: [{ id: 'versatile', label: 'Herkunftstalent', count: 1, from: { from: 'pages', variant: 'feat', featCategory: 'origin' } }] },
  'tiefling#Außerweltliche Präsenz': { effects: [known('thaumaturgy')] },
  'dwarf#Zwergische Unverwüstlichkeit': { effects: [{ t: 'resist', damage: ['poison'] }] },
  'dwarf#Zwergische Zähigkeit': { effects: [{ t: 'hpPerLevel', amount: 1 }] },
  'gnome#Gnomische Abstammung': {
    choices: [{
      id: 'lineage',
      label: 'Gnomische Abstammung',
      count: 1,
      from: {
        from: 'list',
        options: [
          { id: 'forest-gnome', label: 'Waldgnom', effects: [known('minor-illusion'), prepared('speak-with-animals')], choices: [castAbility('forest-gnome-ability')] },
          { id: 'rock-gnome', label: 'Felsengnom', effects: [known('mending'), known('prestidigitation')], choices: [castAbility('rock-gnome-ability')] },
        ],
      },
    }],
  },
};

/**
 * Abstammungen als Tabelle (Name | 1. Stufe | 3. Stufe | 5. Stufe): Zauber aus den Verweisen der Zellen (Stufe 1 bekannt,
 * Stufe 3/5 stets vorbereitet), dazu je Zeile die Wirkungen der ersten Stufe, die sich nicht aus Verweisen lesen lassen.
 */
export const LINEAGES = {
  'elf#Elfische Abstammung': {
    id: 'lineage',
    rows: {
      Drow: [{ t: 'sense', sense: 'darkvision', meters: 36 }],
      Hochelf: [{ t: 'note', text: 'Taschenspielerei nach jeder langen Rast gegen einen anderen Zaubertrick des Magiers tauschbar.' }],
      Waldelf: [{ t: 'speed', mode: 'walk', meters: 10, op: 'set' }],
    },
  },
  'tiefling#Unholdisches Erbe': {
    id: 'legacy',
    rows: {
      Abyssisch: [{ t: 'resist', damage: ['poison'] }],
      Chthonisch: [{ t: 'resist', damage: ['necrotic'] }],
      Infernalisch: [{ t: 'resist', damage: ['fire'] }],
    },
  },
};

/** Drakonische Abstammung: Tabelle „Drache | Schadensart“ → Resistenz. */
export const DRAGON_ANCESTRY = 'dragonborn#Drakonische Abstammung';

/** Riesische Abstammung: Absätze „**Name (Riese):** …“ → eine Wahl ohne Wirkung. */
export const PARAGRAPH_TRAITS = { 'goliath#Riesische Abstammung': { id: 'ancestry', label: 'Riesische Abstammung' } };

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
