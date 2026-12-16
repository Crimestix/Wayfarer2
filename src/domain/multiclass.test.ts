import { describe, expect, it } from 'vitest';
import type { Levels } from './levels';
import { casterShareOf, classCasting, MULTICLASS_SLOTS, multiclassCasterLevel, multiclassSlots, pactSlots, slotsAtCasterLevel } from './multiclass';
import { rulesLookup } from './rulesPackage';
import { DORNENPFAD, KLINGENWAECHTER, LEVEL_WORLD, PAKTBINDER, RUNENLESER } from './__fixtures__/rulesWorld';

const rules = rulesLookup(LEVEL_WORLD);
const lv = (id: string): Levels | null => rules.page(id)?.levels ?? null;
const third: Levels = {
  title: 'Drittel',
  first: 3,
  last: 20,
  columns: [1, 2, 3, 4].map((g) => ({ id: `srd521-c-slot-${g}`, name: `Zauberplätze ${g}. Grad`, type: 'number' as const })),
  rows: [{ level: 3, cells: { 'srd521-c-slot-1': 2 } }, { level: 19, cells: { 'srd521-c-slot-1': 4, 'srd521-c-slot-4': 1 } }],
};

describe('Klassenkombination: Zauberstufe und Plätze', () => {
  it('Tabelle für Klassenkombinationen: 20 Zeilen, Stufe 20 = 4,3,3,3,3,2,2,1,1', () => {
    expect(MULTICLASS_SLOTS).toHaveLength(20);
    expect(MULTICLASS_SLOTS[19]).toEqual([4, 3, 3, 3, 3, 2, 2, 1, 1]);
    expect(slotsAtCasterLevel(4)).toEqual([{ grade: 1, max: 4 }, { grade: 2, max: 3 }]);
    expect(slotsAtCasterLevel(0)).toEqual([]);
  });

  it('Anteil nach dem Stufen-Block', () => {
    expect(casterShareOf(lv(RUNENLESER))).toBe('full');
    expect(casterShareOf(lv(DORNENPFAD))).toBe('half');
    expect(casterShareOf(third)).toBe('third');
    expect(casterShareOf(lv(PAKTBINDER))).toBe('pact');
    expect(casterShareOf(lv(KLINGENWAECHTER))).toBe('none');
    expect(casterShareOf(null)).toBe('none');
  });

  it('Zauberstufe: voll + halb (aufgerundet) + Drittel (abgerundet), Pakt zählt nicht', () => {
    expect(multiclassCasterLevel([{ level: 3, share: 'full' }, { level: 2, share: 'half' }])).toBe(4);
    expect(multiclassCasterLevel([{ level: 3, share: 'half' }, { level: 4, share: 'third' }, { level: 5, share: 'pact' }])).toBe(3);
    expect(multiclassCasterLevel([{ level: 4, share: 'third' }])).toBe(1);
  });

  it('eine Zauberklasse: eigene Tabelle; zwei: feste Tabelle; Drittel nur mit Unterklasse', () => {
    const d3 = classCasting({ page: DORNENPFAD, level: 3 }, lv(DORNENPFAD));
    expect(multiclassSlots([d3])).toEqual({ casterLevel: 2, multi: false, slots: [{ grade: 1, max: 3 }] });
    const both = multiclassSlots([classCasting({ page: RUNENLESER, level: 3 }, lv(RUNENLESER)), classCasting({ page: DORNENPFAD, level: 2 }, lv(DORNENPFAD))]);
    expect(both).toEqual({ casterLevel: 4, multi: true, slots: [{ grade: 1, max: 4 }, { grade: 2, max: 3 }] });
    expect(classCasting({ page: KLINGENWAECHTER, level: 4 }, lv(KLINGENWAECHTER)).share).toBe('none');
    const knight = classCasting({ page: KLINGENWAECHTER, level: 4 }, lv(KLINGENWAECHTER), third);
    expect(knight.share).toBe('third');
    expect(multiclassSlots([knight, classCasting({ page: RUNENLESER, level: 3 }, lv(RUNENLESER))]).casterLevel).toBe(4);
  });

  it('Paktmagie getrennt', () => {
    const p = classCasting({ page: PAKTBINDER, level: 3 }, lv(PAKTBINDER));
    expect(pactSlots([p])).toEqual({ max: 2, level: 2 });
    expect(multiclassSlots([p]).slots).toEqual([]);
  });
});
