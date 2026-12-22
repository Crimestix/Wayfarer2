/**
 * Einfügen und Nachbessern: Kosten aus Vorräten, eigene Vorräte einer Unterklasse, Stufen, Zauberwahlen – und das
 * Zurücknehmen dessen, was frühere Fassungen falsch lasen (nur unverändert). Erfundene Beispiele.
 */
import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { pasteBlocksToDoc } from './pastePages';
import { planRulesRepair } from './pasteRepair';
import { retractOutdated } from './pasteRetract';
import { foreignCostOf } from './pasteResources';
import { inferRules, parseUses, spellPageOf, toolFamilyOf } from './pasteRules';
import type { PasteBlock, PasteEntry, PasteInline, PastePart } from './pasteTypes';
import { emptyRule, type Effect, type FeatureRule, type RuleBlock } from './ruleBlocks';
import type { Levels } from './levels';
import type { DocNode, Page, ShelfArea } from './types';

const t = (text: string): PasteInline => ({ text });
const P = (...c: (string | PasteInline)[]): PasteBlock => ({ type: 'p', c: c.map((x) => (typeof x === 'string' ? t(x) : x)) });
const B = (text: string): PasteInline => ({ text, b: true });
const table = (head: string[], rows: string[][]): PasteBlock => ({ type: 'table', head: head.map((h) => [t(h)]), rows: rows.map((r) => r.map((c) => [t(c)])) });
const part = (name: string, level: number, ...blocks: PasteBlock[]): PastePart => ({ name, level, style: 'heading', blocks });
const feature = (effects: Effect[], level = 3): FeatureRule => ({ variant: 'feature', choices: [], effects, levels: [level] });

const ruleNode = (id: string, rule: RuleBlock): DocNode => ({ type: 'wwBlock', attrs: { data: { kind: 'rule', id, rule } } });
const pg = (id: string, title: string, parentId: string | null, area: ShelfArea, content: DocNode[] = [], over: Partial<Page> = {}): Page =>
  ({ ...newPage({ id, parentId, order: 0, now: 1, title, area }), content: { type: 'doc', content }, ...over });

const SPELLS = [
  pg('sp-veil', 'Mistveil', null, 'spells', [], { aliases: ["Keeper's Mistveil"] }),
  pg('sp-hand', 'Schleierhand', null, 'spells', [], { aliases: ['Arcane Grip'] }),
  pg('sp-spark', 'Spark', null, 'spells'),
  pg('sp-glow', 'Glow', null, 'spells'),
];
const MAGE = pg('mage', 'Mage', null, 'rules', [
  ruleNode('mage-r', { ...emptyRule('class'), spellcasting: 'int', choices: [{ id: 'skills', label: '', count: 2, from: { from: 'skills', only: ['history', 'religion'] } }] } as RuleBlock),
]);

const read = (parts: PastePart[], pages: Page[] = [], parentName: string | null = null) => {
  const entry: PasteEntry = { key: 'e0', kind: 'subclass', kindSure: 'sure', title: 'Way of Tides', lang: 'en', blocks: [], intro: [], parts, parentName, hints: [] };
  const inf = inferRules(entry, pages);
  return parts.map((_p, i) => inf.parts.find((x) => x.part === i)?.rule.rule ?? feature([]));
};

/** Welt mit einer eingefügten Unterklasse, deren Merkmale so dastehen, wie eine frühere Fassung sie schrieb. */
function world(feats: { id: string; title: string; level?: number; effects: Effect[]; body: PasteBlock[] }[], extra: Page[] = []): Page[] {
  const levels: Levels = { title: 'Way of Tides', first: 3, last: 20, columns: [{ id: 'paste-c-merkmale', name: 'Merkmale', type: 'refs' }], rows: [] };
  return [
    pg('cls', 'Seer', null, 'rules', [ruleNode('cls-r', { ...emptyRule('class'), spellcasting: 'wis' } as RuleBlock)]),
    pg('dir', 'Seer-Unterklassen', 'cls', 'rules'),
    pg('sub', 'Way of Tides', 'dir', 'rules', [ruleNode('sub-rule', emptyRule('subclass')), { type: 'wwBlock', attrs: { data: { kind: 'levels', id: 'sub-levels', levels } } }]),
    ...feats.map((f) => pg(f.id, f.title, 'sub', 'rules', [ruleNode(`${f.id}-rule`, feature(f.effects, f.level)), ...pasteBlocksToDoc(f.body)])),
    ...extra,
  ];
}
const effectsOf = (p: Page): Effect[] => (p.content.content![0]!.attrs!['data'] as { rule: RuleBlock }).rule.effects;
/** Nachbessern; prüft: Text unverändert, ein zweiter Lauf findet nichts. */
function repaired(pages: Page[]): (id: string) => Effect[] {
  const plan = planRulesRepair(pages, 9);
  const after = pages.map((p) => plan.find((i) => i.pageId === p.id)?.page ?? p);
  expect(planRulesRepair(after, 10)).toEqual([]);
  const text = (p: Page) => JSON.stringify(p.content.content!.filter((n) => n.type !== 'wwBlock'));
  after.forEach((p, i) => expect(text(p)).toBe(text(pages[i]!)));
  return (id) => effectsOf(after.find((p) => p.id === id)!);
}

