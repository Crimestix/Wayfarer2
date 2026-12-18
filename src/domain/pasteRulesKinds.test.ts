/**
 * Erkenner: zeitweise Vorteile („… gain the benefits below.“) werden keine Dauerwirkungen mehr, dazu kleine Satzmuster
 * (Zustandsimmunität, Resistenz „alle außer …“ bzw. zur Wahl, Initiative mit Attribut, gestaffelte Bewegung, Werkzeug-
 * Satzreste, Attributserhöhung ohne „score“, Bewegung gleich der Gehbewegung, Telepathie). Nur erfundene Namen und Sätze.
 */
import { describe, expect, it } from 'vitest';
import { inferRules, temporaryEffectsOfPart, toolOf } from './pasteRules';
import { reviveRuleBlock, type Effect, type RuleBlock } from './ruleBlocks';
import type { PasteBlock, PasteEntry, PasteInline, PastePart } from './pasteTypes';

type Piece = string | PasteInline;
const inl = (x: Piece): PasteInline => (typeof x === 'string' ? { text: x } : x);
const P = (...c: Piece[]): PasteBlock => ({ type: 'p', c: c.map(inl) });
const B = (text: string): PasteInline => ({ text, b: true });
const part = (name: string, level: number | null, blocks: PasteBlock[]): PastePart => ({ name, level, style: 'heading', blocks });

function sub(parts: PastePart[], lang: 'en' | 'de' = 'en'): PasteEntry {
  return { key: 'e0', kind: 'subclass', kindSure: 'sure', title: lang === 'en' ? 'Path of the Tidal Lantern' : 'Pfad der Gezeitenlaterne', lang, parentName: null, hints: [], intro: [], parts, blocks: [] };
}
function feat(name: string, text: string, lang: 'en' | 'de' = 'en'): PasteEntry {
  const parts: PastePart[] = [{ name, level: null, style: 'lead', blocks: [P(` ${text}`)] }];
  return { key: 'e0', kind: 'feat', kindSure: 'sure', title: lang === 'en' ? 'Lantern Bearer' : 'Laternenträger', lang, parentName: null, hints: [], intro: [], parts, blocks: [] };
}
const effectsOf = (e: PasteEntry, i = 0): Effect[] => inferRules(e).parts.find((p) => p.part === i)?.rule.rule.effects ?? [];
const ruleOf = (e: PasteEntry, i = 0): RuleBlock | undefined => inferRules(e).parts.find((p) => p.part === i)?.rule.rule;
const survives = (rule: RuleBlock) => expect(reviveRuleBlock(JSON.parse(JSON.stringify(rule)))).toEqual(rule);

