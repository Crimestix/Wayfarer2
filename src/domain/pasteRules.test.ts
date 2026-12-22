import { describe, expect, it } from 'vitest';
import { duplicateChoiceIds, reviveRuleBlock, type Choice, type Effect, type RuleBlock } from './ruleBlocks';
import { cantripsFromText, castingTimeDe, inferRules, parseHeal, itemLine, itemLineDe, parseActivation, parseUses, schoolName, spellLevelLine } from './pasteRules';
import type { PasteBlock, PasteEntry, PasteInline, PastePart } from './pasteTypes';
import { newPage } from './pages';
import type { DocNode, Page, ShelfArea } from './types';

// ---------------------------------------------------------------- Bausteine von Hand (wie KERN-A sie liefern wird)

type Piece = string | PasteInline;
const inl = (x: Piece): PasteInline => (typeof x === 'string' ? { text: x } : x);
const P = (...c: Piece[]): PasteBlock => ({ type: 'p', c: c.map(inl) });
const B = (text: string): PasteInline => ({ text, b: true });
const I = (text: string): PasteInline => ({ text, i: true });
const BI = (text: string): PasteInline => ({ text, b: true, i: true });
const H = (level: 1 | 2 | 3 | 4, text: string): PasteBlock => ({ type: 'h', level, c: [{ text }] });
const T = (caption: string | undefined, head: string[] | null, rows: string[][]): PasteBlock => ({
  type: 'table',
  ...(caption ? { caption } : {}),
  head: head ? head.map((h) => [{ text: h }]) : null,
  rows: rows.map((r) => r.map((c) => [{ text: c }])),
});
const part = (name: string, level: number | null, blocks: PasteBlock[], style: PastePart['style'] = 'heading'): PastePart => ({ name, level, style, blocks });

function entry(e: Partial<PasteEntry> & Pick<PasteEntry, 'kind' | 'title'>): PasteEntry {
  const intro = e.intro ?? [];
  const parts = e.parts ?? [];
  const blocks = e.blocks ?? [...intro, ...parts.flatMap((p) => (p.style === 'heading' ? [H(3, p.level !== null ? `Level ${p.level}: ${p.name}` : p.name), ...p.blocks] : p.blocks))];
  return { key: 'e0', kindSure: 'sure', lang: 'en', parentName: null, hints: [], ...e, intro, parts, blocks };
}

const page = (id: string, title: string, area: ShelfArea | null, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 0, now: 1, title, area }), ...extra });

/** Übersteht der Baustein das Wiederbeleben unverändert (nichts in `rest`)? */
function survives(rule: RuleBlock): void {
  const revived = reviveRuleBlock(JSON.parse(JSON.stringify(rule)));
  expect(revived).toEqual(rule);
}

// ---------------------------------------------------------------- Erfundene Einträge (Aufbau wie pasteSamples.ts)

const EN_SUBCLASS = entry({
  kind: 'subclass',
  title: 'Path of the Ember Heart',
  parentName: 'Barbarian',
  intro: [P(I('Barbarian Subclass')), P('Barbarians of the Ember Heart keep a coal from their home hearth glowing behind their ribs.')],
  parts: [
    part('Kindled Fury', 3, [P('While your Rage is active, your melee weapon hits deal an extra 1d4 Fire damage. You can use this benefit a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.')]),
    part('Ashen Tongue', 3, [P('You gain proficiency in the Intimidation skill, and you learn to speak, read, and write Primordial.')]),
    part('Hearthward', 6, [P("You have Resistance to Cold damage. When a creature within 10 feet of you takes damage, you can take a Reaction to reduce that damage by 1d10. After one use, you can't use it again until you finish a Short Rest or a Long Rest.")]),
    part('Smoke Stride', 10, [P('Your Speed increases by 10 feet, and you gain Darkvision with a range of 60 feet.')]),
    part('Heart of the Pyre', 14, [
      P('As a Bonus Action, you can flare the coal for 1 minute. While it burns, you shed Bright Light in a 20-foot radius. You can do this once per Long Rest.'),
      T('Ember Heart Spells', ['Barbarian Level', 'Spells'], [['3', 'Light, Burning Hands'], ['5', 'Heat Metal']]),
    ]),
  ],
});

const DE_SUBCLASS = entry({
  kind: 'subclass',
  title: 'Pfad des Glutherzens',
  lang: 'de',
  parentName: 'Barbar',
  intro: [P(I('Barbar-Unterklasse')), P('Barbaren des Glutherzens tragen ein Stück Herdglut ihrer Heimat in der Brust.')],
  parts: [
    part('Entfachte Wut', 3, [P('Solange dein Kampfrausch aktiv ist, verursachen deine Nahkampftreffer zusätzlich 1W4 Feuerschaden. Du kannst diesen Vorteil so oft nutzen, wie dein Übungsbonus beträgt, und erhältst alle verbrauchten Anwendungen zurück, wenn du eine Lange Rast beendest.')]),
    part('Herdwacht', 6, [P('Du hast Resistenz gegen Kälteschaden. Als Reaktion kannst du den Schaden einer Kreatur im Umkreis von 3 Metern um 1W10 verringern. Danach kannst du dieses Merkmal erst wieder nach einer Kurzen oder Langen Rast nutzen.')]),
    part('Rauchschritt', 10, [P('Deine Bewegungsrate steigt um 3 Meter, und du erhältst Dunkelsicht mit einer Reichweite von 18 Metern.')]),
    part('Herz des Scheiterhaufens', 14, [P('Als Bonusaktion lässt du die Glut für 1 Minute auflodern. Einmal pro Langer Rast.')]),
  ],
});

const EN_SPELL_LANTERN = entry({
  kind: 'spell',
  title: 'Lantern of Quiet Paths',
  blocks: [
    P(I('Level 2 Divination (Bard, Wizard)')),
    P(B('Casting Time:'), ' Action or Ritual'),
    P(B('Range:'), ' Self'),
    P(B('Components:'), ' V, S, M (a candle stub)'),
    P(B('Duration:'), ' Concentration, up to 1 hour'),
    P('A pale lantern of light floats beside you and leans toward the nearest hidden door within 60 feet.'),
    P(BI('Using a Higher-Level Spell Slot.'), ' The range increases by 30 feet for each spell slot level above 2.'),
  ],
});

const EN_SPELL_THISTLE = entry({
  kind: 'spell',
  title: 'Thistle Spark',
  key: 'e1',
  blocks: [
    P(I('Evocation Cantrip (Druid, Sorcerer)')),
    P(B('Casting Time:'), ' Action'),
    P(B('Range:'), ' 60 feet'),
    P(B('Components:'), ' V, S'),
    P(B('Duration:'), ' Instantaneous'),
    P('A burr of green sparks strikes one creature you can see. Make a ranged spell attack. On a hit, the target takes 1d8 Lightning damage.'),
    P(BI('Cantrip Upgrade.'), ' The damage increases by 1d8 when you reach levels 5, 11, and 17.'),
  ],
});

/** PDF-Gliederung (Kopfzeilen fett wie bei plainToBlocks). */
const DE_SPELL = entry({
  kind: 'spell',
  title: 'Laterne der stillen Pfade',
  lang: 'de',
  blocks: [
    P('Erkenntnismagie des 2. Grades (Barde, Magier)'),
    P(B('Zeitaufwand:'), ' Aktion oder Ritual'),
    P(B('Reichweite:'), ' Selbst'),
    P(B('Komponenten:'), ' V, G, M (ein Kerzenstummel)'),
    P(B('Wirkungsdauer:'), ' Konzentration, bis zu 1 Stunde'),
    P('Eine blasse Laterne aus Licht schwebt neben dir und neigt sich zur nächsten verborgenen Tür im Umkreis von 18 Metern.'),
    P(B('Auf höheren Graden:'), ' Die Reichweite steigt für jeden Grad über 2 um 9 Meter.'),
  ],
});

const DE_FEAT = entry({
  kind: 'feat',
  title: 'Funkenhüter',
  lang: 'de',
  intro: [P(I('Herkunftstalent')), P('Du hast gelernt, kleine Flammen zu hüten. Du erhältst folgende Vorzüge.')],
  parts: [
    part('Glutsprache', null, [P(' Du erhältst Übung in der Fertigkeit Naturkunde.')], 'lead'),
    part('Warme Hände', null, [P(' Als Aktion kannst du eine Kreatur, die du berührst, wärmen. Sie erhält 1W4 temporäre Trefferpunkte. Du kannst dies einmal pro Langer Rast tun.')], 'lead'),
  ],
});

const EN_FEAT = entry({
  kind: 'feat',
  title: 'Moss Walker',
  intro: [P(I('General Feat (Prerequisite: Level 4+)')), P('You gain the following benefits.')],
  parts: [
    part('Ability Score Increase', null, [P(' Increase your Strength or Constitution score by 1, up to a maximum of 20.')], 'lead'),
    part('Soft Tread', null, [P(" Difficult Terrain made of plants doesn't cost you extra movement.")], 'lead'),
  ],
});

const EN_BACKGROUND = entry({
  kind: 'background',
  title: 'Lamplighter',
  blocks: [
    P(B('Ability Scores:'), ' Dexterity, Wisdom, Charisma'),
    P(B('Feat:'), ' Alert (see chapter 5)'),
    P(B('Skill Proficiencies:'), ' Perception and Stealth'),
    P(B('Tool Proficiency:'), " Tinker's Tools"),
    P(B('Equipment:'), ' ', I('Choose A or B:'), " (A) Tinker's Tools, Lamp, 2 flasks of Oil, Traveler's Clothes, 9 GP; or (B) 50 GP"),
    P('You walked the night streets of the harbor town with a long pole and a pocket full of wicks.'),
  ],
});

