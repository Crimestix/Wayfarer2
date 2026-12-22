import { describe, expect, it } from 'vitest';
import { P } from './charDoc';
import { hpStored } from './levelUp';
import { hpToRuleChanges } from './sheetTop';
import { EMPTY_PLAY, undoWithoutConcentration, type SheetPlay, type SpellEffectView } from './sheetPlay';
import type { ConditionKey } from './ruleBlocks';
import type { HpState } from './sheet';
import { checksAfterUndo, abilityRollMode, canCrit, concentrationCheck, concentrationCheckText, concentrationHeld, concentrationRollMode, effectRolls, initiativeRollMode, rollSign, rollText, saveRollMode, skillRollMode, timesDice } from './sheetRolls';

const play = (active: ConditionKey[] = [], more: Partial<SheetPlay> = {}): SheetPlay => ({ ...EMPTY_PLAY, conditions: { ...EMPTY_PLAY.conditions, active }, ...more });
const hp = (cur: number, temp = 0): HpState => ({ field: { id: 'hp', name: 'TP', type: 'pool' }, set: true, cur, max: 40, temp });
const conc = { id: 'z', title: 'Nebelband', page: 'z', ownId: null, duration: '1 Minute', long: false };

describe('sheetRolls – Wurfart und Zeichen', () => {
  it('Zustände und Rüstung geben Nachteil mit Grund', () => {
    expect(rollSign(skillRollMode(play(['poisoned']), { key: 'athletics' }))).toEqual({ text: 'N', cond: false, hint: 'Nachteil: Vergiftet' });
    expect(rollSign(skillRollMode(play([], { penalties: [{ on: 'stealth', source: 'Blechpanzer' }] }), { key: 'stealth' }))?.hint).toBe('Nachteil: Blechpanzer');
    expect(rollSign(skillRollMode(play([], { penalties: [{ on: 'stealth', source: 'Blechpanzer' }] }), { key: 'athletics' }))).toBeNull();
    expect(rollSign(skillRollMode(play([], { penalties: [{ on: 'strDex', source: 'Blechpanzer' }] }), { key: 'athletics' }))?.text).toBe('N');
    expect(rollSign(saveRollMode(play(['paralyzed']), { key: 'dex' }))?.text).toBe('✕');
    expect(rollSign(abilityRollMode(play(), { key: 'str' }))).toBeNull();
    expect(rollSign(initiativeRollMode(play(['stunned']), [{ source: 'Wachsinn' }]))?.text).toBe('V/N');
  });

  it('die Meldung nennt den Nachteil nur einmal', () => {
    const roll = { text: 'W20+7 (Nachteil): 9 | 14 → 9 + 7 = 16' };
    expect(rollText(roll, { hint: 'Nachteil: Vergiftet' })).toBe('W20+7: 9 | 14 → 9 + 7 = 16');
    expect(rollText(roll, undefined)).toBe(roll.text);
  });

  it('Bedingtes trägt einen Stern und ändert den Wurf nicht', () => {
    const m = saveRollMode(play(), { key: 'wis', saveAdv: [{ source: 'Sturkopf', note: 'gegen Furcht' }] });
    expect(m.way).toBe('normal');
    expect(rollSign(m)).toMatchObject({ text: 'V*', cond: true });
  });

  it('Konzentration: Vorteil nur dafür zählt hier, SG nach Schaden, bei 0 TP keiner', () => {
    expect(concentrationRollMode(play(), { key: 'con', saveAdv: [{ source: 'Kriegsruhe', note: 'um die Konzentration zu halten' }] }).way).toBe('advantage');
    const p = play([], { concentration: conc });
    expect(concentrationCheck(p, hp(30), 7)).toBe(10);
    expect(concentrationCheck(p, hp(30), 27)).toBe(13);
    expect(concentrationCheck(p, hp(10), 10)).toBeNull();
    expect(concentrationCheck(p, hp(10, 5), 12)).toBe(10);
    expect(concentrationCheck(play(), hp(30), 7)).toBeNull();
    expect(concentrationHeld({ way: 'normal', total: 10 }, 10)).toBe(true);
    expect(concentrationHeld({ way: 'fail', total: 0 }, 10)).toBe(false);
  });

  it('jeder Schaden behält seinen eigenen Rettungswurf', () => {
    expect(concentrationCheckText([])).toBe('');
    expect(concentrationCheckText([12])).toBe('Kon-Rettung SG 12');
    expect(concentrationCheckText([12, 10])).toBe('Kon-Rettung SG 12 (noch 1)');
  });

  it('Rückgängig stellt bei 0 TP oder kampfunfähig keine Konzentration her, den Rest schon', () => {
    const undo = { 'slot/3': null, [P.state('conc')]: { p: 'z' } };
    const calm = play().conditions;
    expect(undoWithoutConcentration(undo, { hp: hp(5), conditions: calm })).toEqual(undo);
    expect(undoWithoutConcentration(undo, { hp: hp(0), conditions: calm })).toEqual({ 'slot/3': null, [P.state('conc')]: null });
    expect(undoWithoutConcentration(undo, { hp: hp(5), conditions: play(['stunned']).conditions })[P.state('conc')]).toBeNull();
    expect(undoWithoutConcentration({ 'slot/3': null }, { hp: hp(0), conditions: calm })).toEqual({ 'slot/3': null });
  });
  it('„Rückgängig“ bringt mit der Konzentration ihre übrigen offenen Rettungswürfe zurück', () => {
    const conc = P.state('conc');
    expect(checksAfterUndo({ [conc]: 'segnen' }, null, [10, 14])).toEqual({ id: 'segnen', open: [10, 14] });
    expect(checksAfterUndo({ [conc]: 'segnen' }, 'schweben', [10])).toEqual({ id: 'segnen', open: [10] });
    // Nichts offen, keine Konzentration zurück (0 TP) oder sie besteht schon wieder: nichts merken.
    expect(checksAfterUndo({ [conc]: 'segnen' }, null, [])).toBeNull();
    expect(checksAfterUndo({ 'slot/3': null, [conc]: null }, null, [10])).toBeNull();
    expect(checksAfterUndo({ 'slot/3': null }, null, [10])).toBeNull();
    expect(checksAfterUndo({ [conc]: 'segnen' }, 'segnen', [10])).toBeNull();
  });
});

