/**
 * Schutz vor falschen Dauerwirkungen beim Einfügen und Nachbessern (Prüfung 17. 12.): Attributserhöhung nur aus reinen
 * Attributsnamen, Wurf-Regeln unter Bedingung oder für andere nur zeitweise, „additional benefit“ als bedingte
 * Einleitung, Auffüllen bei der Initiative nicht ohne eigene Nutzung, Grenze „level 6+“, Vorteil mit Zweck, halber ÜB
 * ohne Einschränkung, Zähler beim Nachbessern, Geheimnisse bleiben draußen, Möglichkeiten heben Unbekanntes auf, Zustände
 * heben Vorteil auf. Nur erfundene Namen und eigene Sätze.
 */
import { describe, expect, it } from 'vitest';
import { docToPasteBlocks } from './pasteRefresh';
import { mergeFeatureAdditive } from './pasteRepair';
import { parseSlotRecovery } from './pasteResources';
import { inferRules, temporaryEffectsOfPart } from './pasteRules';
import type { PasteBlock, PasteEntry, PasteInline, PastePart } from './pasteTypes';
import { reviveRuleBlock, type Effect, type FeatureRule } from './ruleBlocks';
import { rollMode, type AbilityKey, type RollKind, type RollMark } from './sheet';
import type { DocNode } from './types';

type Piece = string | PasteInline;
const inl = (x: Piece): PasteInline => (typeof x === 'string' ? { text: x } : x);
const P = (...c: Piece[]): PasteBlock => ({ type: 'p', c: c.map(inl) });
const B = (text: string): PasteInline => ({ text, b: true });
const part = (name: string, blocks: PasteBlock[], level: number | null = 3): PastePart => ({ name, level, style: 'heading', blocks });
const sub = (parts: PastePart[], lang: 'en' | 'de' = 'en'): PasteEntry => ({ key: 'e0', kind: 'subclass', kindSure: 'sure', title: 'Circle of the Quiet Kettle', lang, parentName: null, hints: [], intro: [], parts, blocks: [] });
const effectsOf = (e: PasteEntry, i = 0): Effect[] => inferRules(e).parts.find((p) => p.part === i)?.rule.rule.effects ?? [];
const one = (text: string, lang: 'en' | 'de' = 'en'): Effect[] => effectsOf(sub([part('Kettle Trick', [P(text)])], lang));
const kinds = (es: Effect[]) => es.map((e) => e.t);

describe('Attributserhöhung nur aus Attributsnamen', () => {
  it('ein späteres „increases by N“ macht kein Attribut größer', () => {
    expect(kinds(one('You gain a bonus to your AC equal to your Wisdom modifier, and your Speed increases by 10 feet.'))).not.toContain('ability');
    expect(kinds(one('While steaming, your Strength checks have Advantage, and your Speed increases by 10 feet.'))).not.toContain('ability');
    expect(kinds(one('Your Constitution saving throws improve, and your Hit Point maximum increases by 5.'))).not.toContain('ability');
  });
  it('reine Attributsnamen gehen weiter, englisch und deutsch', () => {
    expect(one('Your Wisdom score increases by 2.')).toContainEqual({ t: 'ability', ability: 'wis', amount: 2 });
    expect(one('Your Wisdom increases by 1.')).toContainEqual({ t: 'ability', ability: 'wis', amount: 1 });
    const pick = inferRules(sub([part('Kettle Trick', [P('Increase your Wisdom, Intelligence, or Charisma score by 1.')])])).parts[0]?.rule.rule.choices ?? [];
    expect(pick[0]?.from).toMatchObject({ from: 'abilities', only: ['wis', 'int', 'cha'], amount: 1 });
    expect(one('Dein Weisheitswert wird um 2 erhöht.', 'de')).toContainEqual({ t: 'ability', ability: 'wis', amount: 2 });
  });
});