describe('Preis aus einem Vorrat', () => {
  it('erkennt Vorrat und Betrag', () => {
    expect(foreignCostOf('As a Bonus Action, you can expend one use of your Channel Divinity to glow.')).toEqual({ uses: 'channel-divinity', n: 1 });
    expect(foreignCostOf('As a Magic action, you can spend 3 Focus Points to vanish.')).toEqual({ uses: 'focus', n: 3 });
    expect(foreignCostOf('You can expend 1 to 5 Sorcery Points to raise a wall.')).toEqual({ uses: 'sorcery-points', n: 1 });
    expect(foreignCostOf('You can expend a Bardic Inspiration die and hum.')).toEqual({ uses: 'bardic-inspiration', n: 1 });
    expect(foreignCostOf('You can expend one Tide Die.', [{ id: 'tide-dice', name: 'Tide Dice' }])).toEqual({ uses: 'tide-dice', n: 1 });
  });
  it('Bedingung, Ausnahme, Zurückholen und allgemeine Sätze sind kein Preis', () => {
    for (const s of [
      'When you expend a use of your Bardic Inspiration, you can jump.',
      'You can do so without expending a Focus Point.',
      'You can roll 1d6 instead of expending a Bardic Inspiration die.',
      'You can restore your use of it by expending one use of your Wild Shape.',
      'Some of your powers expend a Tide Die, as each power says.',
    ]) expect(foreignCostOf(s, [{ id: 'tide-dice', name: 'Tide Dice' }])).toBeNull();
  });
  it('Merkmal wird eine Aktion mit Preis; eigene Nutzungen gehen vor', () => {
    const [glow, own] = read([
      part('Glowing Tide', 3, P('As a Bonus Action, you can expend one use of your Channel Divinity to glow.')),
      part('Deep Call', 6, P('As a Magic action, you call the deep. Once you use this feature, you can’t use it again until you finish a Long Rest.')),
    ]);
    expect(glow!.effects).toEqual([{ t: 'optionAction', name: 'Glowing Tide', activation: 'bonus', cost: { uses: 'channel-divinity', n: 1 } }]);
    expect(own!.effects.map((e) => e.t)).toEqual(['uses', 'action']);
  });
  it('Nachbessern ersetzt nur die unveränderte Aktion', () => {
    const body = [P('As a Bonus Action, you can expend one use of your Channel Divinity to glow.')];
    const get = repaired(world([
      { id: 'a', title: 'Glowing Tide', effects: [{ t: 'action', activation: 'bonus' }], body },
      { id: 'b', title: 'Own Tide', effects: [{ t: 'action', activation: 'bonus', uses: 'channel-divinity' }], body },
    ]));
    expect(get('a')).toEqual([{ t: 'optionAction', name: 'Glowing Tide', activation: 'bonus', cost: { uses: 'channel-divinity', n: 1 } }]);
    expect(get('b')).toEqual([{ t: 'action', activation: 'bonus', uses: 'channel-divinity' }]);
  });
});

