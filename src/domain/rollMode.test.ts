/** Wurfart (Vorteil, Nachteil, scheitert automatisch), kritische Treffer, Mengen mit „+5“/„−3“. */
import { describe, expect, it } from 'vitest';
import { CONDITION_TYPES } from './ruleBlocks';
import { coinChanges, CONDITION_ROLLS, parseAmount, rollMode, speedZeroReasons } from './sheet';
import { critDamage, parseDice, rollD20 } from './sheetPlay';

const seq = (...rolls: number[]) => {
  let i = 0;
  return () => (rolls[i++ % rolls.length]! - 1) / 20;
};

describe('rollMode', () => {
  it('Namen der Zustände wie im Regelbaustein', () => {
    for (const [k, c] of Object.entries(CONDITION_ROLLS)) expect(CONDITION_TYPES.find((x) => x.key === k)?.label, k).toBe(c.label);
  });

  it('Nachteil durch Zustände je Wurfart, mit Grund', () => {
    expect(rollMode({ kind: 'attack', active: ['poisoned'] })).toMatchObject({ way: 'disadvantage', disadvantage: ['Vergiftet'], suffix: ' (Nachteil)', hint: 'Nachteil: Vergiftet' });
    for (const c of ['blinded', 'frightened', 'prone', 'restrained', 'unconscious']) expect(rollMode({ kind: 'attack', active: [c] }).way, c).toBe('disadvantage');
    expect(rollMode({ kind: 'check', ability: 'int', active: ['frightened'] }).way).toBe('disadvantage');
    expect(rollMode({ kind: 'save', ability: 'dex', active: ['restrained'] }).way).toBe('disadvantage');
    expect(rollMode({ kind: 'save', ability: 'wis', active: ['restrained', 'poisoned'] }).way).toBe('normal');
    expect(rollMode({ kind: 'initiative', active: ['stunned'] }).way).toBe('disadvantage');
    expect(rollMode({ kind: 'death', active: ['poisoned', 'unconscious'] }).way).toBe('normal');
  });

  it('Vorteil und Nachteil heben sich auf, gleich wie viele', () => {
    const m = rollMode({ kind: 'attack', marks: [{ source: 'Hinterhalt' }], active: ['poisoned', 'prone'] });
    expect(m).toMatchObject({ way: 'normal', advantage: ['Hinterhalt'], disadvantage: ['Vergiftet', 'Liegend'], suffix: ' (Vorteil und Nachteil heben sich auf)' });
    expect(rollMode({ kind: 'attack', active: ['invisible'] }).way).toBe('advantage');
    expect(rollMode({ kind: 'attack', active: ['invisible', 'prone'] }).way).toBe('normal');
  });

  it('Bedingtes ändert den Wurf nicht, steht aber als Hinweis da', () => {
    const m = rollMode({ kind: 'attack', marks: [{ source: 'Pelz', note: 'im Schnee' }], active: ['grappled'] });
    expect(m.way).toBe('normal');
    expect(m.notes).toEqual(['Pelz: Vorteil (im Schnee)', 'Gepackt: Nachteil gegen alle außer dem Packenden']);
  });

  it('Gelähmt: Stärke- und Geschicklichkeitsrettungswürfe scheitern, auch mit Vorteil', () => {
    expect(rollMode({ kind: 'save', ability: 'str', active: ['paralyzed'], marks: [{ source: 'Runen' }] })).toMatchObject({ way: 'fail', fail: ['Gelähmt'], suffix: ' (scheitert automatisch)' });
    expect(rollMode({ kind: 'save', ability: 'con', active: ['paralyzed'] }).way).toBe('normal');
  });

  it('Rüstung: Heimlichkeit; ohne Übung jeder W20 mit Stärke oder Geschicklichkeit', () => {
    const penalties = [{ on: 'stealth' as const, source: 'Schuppenrock' }];
    expect(rollMode({ kind: 'check', ability: 'dex', skill: 'stealth', penalties }).way).toBe('disadvantage');
    expect(rollMode({ kind: 'check', ability: 'dex', skill: 'acrobatics', penalties }).way).toBe('normal');
    const untrained = [{ on: 'strDex' as const, source: 'Schuppenrock' }];
    expect(rollMode({ kind: 'initiative', penalties: untrained }).hint).toBe('Nachteil: Schuppenrock ohne Übung');
    expect(rollMode({ kind: 'attack', ability: 'str', penalties: untrained }).way).toBe('disadvantage');
    expect(rollMode({ kind: 'attack', ability: 'cha', penalties: untrained }).way).toBe('normal');
  });

  it('Bewegung 0; zwei Zustände mit Nachteil auf Angriffe', () => {
    expect(speedZeroReasons(['grappled', 'stunned', 'poisoned', 'restrained'])).toEqual(['Gepackt', 'Festgesetzt']);
    expect(rollMode({ kind: 'attack', active: ['poisoned', 'prone'] }).disadvantage).toEqual(['Vergiftet', 'Liegend']);
  });
});

describe('rollD20 und critDamage', () => {
  const plus5 = parseDice('+5')!;
  it('Vorteil der höhere, Nachteil der niedrigere, scheitert ohne Wurf', () => {
    expect(rollD20(plus5, 'advantage', seq(7, 14))).toMatchObject({ d20: 14, total: 19, text: 'W20+5 (Vorteil): 7 | 14 → 14 + 5 = 19' });
    expect(rollD20(plus5, 'disadvantage', seq(7, 14))).toMatchObject({ d20: 7, total: 12, text: 'W20+5 (Nachteil): 7 | 14 → 7 + 5 = 12' });
    expect(rollD20(plus5, 'fail', seq(20))).toMatchObject({ d20: null, crit: false, text: 'scheitert automatisch' });
  });
  it('kritisch liest den nackten W20, der Bereich ist einstellbar', () => {
    expect(rollD20(plus5, 'normal', seq(20))).toMatchObject({ crit: true, miss: false, text: 'W20+5: 20 + 5 = 25' });
    expect(rollD20(plus5, 'normal', seq(19)).crit).toBe(false);
    expect(rollD20(plus5, 'normal', seq(19), 19).crit).toBe(true);
    expect(rollD20(plus5, 'disadvantage', seq(20, 3)).crit).toBe(false);
    expect(rollD20(plus5, 'normal', seq(1)).miss).toBe(true);
  });
  it('doppelte Würfel, einfache Boni', () => {
    expect(critDamage('1W8+3')).toBe('2W8+3');
    expect(critDamage('2W6+1W4−1')).toBe('4W6+2W4−1');
    expect(critDamage('4')).toBe('4');
  });
});

describe('parseAmount', () => {
  it('Punkt als Tausendertrenner; mit heutigem Stand auch dazu und weg', () => {
    expect(parseAmount('1.000')).toBe(1000);
    expect(parseAmount('1.5')).toBeNull();
    expect(parseAmount('+5')).toBeNull();
    expect(parseAmount('+5', 12)).toBe(17);
    expect(parseAmount('−3', 12)).toBe(9);
    expect(parseAmount('-30', 12)).toBe(0);
    expect(parseAmount('12+5', 3)).toBe(17);
    expect(parseAmount('7', 12)).toBe(7);
    expect(parseAmount('+', 12)).toBeNull();
    expect(coinChanges('gp', '-2', 5)).toEqual({ 'st/gp': 3 });
    expect(coinChanges('gp', '-9', 5)).toEqual({ 'st/gp': null });
    expect(coinChanges('gp', '-2')).toEqual({});
  });
});
