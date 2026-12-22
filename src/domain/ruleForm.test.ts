import { describe, expect, it } from 'vitest';
import { RULES_WORLD, STURMRUFER } from './__fixtures__/rulesWorld';
import { emptyRule, reviveEffect, reviveRuleBlock, type ClassRule, type Effect, type RuleBlock } from './ruleBlocks';
import {
  choiceText, countColumns, EFFECT_TYPES, effectText, emptyChoiceFrom, CHOICE_SOURCES, featureCardTitles, headProf, listedChoices, listedEffects, newChoice, newChoiceId, nextEquipId, parseLevelList, parseMeters, parseWhole,
  retypeEffect, ruleHints, ruleSummary, setHeadProf, setSkillsChoice, skillsChoice,
} from './ruleForm';
import { reviveChoice } from './ruleBlocks';

const sturmrufer = RULES_WORLD.find((p) => p.id === STURMRUFER)!.rules[0]!.rule as ClassRule;
const titles: Record<string, string> = { 'tw-speer': 'Speer', 'tw-funke': 'Funke' };
const title = (id: string) => titles[id] ?? null;

describe('Lesemodus', () => {
  it('fasst die Klasse in einer Zeile', () => {
    expect(ruleSummary(sturmrufer)).toBe('Klasse · W8 · Rettungswürfe Ges, Wei · 2 Fertigkeiten · zaubert mit Wei · Ausrüstung A/B');
  });

  it('Fähigkeit: Stufe, Wahlen, eine Wirkung ausgeschrieben', () => {
    const f: RuleBlock = { ...emptyRule('feature'), variant: 'feature', levels: [1], effects: [{ t: 'prof', what: 'skill', ids: ['athletics'] }], choices: [newChoice(() => 'abc'), newChoice(() => 'def')] } as RuleBlock;
    expect(ruleSummary(f)).toBe('Fähigkeit · Stufe 1 · 2 Wahlen · Übung: Athletik');
    expect(ruleSummary({ ...f, levels: [4, 8, 12], choices: [], effects: [] } as RuleBlock)).toBe('Fähigkeit · Stufe 4, 8, 12');
  });

  it('Wirkungen lesbar, auch mit Seiten und eigenen Kennungen', () => {
    const lines: [Effect, string][] = [
      [{ t: 'sense', sense: 'darkvision', meters: 18 }, 'Dunkelsicht 18 m'],
      [{ t: 'speed', mode: 'walk', meters: 1.5, op: 'add' }, 'Gehen +1,5 m'],
      [{ t: 'prof', what: 'language', ids: ['elvish', 'Elarisch'] }, 'Übung: Elfisch, Elarisch'],
      [{ t: 'prof', what: 'weapon', ids: ['simple', 'tw-speer'] }, 'Übung: Einfache Waffen, Speer'],
      [{ t: 'acBase', base: 13, abilities: ['dex'], shield: true }, 'RK 13 + Ges'],
      [{ t: 'ability', ability: 'wis', amount: 1, max: 20, level: 4 }, 'Wei +1 (höchstens 20) (ab Stufe 4)'],
      [{ t: 'spell', spell: 'tw-funke', mode: 'known' }, 'Funke bekannt'],
      [{ t: 'grant', page: 'weg' }, 'Erhält Seite fehlt'],
      [{ t: 'resist', damage: ['thunder'], immune: true }, 'Immunität: Schall'],
      [{ t: 'resist', damage: ['fire'], vulnerable: true }, 'Anfälligkeit: Feuer'],
      [{ t: 'conditionImmune', conditions: ['charmed', 'frightened'] }, 'Immun gegen: Bezaubert, Verängstigt'],
      [{ t: 'uses', id: 'rage', label: 'Kampfrausch', count: { column: 'c' }, rest: 'long', shortRegain: 1 }, 'Kampfrausch: nach Spalte / Lange Rast (Kurze Rast: 1 zurück)'],
      [{ t: 'uses', id: 'x', count: { ability: 'cha' }, rest: 'short' }, 'Nutzungen: Cha-Mod / Kurze Rast'],
      [{ t: 'uses', id: 'x', count: { pb: true }, rest: 'long' }, 'Nutzungen: ÜB / Lange Rast'],
      [{ t: 'uses', id: 'x', count: { perLevel: 5 }, rest: 'long' }, 'Nutzungen: 5 × Klassenstufe / Lange Rast'],
      [{ t: 'action', activation: 'bonus', uses: 'rage' }, 'Bonusaktion (Nutzung Kampfrausch)'],
      [{ t: 'uses', id: 'x', count: { perLevel: 1, plus: 1 }, rest: 'long' }, 'Nutzungen: 1 × Klassenstufe + 1 / Lange Rast'],
      [{ t: 'action', activation: 'bonus', uses: 'atem', heal: { mode: 'roll', dice: '1W10', bonus: { classLevel: true } } }, 'Bonusaktion (Nutzung Atem), heilt 1W10 + Klassenstufe'],
      [{ t: 'action', activation: 'action', uses: 'v', heal: { mode: 'points', cure: { conditions: ['poisoned'], cost: 5 } } }, 'Aktion (Nutzung V), heilt aus dem TP-Vorrat, Vergiftet entfernen für 5'],
      [{ t: 'action', activation: 'bonus', heal: { mode: 'dice', sides: 6, perUse: { ability: 'cha' } } }, 'Bonusaktion, heilt mit W6 aus dem Vorrat, höchstens Cha-Mod je Einsatz'],
      [{ t: 'saveNote', abilities: ['dex'], text: 'Vorteil' }, 'Rettungswürfe Ges: Vorteil'],
      [{ t: 'saveNote', abilities: 'all', text: '+2' }, 'Rettungswürfe: +2'],
      [{ t: 'attack', name: 'Klauen', ability: 'best', damage: '1W6 Hieb', range: '1,5 m' }, 'Angriff Klauen: 1W6 Hieb (Stä oder Ges), 1,5 m'],
      [{ t: 'extraAttack', count: 2 }, '2 Angriffe je Aktion'],
      [{ t: 'spell', spell: 'tw-funke', mode: 'prepared', uses: 'free' }, 'Funke immer vorbereitet (Nutzung Free)'],
    ];
    for (const [e, text] of lines) expect(effectText(e, title)).toBe(text);
  });

  it('Wahlen mit Spalte und Stufen', () => {
    const c = reviveChoice({ id: 'cantrips', label: 'Zaubertricks', count: { column: 'col-ct' }, at: [1, 4], from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known' } })!;
    expect(choiceText(c, title, [{ id: 'col-ct', name: 'Zaubertricks' }])).toBe('Zaubertricks: wähle nach Spalte Zaubertricks aus Zaubertricks, bekannt · Stufe 1, 4');
  });
});

describe('Kopf der Klasse', () => {
  it('Rettungswürfe, Rüstung, Waffen sind Wirkungen ohne Stufe – setzen, ändern, leeren', () => {
    expect(headProf(sturmrufer, 'save')).toEqual(['dex', 'wis']);
    const r1 = setHeadProf(sturmrufer, 'save', ['con']);
    expect(headProf(r1, 'save')).toEqual(['con']);
    expect(r1.effects).toHaveLength(sturmrufer.effects.length);
    const r2 = setHeadProf(r1, 'save', []);
    expect(headProf(r2, 'save')).toEqual([]);
    expect(r2.effects).toHaveLength(sturmrufer.effects.length - 1);
    const r3 = setHeadProf(r2, 'tool', ['thieves-tools']);
    expect(headProf(r3, 'tool')).toEqual(['thieves-tools']);
  });

  it('Kopfzeilen und Fertigkeitenwahl stehen nicht noch einmal in den Listen', () => {
    const withLevel = { ...sturmrufer, effects: [...sturmrufer.effects, { t: 'prof', what: 'armor', ids: ['medium'], level: 5 } as Effect, { t: 'note', text: 'x' } as Effect] };
    expect(listedEffects(withLevel)).toEqual([3, 4]);
    expect(listedChoices(sturmrufer)).toEqual([]);
    // Bei einer Fähigkeit steht alles in den Listen.
    const f = { ...emptyRule('feature'), effects: sturmrufer.effects, choices: sturmrufer.choices } as RuleBlock;
    expect(listedEffects(f)).toEqual([0, 1, 2]);
    expect(listedChoices(f)).toEqual([0]);
  });

  it('Fertigkeitenwahl: Kennung bleibt „skills“, Anzahl 0 ohne Liste entfernt sie', () => {
    expect(skillsChoice(sturmrufer)).toEqual({ count: 2, only: ['acrobatics', 'athletics', 'nature', 'perception', 'survival'] });
    const r = setSkillsChoice(sturmrufer, 3, ['arcana']);
    expect(r.choices[0]).toMatchObject({ id: 'skills', count: 3, from: { from: 'skills', only: ['arcana'] } });
    expect(setSkillsChoice(sturmrufer, 0, []).choices).toEqual([]);
    const fresh = setSkillsChoice(emptyRule('class'), 2, []);
    expect(skillsChoice(fresh)).toEqual({ count: 2, only: [] });
  });
});

describe('Anlegen', () => {
  it('jede leere Wirkung und Wahl übersteht das Wiederbeleben unverändert', () => {
    for (const t of EFFECT_TYPES) {
      const e = t === 'spell' ? { t, spell: 'x', mode: 'prepared' as const } : t === 'grant' ? { t, page: 'x' } : retypeEffect({ t: 'note', text: '' }, t);
      expect(reviveEffect(e), t).toEqual(e);
    }
    for (const from of CHOICE_SOURCES) {
      const c = { ...newChoice(() => '1234-5678-90ab', from), from: emptyChoiceFrom(from) };
      expect(reviveChoice(c), from).toEqual(c);
    }
  });

  it('Kennungen passen ins Muster, „ab Stufe“ bleibt beim Umstellen', () => {
    expect(newChoiceId(() => 'a1b2c3d4-e5f6-0000')).toBe('ca1b2c3d4');
    expect(retypeEffect({ t: 'note', text: 'x', level: 3 }, 'sense')).toEqual({ t: 'sense', sense: 'darkvision', meters: 18, level: 3 });
  });

  it('Startausrüstung A, B, C …', () => {
    expect(nextEquipId([])).toBe('A');
    expect(nextEquipId([{ id: 'A', items: [], gold: 0 }, { id: 'C', items: [], gold: 0 }])).toBe('B');
  });

  it('liest Stufen, Zahlen und Meter', () => {
    expect(parseLevelList('5, 1 ; 11 x 30 1')).toEqual([1, 5, 11]);
    expect(parseWhole(' 7 ', 0, 5)).toBe(5);
    expect(parseWhole('')).toBeNull();
    expect(parseMeters('10,5')).toBe(10.5);
    expect(parseMeters('abc')).toBeNull();
  });

  it('Spalten für „Anzahl nach Spalte“: nur Zahlen, ohne Doppel', () => {
    const levels = { title: '', first: 1, last: 20, rows: [], columns: [{ id: 'a', name: 'Zaubertricks', type: 'number' as const }, { id: 'b', name: 'Merkmale', type: 'refs' as const }] };
    expect(countColumns([levels, levels])).toEqual([{ id: 'a', name: 'Zaubertricks' }]);
  });
});

describe('Hinweise', () => {
  it('ruhig, nie gesperrt', () => {
    const cls = emptyRule('class');
    const feat = emptyRule('feature');
    const pageRules = [{ id: 'k1', rule: cls }, { id: 'k2', rule: emptyRule('species') }];
    expect(ruleHints('k2', pageRules[1]!.rule, { pageRules, hasSource: true, underClass: false })[0]).toContain('schon ein Baustein „Klasse“');
    expect(ruleHints('k1', cls, { pageRules, hasSource: true, underClass: false })).toEqual(['Noch keine Rettungswürfe.']);
    expect(ruleHints('f', feat, { pageRules: [{ id: 'f', rule: feat }], hasSource: false, underClass: false })[0]).toContain('keine Klasse');
    expect(ruleHints('s', emptyRule('subclass'), { pageRules: [], hasSource: true, underClass: false })[0]).toContain('Unterseite');
    const dup = { ...feat, choices: [newChoice(() => 'same'), newChoice(() => 'same')] } as RuleBlock;
    expect(ruleHints('f', dup, { pageRules: [{ id: 'f', rule: dup }], hasSource: true, underClass: false })[0]).toContain('gleicher Kennung');
  });

  it('Fertigkeiten ohne Anzahl, Seite außerhalb der Freigabe, Baustein im Geheimnis, Name der Karte', () => {
    const cls = setSkillsChoice(setHeadProf(emptyRule('class'), 'save', ['str']), 0, ['athletics', 'history']);
    const ctx = { pageRules: [{ id: 'k', rule: cls }], hasSource: true, underClass: false };
    expect(cls.choices.find((c) => c.id === 'skills')?.count).toBe(0); // Chips ändern die Anzahl nie still
    expect(ruleHints('k', cls, ctx)).toEqual(['Fertigkeiten: Anzahl fehlt („wähle _ aus“) – sonst wählen Spieler keine.']);
    expect(ruleHints('k', setSkillsChoice(cls, 3, ['athletics', 'history']), ctx)).toEqual(['Fertigkeiten: wähle 3, aber nur 2 zur Wahl.']);
    const ok = setSkillsChoice(cls, 2, ['athletics', 'history']);
    expect(ruleHints('k', ok, { ...ctx, playerVisible: false })[0]).toContain('geht nicht zu den Spielern');
    expect(ruleHints('k', ok, { ...ctx, playerVisible: false, inSecret: true })).toEqual(['Dieser Baustein steht in einem Geheimnis – er geht nie zu den Spielern und zählt im Charakterbau nicht.']);
    const f = emptyRule('feature');
    const titles = featureCardTitles('Sturmrufer', [{ id: 'k', rule: cls }, { id: 'a', rule: f, title: 'Klassenmerkmale' }, { id: 'b', rule: f, title: 'Klassenmerkmale' }]);
    expect([...titles.values()]).toEqual(['Klassenmerkmale', 'Klassenmerkmale']);
    const hints = ruleHints('a', f, { pageRules: [], hasSource: true, underClass: false, cardTitle: 'Klassenmerkmale', sameTitle: true });
    expect(hints).toEqual(['Name der Karte im Charakterbau: „Klassenmerkmale“.', expect.stringContaining('heißt genauso')]);
    expect([...featureCardTitles('Funkenhand', [{ id: 'x', rule: f, title: 'egal' }]).values()]).toEqual(['Funkenhand']);
  });

  it('das Formular verliert nichts: Unbekanntes bleibt beim Ändern unter rest', () => {
    const raw = { ...sturmrufer, effects: [...sturmrufer.effects, { t: 'zukunft', x: 1 }] };
    const revived = reviveRuleBlock(raw)!;
    const changed = { ...setHeadProf(revived, 'save', ['str']), rest: revived.rest };
    expect(reviveRuleBlock(changed)?.rest).toEqual({ effects: [{ t: 'zukunft', x: 1 }] });
  });
});