describe('Wurf-Regeln unter Bedingung oder für andere', () => {
  it('„While …“, „For 1 minute …“, „until …“: keine Dauerwirkung, aber zeitweise gemerkt', () => {
    const rage = 'While your Kettle Fury is active, you gain a bonus to saving throws equal to your Constitution modifier.';
    expect(kinds(one(rage))).not.toContain('saveBonusAbility');
    expect(temporaryEffectsOfPart(part('Kettle Trick', [P(rage)]), 'en')).toContainEqual({ t: 'saveBonusAbility', ability: 'con', saves: 'all' });
    expect(kinds(one('Solange dein Kesselzorn aktiv ist, erhältst du einen Bonus in Höhe deines Konstitutionsmodifikators auf Rettungswürfe.', 'de'))).not.toContain('saveBonusAbility');
    expect(kinds(one('As a Bonus Action, you whistle the kettle. For 1 minute, you gain a bonus to saving throws equal to your Wisdom modifier.'))).not.toContain('saveBonusAbility');
    expect(kinds(one('Each creature of your choice near the kettle gains a bonus to saving throws equal to your Charisma modifier until the end of your next turn.'))).not.toContain('saveBonusAbility');
    expect(kinds(one('While you wear no armor, you can add half your Proficiency Bonus to any ability check you make.'))).not.toContain('checkBonus');
  });
  it('Zeitpunkte bleiben Dauerwirkungen („Whenever you make …“, Aura mit „You and your allies“)', () => {
    expect(one('Whenever you make an ability check that uses one of your skill proficiencies, you can treat a d20 roll of 7 or lower as an 8.')).toContainEqual({ t: 'rollFloor', on: 'proficientSkills', min: 8 });
    expect(one('You and your allies near the kettle gain a bonus to saving throws equal to your Wisdom modifier.')).toContainEqual({ t: 'saveBonusAbility', ability: 'wis', saves: 'all' });
  });
});

describe('Vorteil unter „additional benefit“ und mit Zweck', () => {
  it('Unterpunkte nach „While under the effects of …, you gain an additional benefit …“ gelten nur zeitweise', () => {
    const e = sub([part('Kettle Masks', [
      P('While under the effects of Kettle Guise, you gain an additional benefit for each of its options.'),
      P(B('New Steam.'), ' You have Advantage on Charisma (Deception) checks.'),
    ])]);
    const adv = effectsOf(e).find((x) => x.t === 'advantage');
    expect(adv).toMatchObject({ t: 'advantage', on: 'skill', ids: ['deception'] });
    expect(adv && 'note' in adv && adv.note).toBeTruthy();
  });
  it('„… checks to identify …“ bekommt die Bedingung', () => {
    const adv = one('You have Advantage on Intelligence (Arcana) checks to identify odd teapots.').find((x) => x.t === 'advantage');
    expect(adv).toMatchObject({ on: 'skill', ids: ['arcana'] });
    expect(adv && 'note' in adv && adv.note).toBeTruthy();
  });
});

describe('Halber Übungsbonus', () => {
  it('nur ungeübt, wenn der Satz es sagt', () => {
    expect(one('You can add half your Proficiency Bonus, rounded up, to any Strength check you make.')).toContainEqual({ t: 'checkBonus', on: 'ability', ids: ['str'], amount: { halfPb: true, up: true } });
    expect(one("You can add half your Proficiency Bonus to any Strength check you make that doesn't already use your Proficiency Bonus.")).toContainEqual({ t: 'checkBonus', on: 'ability', ids: ['str'], amount: { halfPb: true }, onlyUnproficient: true });
  });
});

describe('Vorräte', () => {
  it('mit eigener Nutzung je Langer Rast: kein Auffüllen bei jeder Initiative', () => {
    const es = one('When you roll Initiative, you can regain all expended Focus Points. You can do this once per Long Rest.');
    expect(kinds(es)).toContain('uses');
    expect(kinds(es)).not.toContain('onInitiative');
    expect(one('When you roll Initiative, you regain expended Focus Points until you have 3.')).toContainEqual({ t: 'onInitiative', target: 'focus', refillTo: 3 });
  });
  it('„none of them can be level 6+“ begrenzt den Grad', () => {
    const t = 'When you finish a Short Rest, you can recover expended spell slots with a combined level no more than half your Kettle level (round up), and none of them can be level 6+.';
    expect(parseSlotRecovery(t)).toMatchObject({ upTo: 'halfClassLevel', maxLevel: 5, rest: 'short' });
    expect(parseSlotRecovery(t.replace('level 6+', 'level 6 or higher'))?.maxLevel).toBe(5);
  });
});