describe('Dauer, Resistenz, Rüstung', () => {
  it('eine Wirkungsdauer ist keine Nutzung; die alte Lesung fällt samt Verweis weg', () => {
    expect(parseUses('The ward lasts until you finish a Long Rest.', 'en')).toMatchObject({ duration: true });
    const get = repaired(world([{
      id: 'a', title: 'Tide Ward', effects: [{ t: 'uses', id: 'u0', label: 'Tide Ward', count: 1, rest: 'long' }, { t: 'action', activation: 'action', uses: 'u0' }],
      body: [P('As a Magic action, you raise a ward. The ward lasts until you finish a Long Rest.')],
    }]));
    expect(get('a')).toEqual([{ t: 'action', activation: 'action' }]);
  });
  it('steht die echte Anzahl später im Text, wird sie an derselben Kennung berichtigt', () => {
    const body = [P('Until you finish your next Long Rest, you can take a Reaction to nudge a roll.'), P('You can use this Reaction a number of times equal to your Wisdom modifier (minimum of once), and you regain all expended uses when you finish a Long Rest.')];
    const wrong: Effect[] = [{ t: 'uses', id: 'u4', label: 'Omen', count: 1, rest: 'long' }, { t: 'action', activation: 'reaction', uses: 'u4' }];
    const get = repaired(world([
      { id: 'a', title: 'Omen', effects: wrong, body },
      { id: 'b', title: 'Omen', effects: [{ ...wrong[0]!, count: 2 } as Effect, wrong[1]!], body },
    ]));
    expect(get('a')).toEqual([{ t: 'uses', id: 'u4', label: 'Omen', count: { ability: 'wis' }, rest: 'long' }, wrong[1]]);
    expect(get('b')[0]).toMatchObject({ count: 2 });
  });
  it('übergangene Resistenz eines Ziels gehört nicht der Figur', () => {
    const body = [P('Damage from your weapons ignores Resistance to Poison damage.')];
    expect(read([part('Venom', 3, ...body)])[0]!.effects).toEqual([]);
    expect(read([part('Shell', 3, P('Your spells ignore Resistance to Fire damage, and you have Resistance to Cold damage.'))])[0]!.effects).toEqual([{ t: 'resist', damage: ['cold'] }]);
    expect(repaired(world([{ id: 'a', title: 'Venom', effects: [{ t: 'resist', damage: ['poison'] }], body }]))('a')).toEqual([]);
  });
  it('doppelt gelesene Resistenz: eine bleibt, wenn der Text sie auch dauerhaft gibt', () => {
    const cold: Effect = { t: 'resist', damage: ['cold'] };
    const body = [P('You have Resistance to Cold damage.'), P('Your weapons ignore Resistance to Cold damage.')];
    expect(repaired(world([{ id: 'a', title: 'Rime', effects: [cold, cold], body }]))('a')).toEqual([cold]);
  });
  it('RK ohne Rüstung und ohne Schild', () => {
    const [plate, dance] = read([
      part('Salt Skin', 3, P('While you aren’t wearing any armor, you gain a +1 bonus to AC.')),
      part('Tide Dance', 3, P('While you aren’t wearing armor or wielding a Shield, you gain the following benefits.'), P(B('Grace.'), ' Your base Armor Class equals 10 plus your Dexterity and Charisma modifiers.')),
    ]);
    expect(plate!.effects).toEqual([{ t: 'acBonusUnarmored', amount: 1, shieldOk: true }]);
    expect(dance!.effects).toContainEqual({ t: 'acBase', base: 10, abilities: ['dex', 'cha'], shield: false });
    const get = repaired(world([{ id: 'a', title: 'Salt Skin', effects: [{ t: 'acBonus', amount: 1 }], body: [P('While you aren’t wearing any armor, you gain a +1 bonus to AC.')] }]));
    expect(get('a')).toEqual([{ t: 'acBonusUnarmored', amount: 1, shieldOk: true }]);
  });
  it('dauerhafter Satzteil vor „and whenever“ und die eigene Aura', () => {
    const [shell, aura, attack] = read([
      part('Shell', 3, P('You have Resistance to Psychic damage, and whenever a creature deals Psychic damage to you, it takes the same amount.')),
      part('Aura', 7, P('You and your allies have Resistance to Cold and Fire damage while in your Aura of Tides.')),
      part('Rush', 7, P('While you are raging, you have Resistance to Cold damage.')),
    ]);
    expect(shell!.effects).toEqual([{ t: 'resist', damage: ['psychic'] }]);
    expect(aura!.effects).toEqual([{ t: 'resist', damage: ['cold', 'fire'] }]);
    expect(attack!.effects).toEqual([]);
  });
  it('Bonus auf Rettungswürfe eines Attributs', () => {
    expect(read([part('Hunger', 7, P('You gain a bonus to Constitution saving throws equal to your Wisdom modifier (minimum of +1).'))])[0]!.effects)
      .toEqual([{ t: 'saveBonusAbility', ability: 'wis', saves: ['con'], min: 1 }]);
  });
});