const DE_SPECIES = entry({
  kind: 'species',
  title: 'Moosling',
  lang: 'de',
  intro: [
    P('Mooslinge sind kleine, geduldige Leute aus den Nebelwäldern von Elaris.'),
    P(B('Kreaturtyp:'), ' Humanoide'),
    P(B('Größe:'), ' Klein (etwa 90–120 cm)'),
    P(B('Bewegungsrate:'), ' 9 Meter'),
    P('Als Moosling hast du folgende Merkmale.'),
  ],
  parts: [
    part('Dunkelsicht', null, [P(' Du hast Dunkelsicht mit einer Reichweite von 18 Metern.')], 'lead'),
    part('Waldruhe', null, [P(' Du hast Vorteil bei Rettungswürfen gegen den Zustand Verängstigt.')], 'lead'),
    part('Sporenwolke', null, [P(' Als Bonusaktion stößt du eine Wolke aus Sporen aus. Du kannst dieses Merkmal so oft nutzen, wie dein Übungsbonus beträgt, und erhältst alle Anwendungen nach einer Langen Rast zurück.')], 'lead'),
  ],
});

const EN_ITEM = entry({
  kind: 'item',
  title: 'Lantern of the Drowned Choir',
  blocks: [
    P(I('Wondrous Item, Rare (Requires Attunement by a Bard or Cleric)')),
    P("This green-glass lantern hums faintly. While it is lit, you can take a Magic action to hear the last words spoken within 30 feet of it. Once used, this property can't be used again until the next dawn."),
    P(B('Weight:'), ' 2 lb.'),
  ],
});

const EN_CLASS = entry({
  kind: 'class',
  title: 'Lanternkeeper',
  intro: [
    P('Core Lanternkeeper Traits'),
    T(undefined, ['Primary Ability', 'Wisdom'], [
      ['Hit Point Die', 'D8 per Lanternkeeper level'],
      ['Saving Throw Proficiencies', 'Wisdom and Charisma'],
      ['Skill Proficiencies', 'Choose 2: Insight, Medicine, Perception, or Survival'],
      ['Weapon Proficiencies', 'Simple weapons'],
      ['Armor Training', 'Light armor and Shields'],
    ]),
    T(undefined, ['Level', 'Proficiency Bonus', 'Class Features', 'Glimmers'], [
      ['1', '+2', 'Wick Sense, Spellcasting', '2'],
      ['2', '+2', 'Shade Step', '2'],
      ['3', '+2', 'Lanternkeeper Subclass', '3'],
    ]),
  ],
  parts: [
    part('Wick Sense', 1, [P('You can sense candles, lamps, and fires within 30 feet of you. This works a number of times equal to your Wisdom modifier (minimum of once), regaining every spent use after a Long Rest.')]),
    part('Shade Step', 2, [P('As a Bonus Action, you teleport up to 15 feet to an unoccupied space you can see that is in Dim Light or Darkness.')]),
  ],
});

// ---------------------------------------------------------------- B1 parseUses

describe('parseUses (B1)', () => {
  it('englisch', () => {
    expect(parseUses('You can use this benefit a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.', 'en'))
      .toMatchObject({ count: { pb: true }, rest: 'long', sure: 'sure' });
    expect(parseUses('You can do this once per Long Rest.', 'en')).toMatchObject({ count: 1, rest: 'long', sure: 'sure' });
    expect(parseUses("After one use, you can't use it again until you finish a Short Rest or a Long Rest.", 'en')).toMatchObject({ count: 1, rest: 'short', sure: 'sure' });
    expect(parseUses('until you finish a Short or Long Rest', 'en')).toMatchObject({ count: 1, rest: 'short' });
    expect(parseUses('This works a number of times equal to your Wisdom modifier (minimum of once), regaining every spent use after a Long Rest.', 'en'))
      .toMatchObject({ count: { ability: 'wis' }, rest: 'long', sure: 'sure' });
    expect(parseUses('You can use it twice, and you regain all expended uses when you finish a Long Rest.', 'en')).toMatchObject({ count: 2, rest: 'long' });
    expect(parseUses("Once used, this property can't be used again until the next dawn.", 'en')).toMatchObject({ count: 1, rest: 'long', sure: 'unsure' });
    expect(parseUses('until the next dawn', 'en')).toMatchObject({ rest: 'long', sure: 'unsure' });
  });
  it('deutsch', () => {
    expect(parseUses('Du kannst diesen Vorteil so oft nutzen, wie dein Übungsbonus beträgt, und erhältst alle verbrauchten Anwendungen zurück, wenn du eine Lange Rast beendest.', 'de'))
      .toMatchObject({ count: { pb: true }, rest: 'long', sure: 'sure' });
    expect(parseUses('Einmal pro Langer Rast.', 'de')).toMatchObject({ count: 1, rest: 'long', sure: 'sure' });
    expect(parseUses('Danach kannst du dieses Merkmal erst wieder nach einer Kurzen oder Langen Rast nutzen.', 'de')).toMatchObject({ count: 1, rest: 'short', sure: 'sure' });
    expect(parseUses('Du kannst dies einmal pro Tag tun.', 'de')).toMatchObject({ count: 1, rest: 'long', sure: 'unsure' });
    expect(parseUses('Du kannst dieses Merkmal so oft einsetzen, wie es deinem Charismamodifikator entspricht (mindestens einmal), und erhältst alles nach einer langen Rast zurück.', 'de'))
      .toMatchObject({ count: { ability: 'cha' }, rest: 'long' });
    expect(parseUses('Du kannst dieses Merkmal erst nach einer langen Rast erneut verwenden.', 'de')).toMatchObject({ count: 1, rest: 'long' });
    expect(parseUses('Du kannst es dreimal tun und erhältst alle Anwendungen nach einer kurzen Rast zurück.', 'de')).toMatchObject({ count: 3, rest: 'short' });
  });
  it('kein Muster → null', () => {
    expect(parseUses('Du erhältst 1W4 temporäre Trefferpunkte.', 'de')).toBeNull();
    expect(parseUses('Sie erhält 1W4 temporäre Trefferpunkte.', 'de')).toBeNull();
    expect(parseUses('You shed Bright Light in a 20-foot radius.', 'en')).toBeNull();
    // Nur „Rast“ ohne Anzahl: keine Nutzungen erfunden.
    expect(parseUses('Nach einer kurzen Rast erhältst du eine verbrauchte Anwendung zurück.', 'de')).toBeNull();
  });
  it('Zitat gekürzt auf höchstens 120 Zeichen', () => {
    const long = `${'Very long sentence '.repeat(10)}once per Long Rest.`;
    const r = parseUses(long, 'en');
    expect(r?.quote.length).toBeLessThanOrEqual(120);
  });
});

// ---------------------------------------------------------------- B2 parseActivation

describe('parseActivation (B2)', () => {
  it('englisch und deutsch', () => {
    expect(parseActivation('As a Bonus Action, you can flare the coal.', 'en')?.activation).toBe('bonus');
    expect(parseActivation('you can take a Reaction to reduce that damage by 1d10', 'en')?.activation).toBe('reaction');
    expect(parseActivation('While it is lit, you can take a Magic action to hear the last words.', 'en')?.activation).toBe('action');
    expect(parseActivation('Als Bonusaktion lässt du die Glut auflodern.', 'de')?.activation).toBe('bonus');
    expect(parseActivation('Als Reaktion kannst du den Schaden verringern.', 'de')?.activation).toBe('reaction');
    expect(parseActivation('Als Aktion kannst du eine Kreatur wärmen.', 'de')?.activation).toBe('action');
  });
  it('„Bonus“ allein und Angriffsaktion → null', () => {
    expect(parseActivation('You gain a Bonus to the roll.', 'en')).toBeNull();
    expect(parseActivation('Bonus', 'de')).toBeNull();
    expect(parseActivation('Wenn du in deinem Zug die Angriffsaktion ausführst, greifst du zweimal an.', 'de')).toBeNull();
  });
  it('erste Nennung im Satz gilt', () => {
    expect(parseActivation('Als Bonusaktion kannst du die Spurt-Aktion ausführen; als Reaktion nicht.', 'de')?.activation).toBe('bonus');
  });
});

// ---------------------------------------------------------------- B3/B4 Unterklasse

const effectsOf = (inf: ReturnType<typeof inferRules>, i: number): Effect[] => inf.parts.find((p) => p.part === i)?.rule.rule.effects ?? [];