describe('Nachbessern: Zähler der neuen Lesung zeigen auf den Zähler des Bausteins', () => {
  const feature = (effects: Effect[]): FeatureRule => ({ variant: 'feature', levels: [3], choices: [], effects });
  it('u4 der neuen Lesung → u3 des Bausteins (einziger Zähler); kein Verweis ins Leere', () => {
    const old = feature([{ t: 'uses', id: 'u3', label: 'Kettle Shot', count: 1, rest: 'long' }, { t: 'action', activation: 'bonus', uses: 'u3' }]);
    const fresh = feature([
      { t: 'uses', id: 'u4', label: 'Kettle Shot', count: 1, rest: 'long' },
      { t: 'action', activation: 'bonus', uses: 'u4' },
      { t: 'refill', target: 'u4', by: { uses: 'second-wind', cost: 1 } },
      { t: 'onInitiative', target: 'u4', refillTo: 1 },
      { t: 'optionAction', name: 'Hiss', activation: 'bonus', cost: { uses: 'u4', n: 1 } },
    ]);
    const m = mergeFeatureAdditive(old, fresh, 'Kettle Shot')!;
    const refs = JSON.stringify(m.added.effects);
    expect(refs).not.toContain('"u4"');
    expect(m.added.effects).toContainEqual({ t: 'refill', target: 'u3', by: { uses: 'second-wind', cost: 1 } });
    expect(m.added.effects).toContainEqual({ t: 'onInitiative', target: 'u3', refillTo: 1 });
    expect(m.added.effects).toContainEqual({ t: 'optionAction', name: 'Hiss', activation: 'bonus', cost: { uses: 'u3', n: 1 } });
  });
  it('mehrere Zähler und keiner passt: die Wirkung fällt weg statt verwaist gespeichert zu werden', () => {
    const old = feature([{ t: 'uses', id: 'u1', count: 1, rest: 'long' }, { t: 'uses', id: 'u2', count: 2, rest: 'short' }]);
    const fresh = feature([{ t: 'refill', target: 'u7', by: { slotMin: 1 } }]);
    expect(mergeFeatureAdditive(old, fresh, 'X')).toBeNull();
  });
});

describe('Geheimnisse bleiben beim Nachlesen draußen', () => {
  it('docToPasteBlocks überspringt `secret`-Knoten', () => {
    const doc: DocNode[] = [
      { type: 'paragraph', content: [{ type: 'text', text: 'This kettle hums softly.' }] },
      { type: 'secret', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'While holding this kettle, you have Resistance to Cold damage.' }] }] },
    ];
    const blocks = docToPasteBlocks(doc);
    expect(JSON.stringify(blocks)).not.toContain('Resistance');
    expect(blocks).toHaveLength(1);
  });
});

describe('Möglichkeiten heben unbekannte Wirkungen auf', () => {
  it('eine Wirkung aus einer neueren Fassung bleibt unter `rest` der Möglichkeit', () => {
    const raw = { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'gift', label: 'Gabe', count: 1, from: { from: 'list', options: [{ id: 'deep', label: 'Tiefe', effects: [{ t: 'futureThing', x: 1 }, { t: 'note', text: 'n' }] }] } }] };
    const r = reviveRuleBlock(raw)!;
    const from = r.choices[0]!.from;
    expect(from.from === 'list' && from.options[0]).toMatchObject({ effects: [{ t: 'note', text: 'n' }], rest: [{ t: 'futureThing', x: 1 }] });
    // Zweimal gelesen: nichts doppelt, nichts verloren.
    const again = reviveRuleBlock(JSON.parse(JSON.stringify(r)))!;
    expect(again).toEqual(r);
  });
});

describe('Zustände heben Vorteil auf', () => {
  it('Vergiftet: Vorteil auf Attributswürfe und Initiative hebt sich auf; Festgesetzt: Ges-Rettungswurf', () => {
    const mode = (active: string[], kind: RollKind, ability?: AbilityKey, marks: RollMark[] = [{ source: 'Wilder Instinkt' }]) => rollMode({ kind, active, marks, ...(ability ? { ability } : {}) });
    expect(mode([], 'initiative')).toMatchObject({ way: 'advantage', suffix: ' (Vorteil)' });
    expect(mode(['poisoned'], 'initiative')).toMatchObject({ way: 'normal', suffix: ' (Vorteil und Nachteil heben sich auf)' });
    expect(mode(['poisoned'], 'check').way).toBe('normal');
    expect(mode(['poisoned'], 'save', 'dex').way).toBe('advantage');
    expect(mode(['restrained'], 'save', 'dex').way).toBe('normal');
    expect(mode(['restrained'], 'save', 'wis').way).toBe('advantage');
    expect(mode(['incapacitated'], 'initiative', undefined, []).way).toBe('disadvantage');
    // Vorteil nur unter Bedingung: kein Doppelwurf, keine Aufschrift.
    expect(mode([], 'check', undefined, [{ source: 'X', note: 'im Schnee' }])).toMatchObject({ way: 'normal', suffix: '' });
  });
});