describe('Vorräte und Stufen einer Unterklasse', () => {
  const POOL = part('Tide Power', 3,
    P('Your Tide Dice fuel your powers. You regain one of your expended Tide Dice when you finish a Short Rest, and you regain all of them when you finish a Long Rest.'),
    table(['Seer Level', 'Die Size', 'Number'], [['3', 'D6', '4'], ['5', 'D8', '6']]),
    P(B('Tide Shield.'), ' When you take damage, you can take a Reaction to expend one Tide Die and reduce it.'),
    P(B('Tide Push.'), ' As a Magic action, you push a stone.'),
    P('After you take this action, you can’t do so again until you finish a Short or Long Rest, unless you expend a Tide Die to wake the stone early.'));
  it('Tabelle: Größe und Anzahl je Stufe, Kosten auch in späteren Merkmalen', () => {
    const [power, later] = read([POOL, part('Tide Mind', 10, P('You can expend a Tide Die to calm yourself.'))]);
    const id = 'seer-tide-dice';
    expect(power!.effects.filter((e) => e.t === 'uses' && e.id === id)).toEqual([
      { t: 'uses', id, label: 'Tide Dice (d6)', count: 4, rest: 'long', shortRegain: 1 },
      { t: 'uses', id, label: 'Tide Dice (d8)', count: 6, rest: 'long', shortRegain: 1, level: 5 },
    ]);
    expect(power!.effects).toContainEqual({ t: 'uses', id: 'u0', label: 'Tide Push', count: 1, rest: 'short' });
    expect(power!.effects).toContainEqual({ t: 'optionAction', name: 'Tide Push', activation: 'action', cost: { uses: 'u0', n: 1 } });
    expect(power!.effects).toContainEqual({ t: 'optionAction', name: 'Tide Shield', activation: 'reaction', cost: { uses: id, n: 1 } });
    expect(power!.effects.some((e) => e.t === 'action')).toBe(false);
    expect(later!.effects).toEqual([{ t: 'optionAction', name: 'Tide Mind', activation: 'other', cost: { uses: id, n: 1 } }]);
  });
  it('Nachbessern: falsche Nutzung wird berichtigt, der Vorrat kommt daneben dazu', () => {
    const get = repaired(world([{ id: 'a', title: 'Tide Power', effects: [{ t: 'uses', id: 'u0', label: 'Tide Power', count: 1, rest: 'short' }, { t: 'action', activation: 'reaction', uses: 'u0' }], body: POOL.blocks }]));
    expect(get('a')).toContainEqual({ t: 'uses', id: 'u0', label: 'Tide Push', count: 1, rest: 'short' });
    expect(get('a').filter((e) => e.t === 'uses')).toHaveLength(3);
    expect(get('a').some((e) => e.t === 'action')).toBe(false);
  });
  it('Punkte und Vorhersage-Würfe; ein späteres Merkmal erhöht dieselbe Kennung', () => {
    const [ink, omen, more] = read([
      part('Ink', 3, P('You have 4 Ink Points, which fuel your art. You regain all spent Ink Points when you finish a Short or Long Rest.')),
      part('Sea Omen', 3, P('Whenever you finish a Long Rest, roll two d20s and record the numbers rolled.')),
      part('Great Omen', 14, P('Roll three d20s for your Sea Omen feature rather than two.')),
    ]);
    expect(ink!.effects).toEqual([{ t: 'uses', id: 'ink-points', label: 'Ink Points', count: 4, rest: 'short' }]);
    expect(omen!.effects).toEqual([{ t: 'uses', id: 'sea-omen', label: 'Sea Omen', count: 2, rest: 'long' }]);
    expect(more!.effects).toEqual([{ t: 'uses', id: 'sea-omen', label: 'Sea Omen', count: 3, rest: 'long' }]);
  });
  it('Rast ändert sich mit einem späteren Merkmal – auch an der gespeicherten Kennung', () => {
    const flare = 'You can use this feature a number of times equal to your Wisdom modifier (minimum of once). You regain all expended uses when you finish a Long Rest.';
    const base: Effect = { t: 'uses', id: 'u7', label: 'Sea Flare', count: { ability: 'wis' }, rest: 'long' };
    const get = repaired(world([
      { id: 'a', title: 'Sea Flare', effects: [base], body: [P(flare)] },
      { id: 'b', title: 'Better Flare', level: 6, effects: [], body: [P('You regain all expended uses of your Sea Flare when you finish a Short or Long Rest.')] },
    ]));
    expect(get('a')).toEqual([base, { ...base, rest: 'short', level: 6 }]);
  });
});