describe('sheetRolls – Wirkung zum Würfeln', () => {
  const row = (v: Partial<SpellEffectView>, toHit: string | null = null) => ({ level: 1, effect: 'x', toHit, views: { 1: { text: '', dice: '', type: '', more: [], ...v } } });

  it('Geschosse fallen zusammen, Strahlen mit Angriff zählen einzeln', () => {
    const shots = { count: 3, label: '3 Geschosse' };
    expect(effectRolls(row({ dice: '1W4+1', type: 'Energie', shots }), 1)).toEqual([{ text: '3W4+3', type: 'Energie · 3 Geschosse', expr: '3W4+3', note: '' }]);
    expect(effectRolls(row({ dice: '2W6', type: 'Feuer', shots: { count: 3, label: '3 Strahlen' } }, '+7'), 1)[0]).toMatchObject({ text: '2W6', type: 'Feuer je Strahl' });
    expect(timesDice('1W10-1', 2)).toBe('2W10−2');
  });

  it('weiterer Schaden ist ein eigener Wurf, eigene Zauber lesen den Text', () => {
    const r = effectRolls(row({ dice: '4W4', type: 'Säure', more: [{ dice: '2W4', type: 'Säure', note: 'am Ende des nächsten Zugs' }] }), 1);
    expect(r[1]).toEqual({ text: '2W4', type: 'Säure', expr: '2W4', note: 'am Ende des nächsten Zugs' });
    expect(effectRolls({ level: 1, effect: '3W6 Feuer', toHit: null }, 1)).toEqual([{ text: '3W6', type: 'Feuer', expr: '3W6', note: '' }]);
    expect(effectRolls({ level: 1, effect: '', toHit: null }, 1)).toEqual([]);
  });

  it('kritisch nur bei Angriffen und ihrem Zusatzschaden', () => {
    expect(canCrit({ toHit: '+5', damage: '1W8+3', kindLabel: 'Nahkampfwaffe' })).toBe(true);
    expect(canCrit({ toHit: null, rider: true, damage: '3W6', kindLabel: 'Zusätzlicher Schaden' })).toBe(true);
    expect(canCrit({ toHit: null, rider: true, damage: '2W10', kindLabel: 'Schaden' })).toBe(false);
    expect(canCrit({ toHit: null, damage: '2W6', kindLabel: 'Zaubertrick' })).toBe(false);
  });
});

describe('Trefferpunkte im Bau', () => {
  const field = { id: 'hp', name: 'TP', type: 'pool' as const };
  it('„Übernehmen“ setzt die Höchstzahl der Regel: voll bleibt voll, verletzt bleibt verletzt', () => {
    expect(hpToRuleChanges({ ...hp(40), rule: 52 })[P.value('hp')]).toMatchObject({ cur: 52, max: 52 });
    expect(hpToRuleChanges({ ...hp(12), rule: 52 })[P.value('hp')]).toMatchObject({ cur: 12, max: 52 });
    expect(hpToRuleChanges({ ...hp(30), rule: 20 })[P.value('hp')]).toMatchObject({ cur: 20, max: 20 });
    expect(hpToRuleChanges(hp(12))).toEqual({});
  });
  it('merkt den gespeicherten Vorrat für „Rückgängig“', () => {
    const at = { at: 1, n: 0, by: 'x' };
    expect(hpStored([field], { [P.value('hp')]: { v: { cur: 3, max: 9 }, s: at } })).toEqual({ [P.value('hp')]: { cur: 3, max: 9 } });
    expect(hpStored([field], {})).toEqual({ [P.value('hp')]: null });
    expect(hpStored([], {})).toEqual({});
  });
});