describe('zeitweise Vorteile (1)', () => {
  it('„As a Bonus Action, you gain the benefits below …“ mit Punkt: Flug und Bewegung werden Hinweise, keine Dauerwirkung', () => {
    const e = sub([
      part('Lantern Ascent', 15, [
        P('As a Bonus Action, the lantern lends you the benefits below for 10 minutes. You can do this once per Long Rest.'),
        P(B('Gleam.'), ' ', 'You have a Fly Speed of 40 feet and can hover.'),
        P(B('Swiftness.'), ' ', 'Your Speed increases by 10 feet.'),
      ]),
    ]);
    const eff = effectsOf(e);
    expect(eff.some((x) => x.t === 'speed')).toBe(false);
    expect(eff).toContainEqual({ t: 'uses', id: 'u0', label: 'Lantern Ascent', count: 1, rest: 'long' });
    expect(eff).toContainEqual({ t: 'action', activation: 'bonus', uses: 'u0' });
    expect(eff).toContainEqual({ t: 'note', text: 'Nur zeitweise (Gleam): Fliegen 12 m.' });
    expect(eff).toContainEqual({ t: 'note', text: 'Nur zeitweise (Swiftness): Gehen +3 m.' });
    survives(ruleOf(e)!);
  });

  it('„While … is active, you gain the following benefits.“ – auch RK-Bonus und Resistenz nur als Hinweis; Nutzungen bleiben', () => {
    const e = sub([
      part('Tide Dance', 3, [
        P('While the Tide Dance is active, you gain the following benefits. You can start the dance a number of times equal to your Wisdom modifier; all spent uses return after a Long Rest.'),
        P(B('Shell.'), ' ', 'You gain a +1 bonus to AC, and you have Resistance to Cold damage.'),
      ]),
    ]);
    const eff = effectsOf(e);
    expect(eff.some((x) => x.t === 'acBonus' || x.t === 'resist')).toBe(false);
    expect(eff).toContainEqual(expect.objectContaining({ t: 'uses', count: { ability: 'wis' }, rest: 'long' }));
    expect(eff).toContainEqual({ t: 'note', text: 'Nur zeitweise (Shell): Resistenz: Kälte, RK +1.' });
    expect(temporaryEffectsOfPart(e.parts[0]!, 'en')).toContainEqual({ t: 'resist', damage: ['cold'] });
  });

  it('Einleitung mit Übung für „a creature with the stone“ und Bedingung: keine Rettungswurf-Übung für die Figur', () => {
    const e = sub([
      part('Tide Pearl', 3, [
        P('When you finish a Long Rest, you can shape a tide pearl. A creature carrying the pearl gains proficiency in Wisdom saving throws and one of the following benefits, which you pick when you shape it.'),
        P(B('Gills.'), ' ', 'The bearer gains a Swim Speed of 30 feet.'),
      ]),
    ]);
    expect(effectsOf(e).some((x) => x.t === 'prof')).toBe(false);
  });

  it('ohne Bedingung („You gain the following benefits.“) bleiben die Unterpunkte Dauerwirkungen', () => {
    const e = sub([part('Deep Lungs', 6, [P('You gain the following benefits.'), P(B('Swimmer.'), ' ', 'You gain a Swim Speed of 30 feet.'), P(B('Sight.'), ' ', 'You gain Darkvision with a range of 60 feet.')])]);
    expect(new Set(effectsOf(e))).toEqual(new Set([{ t: 'speed', mode: 'swim', meters: 9, op: 'set' }, { t: 'sense', sense: 'darkvision', meters: 18 }]));
  });

  it('deutsch: „Als Bonusaktion erhältst du für 10 Minuten folgende Vorteile.“', () => {
    const e = sub([part('Laternenflug', 15, [P('Als Bonusaktion erhältst du für 10 Minuten folgende Vorteile.'), P(B('Schweben.'), ' ', 'Du hast eine Flugbewegungsrate von 12 Metern.')])], 'de');
    const eff = effectsOf(e);
    expect(eff.some((x) => x.t === 'speed')).toBe(false);
    expect(eff).toContainEqual({ t: 'note', text: 'Nur zeitweise (Schweben): Fliegen 12 m.' });
  });
});