describe('Zauber eines Merkmals', () => {
  it('Eigennamen am Anfang zählen nicht', () => {
    expect(spellPageOf('Orla’s Mistveil', SPELLS)).toBe('sp-veil');
    expect(spellPageOf('Mistveil*', SPELLS)).toBe('sp-veil');
    expect(spellPageOf('Orla’s Grip', SPELLS)).toBe('sp-hand');
    expect(spellPageOf('Orla’s Teapot', SPELLS)).toBeNull();
  });
  it('Zaubertricks einer anderen Liste, einer von zweien, je Grad einer, Zauberbuch', () => {
    const pages = [...SPELLS, MAGE, pg('cls', 'Seer', null, 'rules', [ruleNode('cls-r', { ...emptyRule('class'), spellcasting: 'wis' } as RuleBlock)])];
    const [tricks, either, grades, book] = read([
      part('Study', 3, P('You learn two Mage cantrips of your choice.')),
      part('Lore', 3, P('You know either the Spark or the Glow cantrip.')),
      part('Mastery', 17, P('You learn two Mage spells, one from each of levels 6 and 7. You thereafter always have those spells prepared.')),
      part('Savant', 3, P('Choose two Mage spells from the Abjuration school, each of which must be no higher than level 2, and add them to your spellbook for free.'), P('In addition, whenever you gain access to a new level of spell slots in this class, you can add one Mage spell from the Abjuration school to your spellbook for free.')),
    ], pages, 'Seer');
    expect(tricks!.choices).toEqual([{ id: 'cantrips', label: 'Zaubertricks', count: 2, from: { from: 'spells', classPage: 'mage', minLevel: 0, maxLevel: 0, mode: 'known', ability: 'wis' } }]);
    expect(either!.choices[0]!.from).toMatchObject({ from: 'list', options: [{ id: 'spark', effects: [{ t: 'spell', spell: 'sp-spark' }] }, { id: 'glow' }] });
    expect(grades!.choices.map((c) => c.id)).toEqual(['spells-6', 'spells-7']);
    expect(book!.choices.map((c) => [c.id, c.count, c.at])).toEqual([['spellbook', 2, [3]], ['spellbook-2', 1, [5, 7, 9, 11, 13, 15, 17]]]);
  });
  it('Klasse unbekannt: keine Wahl', () => {
    expect(read([part('Study', 3, P('You learn two Mage cantrips of your choice.'))])[0]!.choices).toEqual([]);
  });
  it('Zauber-Hinweise: aufgelöst oder nur eine Zahl → weg, Unbekanntes bleibt', () => {
    const note = (text: string): Effect => ({ t: 'note', text });
    const pages = [...SPELLS, pg('sub', 'Way', null, 'rules', [ruleNode('sub-rule', { ...emptyRule('subclass'), effects: [note('Immer vorbereitet ab Stufe 3: Spark'), note('Immer vorbereitet ab Stufe 3: 4'), note('Immer vorbereitet ab Stufe 5: Teapot')] } as RuleBlock)])];
    const item = planRulesRepair(pages, 9).find((i) => i.pageId === 'sub')!;
    expect(effectsOf(item.page)).toEqual([note('Immer vorbereitet ab Stufe 5: Teapot'), { t: 'spell', spell: 'sp-spark', mode: 'prepared', level: 3 }]);
    expect(item.removed).toHaveLength(2);
  });
});

describe('Zurücknehmen und Werkzeuge', () => {
  it('retractOutdated: Geändertes bleibt, benötigter Zähler bleibt', () => {
    const was: Effect = { t: 'uses', id: 'u0', label: 'X', count: 1, rest: 'long' };
    expect(retractOutdated(feature([{ ...was, count: 3 }]), feature([]), [{ was }], 'X')).toBeNull();
    const needed = feature([was, { t: 'optionAction', name: 'Eigene', activation: 'action', cost: { uses: 'u0', n: 1 } }]);
    expect(retractOutdated(needed, feature([]), [{ was }], 'X')).toBeNull();
  });
  it('Werkzeugwahl eines Hintergrunds nach der genannten Art', () => {
    expect(toolFamilyOf('Choose one kind of Musical Instrument')).toEqual(['musical-instrument']);
    expect(toolFamilyOf('Choose one type of Artisan’s Tools')).toContain('smiths-tools');
    expect(toolFamilyOf('one tool of your choice')).toEqual([]);
    const bg = (from: object) => [pg('bg', 'Piper', null, 'rules', [ruleNode('bg-rule', { ...emptyRule('background'), choices: [{ id: 'tool', label: 'Werkzeug', count: 1, from }] } as RuleBlock), ...pasteBlocksToDoc([P('Tool Proficiency: Choose one kind of Musical Instrument')])])];
    const item = planRulesRepair(bg({ from: 'tools' }), 9)[0]!;
    expect((item.page.content.content![0]!.attrs!['data'] as { rule: RuleBlock }).rule.choices[0]!.from).toEqual({ from: 'tools', only: ['musical-instrument'] });
    expect(planRulesRepair([item.page], 10)).toEqual([]);
    expect(planRulesRepair(bg({ from: 'tools', only: ['smiths-tools'] }), 9)).toEqual([]);
  });
});