describe('inferRules Unterklasse (B3, B4)', () => {
  it('englisch: Teile mit Stufen, Nutzungen, Übungen, Sprache, Resistenz, Reaktion, Bewegung, Sinn, Bonusaktion', () => {
    const inf = inferRules(EN_SUBCLASS);
    expect(inf.head?.rule.variant).toBe('subclass');
    expect(inf.parts.map((p) => (p.rule.rule.variant === 'feature' ? p.rule.rule.levels : []))).toEqual([[3], [3], [6], [10], [14]]);
    expect(effectsOf(inf, 0)).toContainEqual({ t: 'uses', id: 'u0', label: 'Kindled Fury', count: { pb: true }, rest: 'long' });
    expect(effectsOf(inf, 1)).toContainEqual({ t: 'prof', what: 'skill', ids: ['intimidation'] });
    expect(effectsOf(inf, 1)).toContainEqual({ t: 'prof', what: 'language', ids: ['primordial'] });
    const hearth = effectsOf(inf, 2);
    expect(hearth).toContainEqual({ t: 'resist', damage: ['cold'] });
    expect(hearth).toContainEqual({ t: 'action', activation: 'reaction', uses: 'u2' });
    expect(hearth).toContainEqual({ t: 'uses', id: 'u2', label: 'Hearthward', count: 1, rest: 'short' });
    expect(new Set(effectsOf(inf, 3))).toEqual(new Set([{ t: 'speed', mode: 'walk', meters: 3, op: 'add' }, { t: 'sense', sense: 'darkvision', meters: 18 }]));
    const pyre = effectsOf(inf, 4);
    expect(pyre).toContainEqual({ t: 'action', activation: 'bonus', uses: 'u4' });
    expect(pyre).toContainEqual({ t: 'uses', id: 'u4', label: 'Heart of the Pyre', count: 1, rest: 'long' });
    for (const p of inf.parts) survives(p.rule.rule);
    survives(inf.head!.rule);
    expect(duplicateChoiceIds(inf.parts.map((p) => p.rule.rule))).toEqual([]);
    // Jede Wirkung trägt ihre Herkunft.
    for (const p of inf.parts) for (let i = 0; i < p.rule.rule.effects.length; i++) expect(p.rule.fields.some((f) => f.path === `effects[${i}]`)).toBe(true);
  });

  it('deutsch: dieselben Muster, Meter wie gedruckt', () => {
    const inf = inferRules(DE_SUBCLASS);
    expect(effectsOf(inf, 0)).toContainEqual(expect.objectContaining({ t: 'uses', count: { pb: true }, rest: 'long' }));
    const herd = effectsOf(inf, 1);
    expect(herd).toContainEqual({ t: 'resist', damage: ['cold'] });
    expect(herd).toContainEqual({ t: 'action', activation: 'reaction', uses: 'u1' });
    expect(herd).toContainEqual(expect.objectContaining({ t: 'uses', count: 1, rest: 'short' }));
    expect(new Set(effectsOf(inf, 2))).toEqual(new Set([{ t: 'speed', mode: 'walk', meters: 3, op: 'add' }, { t: 'sense', sense: 'darkvision', meters: 18 }]));
    expect(effectsOf(inf, 3)).toContainEqual({ t: 'action', activation: 'bonus', uses: 'u3' });
    for (const p of inf.parts) survives(p.rule.rule);
  });

  it('Zaubertabelle (B5): vorhandene Zauber werden vorbereitet, fehlende ein Hinweis', () => {
    const pages = [
      page('sp-light', 'Licht', 'spells', { aliases: ['Light'] }),
      page('sp-burn', 'Brennende Hände', 'spells', { aliases: ['Burning Hands'] }),
      page('sp-trash', 'Heat Metal', 'spells', { deletedAt: 5 }),
    ];
    const inf = inferRules(EN_SUBCLASS, pages);
    const eff = inf.head!.rule.effects;
    expect(eff).toContainEqual({ t: 'spell', spell: 'sp-light', mode: 'prepared', level: 3 });
    expect(eff).toContainEqual({ t: 'spell', spell: 'sp-burn', mode: 'prepared', level: 3 });
    expect(eff).toContainEqual({ t: 'note', text: 'Immer vorbereitet ab Stufe 5: Heat Metal', level: 5 });
    expect(inf.hints.some((h) => h.code === 'field-missing' && h.text.includes('Heat Metal'))).toBe(true);
    survives(inf.head!.rule);
    // Ohne Kampagne: nur Hinweise, nichts geraten.
    expect(inferRules(EN_SUBCLASS).head!.rule.effects.every((e) => e.t === 'note')).toBe(true);
  });

  it('ein Teil ohne Stufe und ohne Wirkung bekommt keinen Baustein', () => {
    const e = entry({ kind: 'subclass', title: 'X', parts: [part('Lore', null, [P('Old stories of the ember.')])] });
    expect(inferRules(e).parts).toEqual([]);
  });
});

// ---------------------------------------------------------------- B6/B7 Zauber

const valueOf = (inf: ReturnType<typeof inferRules>, key: string) => inf.values.find((v) => v.key === key)?.value;

describe('inferRules Zauber (B6, B7)', () => {
  it('englisch: Grad, Schule, Kopfzeilen, Ritual, Konzentration, Klassen, höhere Grade, verbrauchte Zeilen', () => {
    const inf = inferRules(EN_SPELL_LANTERN);
    expect(inf.head).toBeNull();
    expect(valueOf(inf, 'spell-level')).toBe(2);
    expect(valueOf(inf, 'school')).toBe('Erkenntnismagie');
    expect(valueOf(inf, 'casting-time')).toBe('Aktion');
    expect(valueOf(inf, 'ritual')).toBe('Ja');
    expect(valueOf(inf, 'range')).toBe('Self');
    expect(valueOf(inf, 'components')).toBe('V, S, M (a candle stub)');
    expect(valueOf(inf, 'duration')).toBe('Concentration, up to 1 hour');
    expect(valueOf(inf, 'concentration')).toBe('Ja');
    expect(inf.spell).toEqual({ classes: ['Bard', 'Wizard'], higherAt: 6, consumed: [0, 1, 2, 3, 4] });
  });
  it('Zaubertrick', () => {
    const inf = inferRules(EN_SPELL_THISTLE);
    expect(valueOf(inf, 'spell-level')).toBe(0);
    expect(valueOf(inf, 'school')).toBe('Hervorrufungsmagie');
    expect(valueOf(inf, 'ritual')).toBe('Nein');
    expect(valueOf(inf, 'concentration')).toBe('Nein');
    expect(inf.spell?.classes).toEqual(['Druid', 'Sorcerer']);
  });
  it('deutsch (PDF-Gliederung)', () => {
    const inf = inferRules(DE_SPELL);
    expect(valueOf(inf, 'spell-level')).toBe(2);
    expect(valueOf(inf, 'school')).toBe('Erkenntnismagie');
    expect(valueOf(inf, 'casting-time')).toBe('Aktion');
    expect(valueOf(inf, 'ritual')).toBe('Ja');
    expect(valueOf(inf, 'concentration')).toBe('Ja');
    expect(inf.spell?.classes).toEqual(['Barde', 'Magier']);
    // „Auf höheren Graden:“ ist keine Kopfzeile – bleibt Text.
    expect(inf.spell?.higherAt).toBe(6);
    expect(inf.spell?.consumed).toEqual([0, 1, 2, 3, 4]);
  });
  it('Grad-Zeilen in vielen Formen', () => {
    expect(spellLevelLine('Level 3 Necromancy (Cleric)')).toMatchObject({ level: 3, school: 'Necromancy', classes: ['Cleric'] });
    expect(spellLevelLine('2nd-level illusion (ritual)')).toMatchObject({ level: 2, school: 'illusion', ritual: true, classes: [] });
    expect(spellLevelLine('Hervorrufungs-Zaubertrick (Druide)')).toMatchObject({ level: 0, school: 'Hervorrufungs' });
    expect(spellLevelLine('Zaubertrick der Bannmagie')).toMatchObject({ level: 0, school: 'Bannmagie' });
    expect(spellLevelLine('3. Grad, Nekromantie (Kleriker, Magier)')).toMatchObject({ level: 3, school: 'Nekromantie', classes: ['Kleriker', 'Magier'] });
    expect(spellLevelLine('A pale lantern of light floats beside you.')).toBeNull();
  });
  it('fehlende Kopfzeilen → Hinweise, keine erfundenen Werte', () => {
    const inf = inferRules(entry({ kind: 'spell', title: 'Odd', blocks: [P('Just text.')] }));
    expect(inf.values).toEqual([]);
    expect(inf.hints.filter((h) => h.code === 'field-missing').length).toBeGreaterThanOrEqual(5);
  });
});

// ---------------------------------------------------------------- B8 Talent