describe('kleine Satzmuster (2–9)', () => {
  it('Zustandsimmunität englisch und deutsch, Erschöpfung nur als Hinweis', () => {
    expect(effectsOf(sub([part('Still Heart', 6, [P('You have Immunity to the Charmed and Frightened conditions.')])]))).toEqual([{ t: 'conditionImmune', conditions: ['charmed', 'frightened'] }]);
    expect(effectsOf(sub([part('Calm Tide', 6, [P('You are immune to the Poisoned condition.')])]))).toEqual([{ t: 'conditionImmune', conditions: ['poisoned'] }]);
    expect(effectsOf(sub([part('Ruhige See', 6, [P('Du bist immun gegen die Zustände Bezaubert und Verängstigt.')])], 'de'))).toEqual([{ t: 'conditionImmune', conditions: ['charmed', 'frightened'] }]);
    expect(effectsOf(sub([part('Endless Swim', 10, [P('You have Immunity to the Exhaustion condition.')])]))).toEqual([{ t: 'note', text: 'Immun gegen Erschöpfung.' }]);
  });

  it('Resistenz „alle außer …“ = alle anderen 11 Arten; „eine der folgenden … deiner Wahl“ = Wahl mit je einer Resistenz', () => {
    const all = effectsOf(sub([part('Deep Shadow', 6, [P('Brine guards you: Resistance to all damage except Fire and Cold damage.')])]))[0];
    expect(all?.t === 'resist' && all.damage.length).toBe(11);
    expect(all?.t === 'resist' && (all.damage.includes('fire') || all.damage.includes('cold'))).toBe(false);
    const de = effectsOf(sub([part('Tiefer Schatten', 6, [P('Du hast Resistenz gegen alle Schadensarten außer Energie- und Gleißendschaden.')])], 'de'))[0];
    expect(de?.t === 'resist' && de.damage.length).toBe(11);
    const rule = ruleOf(sub([part('Brine Skin', 6, [P('The brine hardens your hide, granting Resistance to one damage type from the following: Acid, Cold, or Fire.')])]))!;
    expect(rule.effects).toEqual([]);
    expect(rule.choices).toEqual([
      {
        id: 'resistance',
        label: 'Resistenz',
        count: 1,
        from: { from: 'list', options: [{ id: 'acid', label: 'Säure', effects: [{ t: 'resist', damage: ['acid'] }] }, { id: 'cold', label: 'Kälte', effects: [{ t: 'resist', damage: ['cold'] }] }, { id: 'fire', label: 'Feuer', effects: [{ t: 'resist', damage: ['fire'] }] }] },
      },
    ]);
    survives(rule);
  });

  it('Initiative „When you roll Initiative, add your Wisdom modifier to it.“', () => {
    expect(effectsOf(sub([part('Tide Sense', 3, [P('When you roll Initiative, add your Wisdom modifier to it.')])]))).toEqual([{ t: 'initiative', amount: { ability: 'wis' } }]);
    expect(effectsOf(sub([part('Flutgespür', 3, [P('Wenn du Initiative würfelst, addiere deinen Weisheitsmodifikator zum Wurf.')])], 'de'))).toEqual([{ t: 'initiative', amount: { ability: 'wis' } }]);
  });

  it('gestaffelte Bewegung: +3 m, ab Stufe 6 und 14 je weitere 1,5 m', () => {
    const en = effectsOf(sub([part('Quick Current', 3, [P('Your Speed increases by 10 feet. It grows by another 5 feet when you reach Bard levels 6 (15 feet in all) and 14.')])]));
    expect(en).toEqual([
      { t: 'speed', mode: 'walk', meters: 3, op: 'add' },
      { t: 'speed', mode: 'walk', meters: 1.5, op: 'add', level: 6 },
      { t: 'speed', mode: 'walk', meters: 1.5, op: 'add', level: 14 },
    ]);
    const de = effectsOf(sub([part('Schnelle Strömung', 3, [P('Deine Bewegungsrate steigt um 3 Meter. Ab Stufe 6 und 14 steigt sie um je weitere 1,5 Meter.')])], 'de'));
    expect(de).toEqual(en);
  });

  it('Werkzeug: Satzreste wie „this Gaming Set“ oder „the …“ werden zum Werkzeug selbst', () => {
    expect(toolOf('this Gaming Set')).toEqual({ id: 'gaming-set', known: true });
    expect(toolOf("the Poisoner's Kit")).toEqual({ id: 'poisoners-kit', known: true });
    expect(toolOf('Cook�s Utensils if you don�t already have it')).toEqual({ id: 'cooks-utensils', known: true });
    const eff = effectsOf(sub([part('Tide Cards', 3, [P('You gain a Gaming Set. You have proficiency with this Gaming Set, and you can use it as a focus.')])]));
    expect(eff).toContainEqual({ t: 'prof', what: 'tool', ids: ['gaming-set'] });
  });

  it('Attributserhöhung ohne „score“ („Increase your Strength or Dexterity by 1, to a maximum of 20.“)', () => {
    const rule = inferRules(feat('Ability Score Increase', 'Increase your Strength or Dexterity by 1, to a maximum of 20.')).head?.rule;
    expect(rule?.choices).toContainEqual({ id: 'ability', label: 'Attributswert', count: 1, from: { from: 'abilities', only: ['str', 'dex'], amount: 1, max: 20 } });
    const de = inferRules(feat('Attributswerterhöhung', 'Erhöhe deine Stärke oder Geschicklichkeit um 1, höchstens auf 20.', 'de')).head?.rule;
    expect(de?.choices).toContainEqual(expect.objectContaining({ from: expect.objectContaining({ from: 'abilities', only: ['str', 'dex'], amount: 1 }) }));
  });

  it('Bewegung gleich der Gehbewegung (auch doppelt, zwei Arten in einem Satz); bedingt nichts', () => {
    expect(effectsOf(sub([part('Sea Kin', 3, [P('You also gain a Swim Speed equal to your Speed.')])]))).toEqual([{ t: 'speedEqual', mode: 'swim', factor: 1 }]);
    expect(effectsOf(sub([part('Reef Walker', 3, [P('You have a Climb Speed and a Swim Speed equal to your Speed.')])]))).toEqual([{ t: 'speedEqual', mode: 'swim', factor: 1 }, { t: 'speedEqual', mode: 'climb', factor: 1 }]);
    expect(effectsOf(sub([part('Fin Surge', 3, [P('You gain a Swim Speed equal to twice your Speed.')])]))).toEqual([{ t: 'speedEqual', mode: 'swim', factor: 2 }]);
    expect(effectsOf(sub([part('Mixed', 3, [P('Fins and wings sprout: you gain a Fly Speed of 60 feet, plus a Swim Speed equal to your Speed.')])]))).toEqual([{ t: 'speed', mode: 'fly', meters: 18, op: 'set' }, { t: 'speedEqual', mode: 'swim', factor: 1 }]);
    expect(effectsOf(sub([part('Kletterer', 3, [P('Du erhältst eine Kletterbewegungsrate in Höhe deiner Bewegungsrate.')])], 'de'))).toEqual([{ t: 'speedEqual', mode: 'climb', factor: 1 }]);
    expect(effectsOf(sub([part('Storm Wings', 3, [P('While your Rage is active, you also have a Fly Speed equal to your Speed.')])]))).toEqual([]);
    survives({ variant: 'feature', choices: [], effects: [{ t: 'speedEqual', mode: 'fly', factor: 2, level: 6 }], levels: [3] });
  });

  it('Telepathie „with a range of“ / „out to“ / „mit einer Reichweite von“', () => {
    expect(effectsOf(sub([part('Quiet Lantern', 3, [P('You have telepathy with a range of 30 feet.')])]))).toEqual([{ t: 'sense', sense: 'telepathy', meters: 9 }]);
    expect(effectsOf(sub([part('Quiet Lantern', 3, [P('You gain telepathy out to 60 feet.')])]))).toEqual([{ t: 'sense', sense: 'telepathy', meters: 18 }]);
    expect(effectsOf(sub([part('Stille Laterne', 3, [P('Du hast Telepathie mit einer Reichweite von 9 m.')])], 'de'))).toEqual([{ t: 'sense', sense: 'telepathy', meters: 9 }]);
  });

  it('Telepathie als Sinn mit Reichweite', () => {
    expect(effectsOf(sub([part('Tide Whisper', 3, [P('You can communicate telepathically with creatures you see within 60 feet.')])]))).toEqual([{ t: 'sense', sense: 'telepathy', meters: 18 }]);
    expect(effectsOf(sub([part('Flutflüstern', 3, [P('Du kannst telepathisch mit jeder Kreatur sprechen, die du im Umkreis von 9 Metern sehen kannst.')])], 'de'))).toEqual([{ t: 'sense', sense: 'telepathy', meters: 9 }]);
  });
});
