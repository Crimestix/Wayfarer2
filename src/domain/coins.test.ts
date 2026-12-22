import { describe, expect, it } from 'vitest';
import { addCoins, purseChanges, purseText, purseValue, spendCoins, type Purse } from './coins';

const purse = (p: Partial<Purse>): Purse => ({ cp: 0, sp: 0, ep: 0, gp: 0, pp: 0, ...p });

describe('Münzen', () => {
  it('einnehmen', () => {
    const next = addCoins(purse({ gp: 18 }), purse({ gp: 5, sp: 3 }));
    expect(next).toEqual(purse({ gp: 23, sp: 3 }));
    expect(purseChanges(purse({ gp: 18 }), next)).toEqual({ 'st/gp': 23, 'st/sp': 3 });
  });

  it('ausgeben: erst dieselbe Sorte, sonst wechseln', () => {
    expect(spendCoins(purse({ gp: 18 }), purse({ gp: 3 }))).toEqual(purse({ gp: 15 }));
    expect(spendCoins(purse({ gp: 2 }), purse({ sp: 5 }))).toEqual(purse({ gp: 1, sp: 5 }));
    expect(spendCoins(purse({ sp: 12 }), purse({ gp: 1 }))).toEqual(purse({ sp: 2 }));
    expect(spendCoins(purse({ pp: 1 }), purse({ cp: 1 }))).toEqual(purse({ gp: 9, sp: 9, cp: 9 }));
  });

  it('reicht nicht: nichts; der Wert stimmt immer', () => {
    expect(spendCoins(purse({ gp: 1 }), purse({ gp: 2 }))).toBeNull();
    for (let i = 0; i < 300; i++) {
      const r = (n: number) => (i * 7919 * (n + 3)) % (n * 4 + 5);
      const have = purse({ cp: r(1), sp: r(2), ep: r(3), gp: r(4), pp: r(1) % 2 });
      const cost = purse({ cp: r(5), sp: r(6), gp: r(2) });
      const left = spendCoins(have, cost);
      if (purseValue(have) < purseValue(cost)) expect(left).toBeNull();
      else {
        expect(purseValue(left!)).toBe(purseValue(have) - purseValue(cost));
        expect(Math.min(...Object.values(left!))).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('auf null löscht', () => {
    expect(purseChanges(purse({ gp: 2 }), purse({}))).toEqual({ 'st/gp': null });
    expect(purseText(purse({ gp: 3, sp: 5 }))).toBe('3 GM, 5 SM');
  });
});