describe('inferRules Talent (B8)', () => {
  it('deutsch: Herkunftstalent, Fertigkeit, Nutzungen und Aktion am Teil', () => {
    const inf = inferRules(DE_FEAT);
    const r = inf.head!.rule;
    expect(r.variant).toBe('feat');
    if (r.variant !== 'feat') return;
    expect(r.category).toBe('origin');
    expect(r.prerequisite).toBe('');
    expect(r.effects).toContainEqual({ t: 'prof', what: 'skill', ids: ['nature'] });
    expect(r.effects).toContainEqual({ t: 'uses', id: 'u1', label: 'Warme Hände', count: 1, rest: 'long' });
    // „… erhält 1W4 temporäre Trefferpunkte“: die Aktion wird ein Knopf für temporäre TP (statt einer schlichten Aktion).
    expect(r.effects).toContainEqual({ t: 'tempHp', dice: '1W4', activation: 'action', uses: 'u1' });
    expect(inf.parts).toEqual([]);
    survives(r);
    expect(valueOf(inf, 'feat-category')).toBe('Herkunftstalent');
  });
  it('englisch: Voraussetzung, Mindeststufe, Attributswahl; „Soft Tread“ ohne Wirkung', () => {
    const inf = inferRules(EN_FEAT);
    const r = inf.head!.rule;
    if (r.variant !== 'feat') throw new Error('feat erwartet');
    expect(r.category).toBe('general');
    expect(r.prerequisite).toBe('Level 4+');
    expect(r.minLevel).toBe(4);
    expect(r.choices).toEqual([{ id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', only: ['str', 'con'], amount: 1, max: 20 } }]);
    expect(r.effects).toEqual([]);
    expect(r.repeatable).toBe(false);
    survives(r);
    expect(valueOf(inf, 'prerequisite')).toBe('Level 4+');
    expect(valueOf(inf, 'feat-category')).toBe('General Feat');
  });
  it('Wiederholbar wird erkannt', () => {
    const e = entry({ kind: 'feat', title: 'Y', intro: [P(I('General Feat'))], parts: [part('Repeatable', null, [P(' You can take this feat more than once.')], 'lead')] });
    const r = inferRules(e).head!.rule;
    expect(r.variant === 'feat' && r.repeatable).toBe(true);
  });
});

// ---------------------------------------------------------------- B9/B10 Hintergrund und Spezies

describe('inferRules Hintergrund und Spezies (B9, B10)', () => {
  it('Hintergrund englisch: Attribute, Fertigkeiten, Werkzeug, Talent nur als Seite', () => {
    const inf = inferRules(EN_BACKGROUND);
    const r = inf.head!.rule;
    if (r.variant !== 'background') throw new Error('background erwartet');
    expect(r.abilities).toEqual(['dex', 'wis', 'cha']);
    expect(r.effects).toContainEqual({ t: 'prof', what: 'skill', ids: ['perception', 'stealth'] });
    expect(r.effects).toContainEqual({ t: 'prof', what: 'tool', ids: ['tinkers-tools'] });
    expect(r.feat).toBeNull();
    // Ohne Gegenstandsseiten: A/B mit Namen und Gold, die Namen als Hinweis.
    expect(r.equipment).toEqual([
      { id: 'A', items: [{ name: "Tinker's Tools", qty: 1 }, { name: 'Lamp', qty: 1 }, { name: 'Oil', qty: 2 }, { name: "Traveler's Clothes", qty: 1 }], gold: 9 },
      { id: 'B', items: [], gold: 50 },
    ]);
    expect(inf.hints.some((h) => h.code === 'field-missing' && h.at === 'feat')).toBe(true);
    expect(inf.hints.some((h) => h.code === 'field-unsure' && h.at === 'equipment')).toBe(true);
    expect(inf.consumed).toEqual([0, 1, 2, 3, 4]);
    survives(r);
    const withFeat = inferRules(EN_BACKGROUND, [page('feat-alert', 'Aufmerksam', 'rules', { aliases: ['Alert'] })]).head!.rule;
    expect(withFeat.variant === 'background' && withFeat.feat).toEqual({ page: 'feat-alert' });
  });
  it('Spezies deutsch: Größe, Bewegung, Typ; Merkmale mit Sinn, Rettungswurf, Bonusaktion und Nutzungen', () => {
    const inf = inferRules(DE_SPECIES);
    const r = inf.head!.rule;
    if (r.variant !== 'species') throw new Error('species erwartet');
    expect(r.size).toEqual(['small']);
    expect(r.speed).toBe(9);
    expect(r.creatureType).toBe('Humanoide');
    expect(effectsOf(inf, 0)).toEqual([{ t: 'sense', sense: 'darkvision', meters: 18 }]);
    expect(effectsOf(inf, 1)).toEqual([{ t: 'saveNote', abilities: 'all', text: 'Du hast Vorteil bei Rettungswürfen gegen den Zustand Verängstigt.' }]);
    expect(effectsOf(inf, 2)).toEqual([
      { t: 'uses', id: 'u2', label: 'Sporenwolke', count: { pb: true }, rest: 'long' },
      { t: 'action', activation: 'bonus', uses: 'u2' },
    ]);
    expect(inf.consumed).toEqual([1, 2, 3]);
    survives(r);
    for (const p of inf.parts) survives(p.rule.rule);
    expect(duplicateChoiceIds([r, ...inf.parts.map((p) => p.rule.rule)])).toEqual([]);
  });
  it('„Small or Medium“ → beide Größen; fehlende Größe → Vorgabe mit Hinweis', () => {
    const both = inferRules(entry({ kind: 'species', title: 'Z', intro: [P(B('Size:'), ' Small or Medium (chosen when you select this species)'), P(B('Speed:'), ' 30 feet')] }));
    const r = both.head!.rule;
    expect(r.variant === 'species' && r.size).toEqual(['small', 'medium']);
    expect(r.variant === 'species' && r.speed).toBe(9);
    const none = inferRules(entry({ kind: 'species', title: 'Z', intro: [P('Nothing here.')] }));
    expect(none.head!.rule).toEqual({ variant: 'species', choices: [], effects: [], size: ['medium'], speed: 9, creatureType: 'Humanoide' });
    expect(none.hints.filter((h) => h.code === 'field-missing').map((h) => h.at)).toEqual(['size', 'speed', 'creatureType']);
  });
});

// ---------------------------------------------------------------- B11/B12 Gegenstand, Klasse, nichts erfinden

describe('inferRules Gegenstand, Klasse, Seite (B11, B12)', () => {
  it('Gegenstand: Art, Seltenheit, Einstimmung, Gewicht; Baustein mit Aktion einmal bis zum Morgengrauen', () => {
    const inf = inferRules(EN_ITEM);
    expect(valueOf(inf, 'item-category')).toBe('Wundersamer Gegenstand');
    expect(valueOf(inf, 'rarity')).toBe('Selten');
    expect(valueOf(inf, 'attunement')).toBe('Ja (Requires Attunement by a Bard or Cleric)');
    expect(valueOf(inf, 'weight')).toBe('2 lb.');
    expect(inf.head?.rule).toEqual({
      variant: 'item', needs: 'attuned', base: null, choices: [],
      effects: [{ t: 'uses', id: 'dawn', label: 'Einmal bis zum Morgengrauen', count: 1, rest: 'long' }, { t: 'action', activation: 'action', uses: 'dawn' }],
    });
    expect(inf.parts).toEqual([]);
    expect(inf.consumed).toEqual([0, 2]);
  });
  it('Gegenstand mit Zauber: kursiver englischer Name findet die Zauberseite über den Zweitnamen; feste SG; ohne Einstimmung „angelegt“', () => {
    const pages = [page('sp-frost', 'Frostlicht', 'spells', { aliases: ['Frost Glimmer'] }), page('sp-other', 'Glutpfeil', 'spells')];
    const inf = inferRules(entry({
      kind: 'item',
      title: 'Wand of Pale Stars',
      blocks: [
        P(I('Wand, Uncommon')),
        P('This wand has 5 charges. While holding it, you can expend 1 charge to cast ', I('Frost Glimmer'), ' (save DC 13) from it. The wand regains 1d4 + 1 expended charges daily at dawn.'),
      ],
    }), pages);
    const r = inf.head!.rule;
    expect(r.variant === 'item' && r.needs).toBe('equipped');
    expect(r.effects).toContainEqual({ t: 'spellDc', spell: 'sp-frost', dc: 13 });
    expect(r.effects.find((e) => e.t === 'spell')).toMatchObject({ spell: 'sp-frost', uses: 'charges' });
    expect(r.effects.some((e) => e.t === 'spell' && e.spell === 'sp-other')).toBe(false);
    survives(r);
    // Tränke und Schriftrollen bekommen keinen Baustein.
    expect(inferRules(entry({ kind: 'item', title: 'Draught', blocks: [P(I('Potion, Common')), P('You have Resistance to Fire damage for 1 hour.')] })).head).toBeNull();
  });
  it('Art-Zeilen deutsch und ohne Einstimmung', () => {
    expect(itemLine('Wundersamer Gegenstand, ungewöhnlich (erfordert Einstimmung)')).toEqual({ category: 'Wundersamer Gegenstand', rarity: 'ungewöhnlich', attunement: 'erfordert Einstimmung' });
    expect(itemLine('Ring, very rare')).toEqual({ category: 'Ring', rarity: 'very rare', attunement: 'Nein' });
    expect(itemLine('Armor (Plate), legendary (requires attunement)')).toEqual({ category: 'Armor (Plate)', rarity: 'legendary', attunement: 'requires attunement' });
    expect(itemLine('This lantern hums.')).toBeNull();
  });
  it('Klasse: Trefferwürfel, Attribute, Übungen, Fertigkeitenwahl, Unterklasse ab Stufe, Merkmale', () => {
    const inf = inferRules(EN_CLASS);
    const r = inf.head!.rule;
    if (r.variant !== 'class') throw new Error('class erwartet');
    expect(r.hitDie).toBe(8);
    expect(r.primary).toEqual(['wis']);
    expect(r.effects).toEqual([
      { t: 'prof', what: 'save', ids: ['wis', 'cha'] },
      { t: 'prof', what: 'armor', ids: ['light', 'shield'] },
      { t: 'prof', what: 'weapon', ids: ['simple'] },
    ]);
    expect(r.choices).toEqual([{ id: 'skills', label: 'Fertigkeiten', count: 2, from: { from: 'skills', only: ['insight', 'medicine', 'perception', 'survival'] } }]);
    expect(r.subclassLevel).toBe(3);
    expect(r.equipment).toEqual([]);
    expect(effectsOf(inf, 0)).toContainEqual(expect.objectContaining({ t: 'uses', count: { ability: 'wis' }, rest: 'long' }));
    expect(effectsOf(inf, 1)).toEqual([{ t: 'action', activation: 'bonus' }]);
    expect(valueOf(inf, 'hit-die')).toBe('D8 per Lanternkeeper level');
    expect(inf.consumed).toEqual([1]);
    survives(r);
  });
  it('Klasse ohne Trefferwürfel → W8 mit Hinweis (nichts erfinden)', () => {
    const inf = inferRules(entry({ kind: 'class', title: 'Bare', intro: [P('A class without a table.')] }));
    const r = inf.head!.rule;
    expect(r.variant === 'class' && r.hitDie).toBe(8);
    expect(inf.hints.some((h) => h.code === 'field-missing' && h.at === 'hitDie')).toBe(true);
  });
  it('Seite: nichts', () => {
    const inf = inferRules(entry({ kind: 'page', title: 'Die Brückenwächter von Varn', lang: 'de', blocks: [P('Seit dem dritten Winter bewachen sie die Brücke. Einmal pro Langer Rast erzählen sie davon.')] }));
    expect(inf).toEqual({ head: null, parts: [], values: [], spell: null, consumed: [], hints: [] });
  });
  it('deterministisch', () => {
    expect(inferRules(EN_SUBCLASS)).toEqual(inferRules(EN_SUBCLASS));
    expect(inferRules(DE_SPECIES)).toEqual(inferRules(DE_SPECIES));
  });
});

// ---------------------------------------------------------------- Gegenprobe: SRD 5.2.1 (deutscher Text, CC-BY)

type SrdInl = string | { type: 'b' | 'i' | 'ref'; text?: string; id?: string };
type SrdBlk =
  | { type: 'p'; c: SrdInl[] }
  | { type: 'h'; level: number; c: SrdInl[] }
  | { type: 'ul' | 'ol'; items: SrdBlk[][] }
  | { type: 'table'; title?: string; head: SrdInl[][] | null; rows: SrdInl[][][] }
  | { type: 'note'; c: SrdBlk[] }
  | { type: 'refs'; label: string; items: unknown[] };
interface SrdRuleOut { slug?: string; rule: RuleBlock }
interface SrdFeat { name: string; levels: number[]; body: SrdBlk[]; rules?: SrdRuleOut[] }
interface SrdClassJson { entries: { name: string; features: SrdFeat[]; subclasses: { name: string; features: SrdFeat[] }[] }[] }
interface SrdSpeciesJson { entries: { name: string; creatureType: string; size: string; speed: string; traits: { name: string; body: SrdBlk[] }[]; rules?: SrdRuleOut[] }[] }
interface SrdFeatsJson { entries: { id: string; name: string; nameEn: string; categoryText: string; prerequisite: string; body: SrdBlk[]; rules?: SrdRuleOut[] }[] }
interface SrdBgJson { entries: { name: string; abilitiesText: string; feat: { id: string }; skills: string; tool: string; equipment: string; rules?: SrdRuleOut[] }[] }

const DEBUG = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env['PASTE_DEBUG'] !== undefined;
const files = import.meta.glob('../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const srd = <T,>(name: string): T => files[`../../content/srd-5.2.1/de/${name}.json`] as T;

const toInline = (c: readonly SrdInl[]): PasteInline[] =>
  c.map((x) => (typeof x === 'string' ? { text: x } : x.type === 'b' ? { text: x.text ?? '', b: true as const } : x.type === 'i' ? { text: x.text ?? '', i: true as const } : { text: x.text ?? '' })).filter((x) => x.text !== '');
function toBlocks(bs: readonly SrdBlk[]): PasteBlock[] {
  return bs.flatMap((b): PasteBlock[] => {
    switch (b.type) {
      case 'p':
        return [{ type: 'p', c: toInline(b.c) }];
      case 'h':
        return [{ type: 'h', level: Math.min(6, Math.max(1, b.level)) as 1, c: toInline(b.c) }];
      case 'ul':
      case 'ol':
        return [{ type: b.type, items: b.items.map(toBlocks) }];
      case 'table':
        return [{ type: 'table', ...(b.title ? { caption: b.title } : {}), head: b.head ? b.head.map((c) => toInline(Array.isArray(c) ? c : [c])) : null, rows: b.rows.map((r) => r.map((c) => toInline(Array.isArray(c) ? c : [c]))) }];
      case 'note':
        return toBlocks(b.c);
      case 'refs':
        return [];
    }
  });
}

/** Vergleichbare Kennzeichen einer Wirkung bzw. Wahl (Hinweise `note` zählen nicht – sie sind Freitext). */
function sig(e: Effect): string | null {
  switch (e.t) {
    case 'uses': {
      const c = e.count;
      const k = typeof c === 'number' ? `n${c}` : 'pb' in c ? 'pb' : 'ability' in c ? `ab-${c.ability}` : 'column' in c ? 'column' : 'perLevel';
      return `uses:${k}:${e.rest}`;
    }
    case 'action': return `action:${e.activation}`;
    // Aktion mit Preis aus einem Vorrat: im SRD-Baustein steht dafür die schlichte Aktion.
    case 'optionAction': return e.cost && e.activation !== 'other' ? `action:${e.activation}` : e.t;
    case 'prof': return `prof:${e.what}:${[...e.ids].sort().join(',')}`;
    case 'sense': return `sense:${e.sense}:${e.meters}`;
    case 'speed': return `speed:${e.mode}:${e.op}:${e.meters}`;
    case 'resist': return `resist:${[...e.damage].sort().join(',')}${e.immune ? ':immune' : ''}`;
    case 'saveNote': return `saveNote:${e.abilities === 'all' ? 'all' : [...e.abilities].sort().join(',')}`;
    case 'ability': return `ability:${e.ability}:${e.amount}`;
    case 'extraAttack': return `extraAttack:${e.count}`;
    case 'hpPerLevel': return `hpPerLevel:${e.amount}`;
    case 'acBase': return `acBase:${e.base}:${[...e.abilities].sort().join(',')}:${e.shield}`;
    // Vorteil auf einen Rettungswurf: im Text gelesen als Rettungswurf-Hinweis.
    case 'advantage': return e.on === 'save' && e.able ? `saveNote:${(e.ids ?? []).join(',')}` : e.t;
    case 'note': return null;
    default: return e.t;
  }
}
function csig(c: Choice): string {
  const f = c.from;
  const only = 'only' in f && f.only ? [...f.only].sort().join(',') : '*';
  if (f.from === 'abilities') return `choice:abilities:${only}:${f.amount}:${f.max ?? ''}`;
  if (f.from === 'skills' || f.from === 'languages' || f.from === 'tools') return `choice:${f.from}${f.from === 'skills' && f.expertise ? '-expertise' : ''}:${typeof c.count === 'number' ? c.count : 'col'}:${only}`;
  return `choice:${f.from}`;
}
const sigs = (r: RuleBlock | undefined): string[] => (r ? [...r.effects.map(sig).filter((x): x is string => x !== null), ...r.choices.map(csig)] : []);

/**
 * Was der Text allein nicht hergeben kann (Verweise auf Seiten, Zauber, Optionslisten, Waffenwahl, Tabellenspalten,
 * Stufen-Pools, „andere“ Aktionsart) oder der Import bewusst nicht rät (zusätzlicher Schaden, Boni auf Zauber, Laufendes …) – zählt als „nicht erkennbar“, nicht als Fehlgriff.
 */
const NOT_FROM_TEXT = /^(?:choice:(?:pages|spells|list|weapons)|uses:(?:column|perLevel)|action:other|spell|attackStyle|extraDamage|critRange|damageFloor|spellBonus|spellCast|speedUnarmored|attunement|while|concentrationKeep|d20Reroll|offhandMod|usesRefill|spellDie|zeroHp|optionAction|damageFrom|usesToSlot|restGain:short:exhaustion)\b/;
interface Tally { srd: number; srdAll: number; mine: number; hit: number; pages: number; samePages: number; misses: string[]; extras: string[] }
const tally = (): Tally => ({ srd: 0, srdAll: 0, mine: 0, hit: 0, pages: 0, samePages: 0, misses: [], extras: [] });
function compare(t: Tally, at: string, wantAll: string[], got: string[]): void {
  const want = wantAll.filter((w) => !NOT_FROM_TEXT.test(w));
  t.pages++;
  t.srdAll += wantAll.length;
  t.srd += want.length;
  t.mine += got.length;
  const rest = [...got];
  let hit = 0;
  for (const w of want) {
    const i = rest.indexOf(w);
    if (i >= 0) {
      rest.splice(i, 1);
      hit++;
    } else t.misses.push(`${at}: ${w}`);
  }
  for (const r of rest) t.extras.push(`${at}: ${r}`);
  t.hit += hit;
  if (hit === want.length && rest.length === 0) t.samePages++;
}
/** Untergrenzen der Trefferquote (aus Text erkennbare SRD-Wirkungen); Stand 16. 12.: Merkmale 84,9 %, Spezies 100 %;
 * 22. 12.: 77 %, weil mehr Merkmale von Hand rechnen (das Lesen selbst blieb gleich). */
const THRESHOLD_FEATURES = 75;
const THRESHOLD_SPECIES = 90;
const pct = (a: number, b: number) => (b === 0 ? 100 : Math.round((a / b) * 1000) / 10);

/** Fetter Anfang „**Name:** …“ wie im deutschen SRD → Teile. */
function leadParts(body: PasteBlock[]): { intro: PasteBlock[]; parts: PastePart[] } {
  const intro: PasteBlock[] = [];
  const parts: PastePart[] = [];
  for (const b of body) {
    const first = b.type === 'p' ? b.c[0] : undefined;
    if (b.type === 'p' && first?.b && /:\s*$/.test(first.text)) parts.push(part(first.text.replace(/:\s*$/, ''), null, [{ type: 'p', c: b.c.slice(1) }], 'lead'));
    else if (parts.length) parts[parts.length - 1]!.blocks.push(b);
    else intro.push(b);
  }
  return { intro, parts };
}

describe('Gegenprobe mit den Regelbausteinen des SRD 5.2.1', () => {
  const report: string[] = [];
  const total = tally();
  const add = (t: Tally) => {
    total.srdAll += t.srdAll; total.srd += t.srd; total.mine += t.mine; total.hit += t.hit; total.pages += t.pages; total.samePages += t.samePages;
  };
  const line = (name: string, t: Tally) =>
    `${name}: ${t.pages} Seiten, deckungsgleich ${t.samePages} (${pct(t.samePages, t.pages)} %); SRD-Wirkungen ${t.srdAll}, davon aus Text erkennbar ${t.srd}, getroffen ${t.hit} (${pct(t.hit, t.srd)} %); eigene Funde ${t.mine}, davon im SRD-Baustein ${t.hit} (${pct(t.hit, t.mine)} %), zusätzlich ${t.mine - t.hit}`;

  it('Merkmale der Klassen und Unterklassen', () => {
    const t = tally();
    for (const c of srd<SrdClassJson>('classes').entries) {
      const feats = [...c.features, ...c.subclasses.flatMap((s) => s.features)];
      for (const f of feats) {
        const e = entry({ kind: 'subclass', title: c.name, lang: 'de', parts: [part(f.name, f.levels[0] ?? null, toBlocks(f.body))] });
        const inf = inferRules(e);
        const got = inf.parts[0]?.rule.rule;
        if (got) survives(got);
        compare(t, `${c.name}/${f.name}`, sigs(f.rules?.[0]?.rule), sigs(got));
        if (got?.variant === 'feature') expect(got.levels).toEqual(f.levels.length ? [f.levels[0]] : [1]);
      }
    }
    report.push(line('Merkmale (Klassen, Unterklassen)', t));
    if (DEBUG) console.info(`FEHLT\n${t.misses.join('\n')}\nZUVIEL\n${t.extras.join('\n')}`);
    add(t);
    expect(pct(t.hit, t.srd)).toBeGreaterThanOrEqual(THRESHOLD_FEATURES);
  });

  it('Spezies samt Merkmalen', () => {
    const t = tally();
    const head = tally();
    for (const s of srd<SrdSpeciesJson>('species').entries) {
      const traits = s.traits.map((tr) => part(tr.name, null, toBlocks(tr.body), 'lead'));
      const e = entry({ kind: 'species', title: s.name, lang: 'de', intro: [P(B('Kreaturtyp:'), ` ${s.creatureType}`), P(B('Größe:'), ` ${s.size}`), P(B('Bewegungsrate:'), ` ${s.speed}`)], parts: traits });
      const inf = inferRules(e);
      const srdHead = s.rules?.find((r) => r.rule.variant === 'species')?.rule;
      const mine = inf.head!.rule;
      if (srdHead?.variant === 'species' && mine.variant === 'species') {
        compare(head, `${s.name}/Kopf`, [`size:${[...srdHead.size].sort().join(',')}`, `speed:${srdHead.speed}`, `type:${srdHead.creatureType}`], [`size:${[...mine.size].sort().join(',')}`, `speed:${mine.speed}`, `type:${mine.creatureType}`]);
      }
      s.traits.forEach((tr, i) => {
        const slug = tr.name
          .replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue')
          .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
        const want = s.rules?.find((r) => r.slug === slug)?.rule;
        const got = inf.parts.find((p) => p.part === i)?.rule.rule;
        if (got) survives(got);
        compare(t, `${s.name}/${tr.name}`, sigs(want), sigs(got));
      });
    }
    report.push(line('Spezies (Kopf: Größe, Bewegung, Typ)', head));
    report.push(line('Spezies-Merkmale', t));
    if (DEBUG) console.info(`FEHLT\n${t.misses.join('\n')}\nZUVIEL\n${t.extras.join('\n')}\nKOPF\n${head.misses.join('\n')}`);
    add(t);
    expect(head.samePages).toBe(head.pages);
    expect(pct(t.hit, t.srd)).toBeGreaterThanOrEqual(THRESHOLD_SPECIES);
  });

  it('Talente', () => {
    const t = tally();
    let catSame = 0;
    let preSame = 0;
    let lvlSame = 0;
    const list = srd<SrdFeatsJson>('feats').entries;
    for (const f of list) {
      const body = toBlocks(f.body);
      const { intro, parts } = leadParts(body);
      const line0 = f.prerequisite ? `${f.categoryText} (Voraussetzung: ${f.prerequisite})` : f.categoryText;
      const e = entry({ kind: 'feat', title: f.name, lang: 'de', intro: [P(I(line0)), ...intro], parts, blocks: [P(I(line0)), ...body] });
      const inf = inferRules(e);
      const mine = inf.head!.rule;
      survives(mine);
      const want = f.rules?.[0]?.rule;
      if (want?.variant === 'feat' && mine.variant === 'feat') {
        if (want.category === mine.category) catSame++;
        if (want.prerequisite === mine.prerequisite) preSame++;
        if (want.minLevel === mine.minLevel) lvlSame++;
      }
      compare(t, f.name, sigs(want), sigs(mine));
    }
    report.push(`Talente: Kategorie ${catSame}/${list.length}, Voraussetzung ${preSame}/${list.length}, Mindeststufe ${lvlSame}/${list.length}`);
    report.push(line('Talente (Wirkungen, Wahlen)', t));
    if (DEBUG) console.info(`FEHLT\n${t.misses.join('\n')}\nZUVIEL\n${t.extras.join('\n')}`);
    add(t);
    expect(catSame).toBe(list.length);
    expect(preSame).toBe(list.length);
    expect(pct(t.hit, t.srd)).toBeGreaterThanOrEqual(90);
  });

  it('Hintergründe', () => {
    const t = tally();
    const feats = srd<SrdFeatsJson>('feats').entries;
    const pages = feats.map((f) => page(`p-${f.id}`, f.name, 'rules', { aliases: [f.nameEn] }));
    let abilSame = 0;
    let featSame = 0;
    const list = srd<SrdBgJson>('backgrounds').entries;
    for (const b of list) {
      const featName = feats.find((f) => f.id === b.feat.id)?.name ?? '';
      const e = entry({
        kind: 'background', title: b.name, lang: 'de',
        blocks: [P(B('Attributswerte:'), ` ${b.abilitiesText}`), P(B('Talent:'), ` ${featName}`), P(B('Fertigkeiten:'), ` ${b.skills}`), P(B('Werkzeug:'), ` ${b.tool}`), P(B('Ausrüstung:'), ` ${b.equipment}`)],
      });
      const inf = inferRules(e, pages);
      const mine = inf.head!.rule;
      const want = b.rules?.[0]?.rule;
      survives(mine);
      if (want?.variant === 'background' && mine.variant === 'background') {
        if (want.abilities.join() === mine.abilities.join()) abilSame++;
        if (mine.feat?.page === `p-${want.feat?.page}`) featSame++;
      }
      compare(t, b.name, sigs(want), sigs(mine));
    }
    report.push(`Hintergründe: Attribute ${abilSame}/${list.length}, Talent als Seite ${featSame}/${list.length}`);
    report.push(line('Hintergründe (Wirkungen, Wahlen)', t));
    if (DEBUG) console.info(`FEHLT\n${t.misses.join('\n')}\nZUVIEL\n${t.extras.join('\n')}`);
    add(t);
    expect(abilSame).toBe(list.length);
    expect(featSame).toBe(list.length);
    expect(t.hit).toBe(t.srd);
  });

  it('Bericht', () => {
    report.push(line('Gesamt', total));
    // Sichtbar im Testlauf (npx vitest run src/domain/pasteRules.test.ts): Trefferquote gegen die SRD-Bausteine.
    console.info(`Einfüge-Import – Gegenprobe SRD 5.2.1\n${report.join('\n')}`);
    expect(total.pages).toBeGreaterThan(290);
  });
});

// Ungenutzt, aber für Typprüfung der Hilfen nötig.
void ((): DocNode | null => null);

describe('RK-Bonus nur zeitweise', () => {
  it('Reaktion „+2 bonus to AC against that attack“ wird kein fester RK-Bonus; dauerhafter bleibt', () => {
    const e = entry({
      kind: 'subclass',
      title: 'Circle of the Reed',
      parts: [
        part('Reed Guard', 3, [P('When a creature you can see hits you with an attack, you can take a Reaction to gain a +2 bonus to AC against that attack.')]),
        part('Bark Skin', 6, [P('While you are wearing armor, you gain a +1 bonus to AC.')]),
      ],
    });
    const inf = inferRules(e);
    const effectsOf = (name: string) => inf.parts.find((p) => e.parts[p.part]?.name === name)?.rule.rule.effects ?? [];
    expect(effectsOf('Reed Guard').some((x) => x.t === 'acBonus')).toBe(false);
    expect(effectsOf('Bark Skin')).toContainEqual(expect.objectContaining({ t: 'acBonus', amount: 1 }));
  });
});

describe('Schulen wie im deutschen SRD', () => {
  it('englische Namen und deutsche Wortstämme werden übersetzt, Unbekanntes bleibt', () => {
    expect(['Abjuration', 'evocation', 'Hervorrufungs', 'Nekromantie', 'Illusion', 'Chronomancy'].map(schoolName)).toEqual([
      'Bannmagie', 'Hervorrufungsmagie', 'Hervorrufungsmagie', 'Nekromantie', 'Illusionsmagie', 'Chronomancy',
    ]);
  });
});

describe('Art-Zeile eines Gegenstands auf Deutsch', () => {
  it('Art, Seltenheit und Einstimmung wie im deutschen SRD', () => {
    expect(itemLineDe({ category: 'Wondrous Item', rarity: 'Uncommon', attunement: 'Requires Attunement' })).toEqual({ category: 'Wundersamer Gegenstand', rarity: 'Ungewöhnlich', attunement: 'Ja' });
    expect(itemLineDe({ category: 'Armor (Plate)', rarity: 'very rare or legendary', attunement: 'Nein' })).toEqual({ category: 'Rüstung (Ritterrüstung)', rarity: 'Sehr selten oder legendär', attunement: 'Nein' });
    expect(itemLineDe({ category: 'Wundersamer Gegenstand', rarity: 'ungewöhnlich', attunement: 'erfordert Einstimmung' })).toEqual({ category: 'Wundersamer Gegenstand', rarity: 'Ungewöhnlich', attunement: 'Ja' });
  });
});

describe('Zeitaufwand auf Deutsch', () => {
  it('nur einfache Angaben werden übersetzt', () => {
    expect(['Action', 'Bonus Action', 'Reaction', '1 minute', '10 minutes', '1 hour', 'Reaction, which you take when hit', 'Aktion'].map(castingTimeDe)).toEqual([
      'Aktion', 'Bonusaktion', 'Reaktion', '1 Minute', '10 Minuten', '1 Stunde', 'Reaction, which you take when hit', 'Aktion',
    ]);
  });
});

describe('Funde der Prüfung', () => {
  it('Dunkelsicht, sonst größere Reichweite: beide Teile', () => {
    const en = inferRules(entry({ kind: 'species', title: 'Dusk Kin', lang: 'en', intro: [P(B('Size:'), ' Small'), P(B('Speed:'), ' 30 feet')], parts: [part('Night Gaze', null, [P('You have Darkvision with a range of 60 feet. If you already have Darkvision, its range increases by 60 feet.')], 'lead')] }));
    const de = inferRules(entry({ kind: 'species', title: 'Dämmervolk', lang: 'de', intro: [P(B('Größe:'), ' Klein'), P(B('Bewegungsrate:'), ' 9 Meter')], parts: [part('Nachtblick', null, [P('Du verfügst über Dunkelsicht mit einer Reichweite von 18 Metern. Hast du bereits Dunkelsicht, erhöht sich ihre Reichweite um 18 Meter.')], 'lead')] }));
    for (const inf of [en, de]) expect(effectsOf(inf, 0)).toEqual([{ t: 'sense', sense: 'darkvision', meters: 18 }, { t: 'senseAdd', sense: 'darkvision', meters: 18 }]);
  });

  it('„einem“ ist keine Länge („eine“ + „m“): Dunkelsicht mit einem Radius von 18 Metern', () => {
    const inf = inferRules(entry({
      kind: 'species', title: 'Nebelkind', lang: 'de',
      intro: [P(B('Größe:'), ' Klein'), P(B('Bewegungsrate:'), ' 9 Meter')],
      parts: [
        part('Dunkelsicht', null, [P('Du verfügst über Dunkelsicht mit einem Radius von 18 Metern.')], 'lead'),
        part('Schwingen', null, [P('Du hast eine Flugbewegungsrate von einem Wert von neun Metern.')], 'lead'),
      ],
    }));
    expect(effectsOf(inf, 0)).toEqual([{ t: 'sense', sense: 'darkvision', meters: 18 }]);
    expect(effectsOf(inf, 1)).toEqual([{ t: 'speed', mode: 'fly', meters: 9, op: 'set' }]);
  });

  it('Tabelle mit Kopf „Cost | Seed“ über Würfelzeilen: kein erfundener Preis, Tabelle bleibt im Text', () => {
    const inf = inferRules(entry({
      kind: 'item', title: 'Pouch of Ember Seeds',
      blocks: [P(I('Wondrous Item, Uncommon')), P('Roll on the table.'), T(undefined, ['Cost', 'Seed'], [['1', 'Ember'], ['2', 'Ash']])],
    }));
    expect(inf.values.some((v) => v.key === 'price')).toBe(false);
    expect(inf.consumed).toEqual([0]);
  });

  it('Klassentabelle mit unbekannter Zeile: Werte übernommen, Tabelle bleibt; „Rüstungsausbildung“ erkannt', () => {
    const inf = inferRules(entry({
      kind: 'class', title: 'Nebelwächter', lang: 'de',
      intro: [T('Grundmerkmale des Nebelwächters', null, [
        ['Primärattribut', 'Weisheit'], ['Trefferpunktwürfel', 'W8 pro Nebelwächterstufe'], ['Rettungswurfübungen', 'Weisheit und Charisma'],
        ['Rüstungsausbildung', 'Leichte Rüstung und Schilde'], ['Besonderheit', 'Spürt Nebel'],
      ])],
    }));
    expect(inf.values.map((v) => v.key)).toEqual(expect.arrayContaining(['primary-ability', 'hit-die', 'saves', 'armor-training']));
    expect(inf.consumed).toEqual([]);
  });

  it('Grad-Zeile mit mehr Text im selben Absatz: Werte ja, aber der Absatz bleibt im Text', () => {
    const inf = inferRules(entry({
      kind: 'spell', title: 'Thistle Spark',
      blocks: [P(I('Evocation Cantrip (Druid)'), ' ', B('Casting Time:'), ' Action'), P('A burr of sparks.')],
    }));
    expect(inf.values.find((v) => v.key === 'spell-level')?.value).toBe(0);
    expect(inf.spell?.consumed).toEqual([]);
    expect(spellLevelLine('Evocation Cantrip (Druid)')?.whole).toBe(true);
    expect(spellLevelLine('Level 2 Divination (Bard) (Ritual).')?.whole).toBe(true);
    expect(spellLevelLine('Evocation Cantrip (Druid) Casting Time: Action')?.whole).toBe(false);
  });

  it('Talent: „not more than once per turn“ macht es nicht wiederholbar; der echte Satz schon (mit Zitat)', () => {
    const guard = inferRules(entry({
      kind: 'feat', title: 'Ember Guard',
      intro: [P(I('General Feat'))],
      parts: [part('Ember Ward', null, [P('When a creature hits you, you can deal 1d6 Fire damage to it, but not more than once per turn.')], 'lead')],
    }));
    expect(guard.head?.rule.variant === 'feat' && guard.head.rule.repeatable).toBe(false);
    expect(guard.values.some((v) => v.key === 'repeatable')).toBe(false);
    const again = inferRules(entry({
      kind: 'feat', title: 'Ember Study',
      intro: [P(I('General Feat')), P('You study the coals. You can take this feat more than once.')],
    }));
    expect(again.values.find((v) => v.key === 'repeatable')).toEqual({ key: 'repeatable', value: 'Ja', sure: 'sure', quote: 'You can take this feat more than once.' });
  });
});

describe('Heilwirkung aus dem Text (erfundene Sätze)', () => {
  const feat = (title: string, lang: 'en' | 'de', ...ps: string[]) => inferRules(entry({ kind: 'subclass', title: 'Hainwächter', lang, parts: [part(title, 3, ps.map((x) => P(x)))] }));
  const actionOf = (inf: ReturnType<typeof inferRules>) => effectsOf(inf, 0).find((e) => e.t === 'action');
  const usesOf = (inf: ReturnType<typeof inferRules>) => effectsOf(inf, 0).find((e) => e.t === 'uses');

  it('englisch, würfeln: 1d8 plus Klassenstufe als Bonusaktion, zweimal je Langer Rast', () => {
    const inf = feat('Mossy Breath', 'en', 'As a Bonus Action, you can regain Hit Points equal to 1d8 plus your Warden level.', 'You can use this feature twice, and you regain all expended uses when you finish a Long Rest.');
    expect(actionOf(inf)).toEqual({ t: 'action', activation: 'bonus', uses: 'u0', heal: { mode: 'roll', dice: '1W8', bonus: { classLevel: true } } });
    expect(usesOf(inf)).toMatchObject({ count: 2, rest: 'long' });
    for (const p of inf.parts) survives(p.rule.rule);
  });

  it('deutsch, würfeln: 2W6 plus Weisheitsmodifikator', () => {
    const inf = feat('Moosatem', 'de', 'Als Bonusaktion kannst du Trefferpunkte in Höhe von 2W6 plus deinem Weisheitsmodifikator zurückerhalten.', 'Du kannst dieses Merkmal einmal anwenden und erhältst es nach einer langen Rast zurück.');
    expect(actionOf(inf)).toMatchObject({ activation: 'bonus', heal: { mode: 'roll', dice: '2W6', bonus: { ability: 'wis' } } });
  });

  it('englisch, TP-Vorrat: dreimal Klassenstufe, Verängstigt entfernen für 4', () => {
    const inf = feat(
      'Sap of Mending',
      'en',
      'You have a pool of sap that replenishes when you finish a Long Rest. With that pool, you can restore a total number of Hit Points equal to three times your Warden level.',
      'As a Bonus Action, you can touch a creature and draw sap from the pool to restore Hit Points.',
      'Alternatively, expend 4 Hit Points from the pool to end the Frightened condition on that creature.',
    );
    expect(usesOf(inf)).toMatchObject({ count: { perLevel: 3 }, rest: 'long' });
    expect(actionOf(inf)).toEqual({ t: 'action', activation: 'bonus', uses: 'u0', heal: { mode: 'points', cure: { conditions: ['frightened'], cost: 4 } } });
  });

  it('deutsch, TP-Vorrat: das Dreifache deiner Hüterstufe, Zustand Vergiftet für 4', () => {
    const inf = feat(
      'Harz der Heilung',
      'de',
      'Du hast einen Vorrat an Harz, der nach einer langen Rast aufgefüllt wird. Mit diesem Vorrat kannst du das Dreifache deiner Hüterstufe an Trefferpunkten wiederherstellen.',
      'Als Bonusaktion kannst du eine Kreatur berühren und Harz aus dem Vorrat ziehen.',
      'Du kannst auch 4 Trefferpunkte aus dem Vorrat verbrauchen, um den Zustand Vergiftet von der Kreatur zu entfernen.',
    );
    expect(usesOf(inf)).toMatchObject({ count: { perLevel: 3 }, rest: 'long' });
    expect(actionOf(inf)).toMatchObject({ activation: 'bonus', heal: { mode: 'points', cure: { conditions: ['poisoned'], cost: 4 } } });
  });

  it('englisch, Würfel-Vorrat: d8s, 2 plus Klassenstufe, je Einsatz Weisheitsmod., alle Würfel nach Langer Rast', () => {
    const inf = feat(
      'Grove Glow',
      'en',
      'You keep a pool of d8s for this mending. The number of dice in your pool equals 2 plus your Ranger level.',
      'As a Bonus Action, you can spend dice from the pool to mend a nearby creature. You can spend dice at once up to a number equal to your Wisdom modifier. The creature regains Hit Points equal to the total rolled. The grove regains all expended dice after you finish a Long Rest.',
    );
    expect(usesOf(inf)).toMatchObject({ count: { perLevel: 1, plus: 2 }, rest: 'long' });
    expect(actionOf(inf)).toEqual({ t: 'action', activation: 'bonus', uses: 'u0', heal: { mode: 'dice', sides: 8, perUse: { ability: 'wis' } } });
    for (const p of inf.parts) survives(p.rule.rule);
  });

  it('deutsch, Würfel-Vorrat: Vorrat aus W6, 1 plus Hüterstufe', () => {
    const inf = feat(
      'Hainlicht',
      'de',
      'Du hast einen Vorrat aus W6. Die Anzahl der Würfel im Vorrat entspricht 1 plus deiner Hüterstufe.',
      'Als Bonusaktion kannst du Würfel aus dem Vorrat ausgeben. Die Anzahl der Würfel, die du auf einmal ausgeben kannst, entspricht deinem Charismamodifikator. Nach einer langen Rast erhältst du alle verbrauchten Würfel zurück.',
    );
    expect(usesOf(inf)).toMatchObject({ count: { perLevel: 1, plus: 1 }, rest: 'long' });
    expect(actionOf(inf)).toMatchObject({ heal: { mode: 'dice', sides: 6, perUse: { ability: 'cha' } } });
  });

  it('Vorrat ohne Größe: Hinweis statt stiller Aktion', () => {
    const inf = feat('Bark Reserve', 'en', 'You have a pool of bark to fuel this ability.', 'As a Bonus Action, you can expend bark from the pool to harden your skin. The pool regains all expended bark when you finish a Long Rest.');
    expect(usesOf(inf)).toBeUndefined();
    expect(inf.hints.some((h) => h.code === 'uses-unsure' && h.text.includes('Vorrat erkannt'))).toBe(true);
  });
});

describe('cantripsFromText (Drittel-Zauberer ohne Spalte)', () => {
  it('englisch: Anzahl und weitere Stufen, „replace … another cantrip“ zählt nicht', () => {
    expect(cantripsFromText('You know two cantrips, picked from the Wizard spell list. On each new level you may replace one of them with another cantrip. At Fighter level 10, you learn another Wizard cantrip of your choice.'))
      .toEqual({ count: 2, more: [{ level: 10, count: 1 }] });
    expect(cantripsFromText('You know three cantrips. You learn one more cantrip of your choice at Rogue levels 7 and 13.')).toEqual({ count: 3, more: [{ level: 7, count: 1 }, { level: 13, count: 1 }] });
  });
  it('deutsch', () => {
    expect(cantripsFromText('Du kennst zwei Zaubertricks deiner Wahl aus der Zauberliste des Magiers. Wenn du Kämpferstufe 10 erreichst, lernst du einen weiteren Zaubertrick deiner Wahl.'))
      .toEqual({ count: 2, more: [{ level: 10, count: 1 }] });
  });
  it('nichts erkannt', () => {
    expect(cantripsFromText('You can cast spells.')).toBeNull();
  });
});

describe('parseHeal: temporäre Trefferpunkte sind keine Heilung', () => {
  it('englisch und deutsch', () => {
    expect(parseHeal('You gain Temporary Hit Points equal to 1d10 plus your Runecaller level.', 'en')).toBeNull();
    expect(parseHeal('Du erhältst temporäre Trefferpunkte in Höhe von 1W10 plus deine Runenruferstufe.', 'de')).toBeNull();
    expect(parseHeal('You regain Hit Points equal to 1d10 plus your Runecaller level.', 'en')?.heal).toEqual({ mode: 'roll', dice: '1W10', bonus: { classLevel: true } });
  });
});

describe('Würfe aus dem Text (erfundene Sätze, P6)', () => {
  const feature = (title: string, lang: 'en' | 'de', ...ps: string[]) => inferRules(entry({ kind: 'subclass', title: 'Hainwächter', lang, parts: [part(title, 3, ps.map((x) => P(x)))] }));

  it('Vorteil auf Initiative und Fertigkeit wird Wirkung, mit Bedingung als Hinweis', () => {
    const inf = feature('Quick Roots', 'en', 'You have Advantage on Initiative rolls.', 'You also have Advantage on Wisdom (Survival) checks made to follow tracks.');
    const es = effectsOf(inf, 0);
    expect(es).toContainEqual({ t: 'advantage', on: 'initiative' });
    expect(es.find((e) => e.t === 'advantage' && e.on === 'skill')).toMatchObject({ ids: ['survival'] });
    expect((es.find((e) => e.t === 'advantage' && e.on === 'skill') as { note?: string }).note).toContain('tracks');
    survives(inf.parts[0]!.rule.rule);
  });

  it('Zeitweiser Vorteil („for 1 hour“) bleibt mit Bedingung, statt zu verschwinden', () => {
    const inf = feature('Bark Hide', 'en', 'As a Bonus Action, you can harden your skin. For 1 minute, you have Advantage on Strength checks.');
    const adv = effectsOf(inf, 0).find((e) => e.t === 'advantage');
    expect(adv).toMatchObject({ t: 'advantage', on: 'ability', ids: ['str'] });
    expect((adv as { note?: string }).note).toBeTruthy();
  });

  it('Todesrettungswürfe: Vorteil-Zeichen statt Hinweis für alle Rettungswürfe', () => {
    const es = effectsOf(feature('Stubborn Sap', 'en', 'You have Advantage on Death Saving Throws.'), 0);
    expect(es).toContainEqual({ t: 'advantage', on: 'deathSave' });
    expect(es.some((e) => e.t === 'saveNote')).toBe(false);
  });

  it('Deutsch: Mindestwurf auf geübte Fertigkeiten, Rettungswürfe + Charisma', () => {
    const a = effectsOf(feature('Feste Wurzel', 'de', 'Wenn du einen Attributswurf mit einer Fertigkeit machst, in der du geübt bist, kannst du einen W20-Wurf von 9 oder weniger als 10 behandeln.'), 0);
    expect(a).toContainEqual({ t: 'rollFloor', on: 'proficientSkills', min: 10 });
    const b = effectsOf(feature('Schutzhain', 'de', 'Du und Verbündete in 3 Metern erhalten einen Bonus in Höhe deines Charismamodifikators (mindestens +1) auf Rettungswürfe.'), 0);
    expect(b).toContainEqual({ t: 'saveBonusAbility', ability: 'cha', saves: 'all', min: 1 });
  });

  it('Talent „Übung, schon geübt: Expertise“: Wahl mit der alten Kennung expertise', () => {
    const inf = inferRules(entry({
      kind: 'feat', title: 'Wacher Blick', intro: [P(I('General Feat'))],
      parts: [part('Sharp Eye', null, [P(' Choose one of the following skills: Insight, Investigation, or Perception. You gain proficiency in that skill, and if you already have proficiency in it, you gain Expertise in it instead.')], 'lead')],
    }));
    const r = inf.head!.rule;
    const c = r.choices.find((x) => x.id === 'expertise');
    expect(c?.from).toEqual({ from: 'skills', profOrExpertise: true, only: ['insight', 'investigation', 'perception'] });
    expect(r.choices.filter((x) => x.from.from === 'skills')).toHaveLength(1);
    survives(r);
  });

  it('„one of these skills of your choice: A or B … already proficient … Expertise instead“: Übung oder Expertise', () => {
    const en = inferRules(entry({
      kind: 'feat', title: 'Mooswächter', intro: [P(I('General Feat'))],
      parts: [part('Keen Moss', null, [P(' You gain proficiency in one of these skills of your choice: Nature or Survival. If you are already proficient in it, you gain Expertise instead.')], 'lead')],
    })).head!.rule;
    expect(en.choices.filter((x) => x.from.from === 'skills')).toEqual([expect.objectContaining({ count: 1, from: { from: 'skills', profOrExpertise: true, only: ['nature', 'survival'] } })]);
    const de = inferRules(entry({
      kind: 'feat', title: 'Mooswächter', lang: 'de', intro: [P(I('Allgemeines Talent'))],
      parts: [part('Wacher Moosblick', null, [P(' Du wirst in einer dieser Fertigkeiten deiner Wahl geübt: Naturkunde oder Überlebenskunst. Bist du bereits geübt, erhältst du stattdessen Expertise.')], 'lead')],
    })).head!.rule;
    expect(de.choices.filter((x) => x.from.from === 'skills')).toEqual([expect.objectContaining({ count: 1, from: { from: 'skills', profOrExpertise: true, only: ['nature', 'survival'] } })]);
  });
});
