import { DAMAGE_TYPES } from './ruleBlocks';
import { describe, expect, it } from 'vitest';
import { isCharPath } from './charDoc';
import type { HpState } from './sheet';
import { EMPTY_PLAY, longRestChanges, type SheetPlay } from './sheetPlay';
import {
  d20Expr,
  defenseGroups,
  derivedHpMax,
  exhaustionEffect,
  hitDieText,
  hpAdjustChanges,
  hpMaxInfo,
  hpMaxOverrideChanges,
  hpPreview,
  longRestPreview,
  numberOf,
  OWN_DEFENSES,
  ownDefensesChanges,
  parseSigned,
  proficiencyGroups,
  readRolls,
  saveNotesFor,
  shortRestPreview,
  shortRestPreviewHeal,
  speedLines,
} from './sheetTop';

const hp = (cur: number, max: number, temp = 0, rule?: number): HpState => {
  const s: HpState = { field: { id: 'hp', name: 'TP', type: 'pool' }, set: true, cur, max, temp };
  if (rule !== undefined) s.rule = rule;
  return s;
};

describe('sheetTop – Würfel und Zahlen', () => {
  it('liest Boni und baut W20-Ausdrücke, Erschöpfung zieht ab', () => {
    expect(numberOf('+3')).toBe(3);
    expect(numberOf('−1')).toBe(-1);
    expect(numberOf('')).toBeNull();
    expect(d20Expr('+3')).toBe('W20+3');
    expect(d20Expr('−1')).toBe('W20-1');
    expect(d20Expr('+2', 2)).toBe('W20');
    expect(d20Expr('+1', 4)).toBe('W20-3');
    expect(d20Expr('')).toBeNull();
  });

  it('liest Anpassungen mit Vorzeichen', () => {
    expect(parseSigned('+5')).toBe(5);
    expect(parseSigned('−3')).toBe(-3);
    expect(parseSigned('')).toBe(0);
    expect(parseSigned('x')).toBeNull();
  });
});

describe('sheetTop – Trefferpunkte', () => {
  it('Vorschau: Heilung bis höchstens, Schaden zuerst auf temporäre TP', () => {
    expect(hpPreview(hp(10, 20), 15)).toEqual({ heal: 20, damage: 0, temp: 0 });
    expect(hpPreview(hp(10, 20, 4), 6)).toEqual({ heal: 16, damage: 8, temp: 0 });
    expect(hpPreview(hp(10, 20, 8), 6)).toEqual({ heal: 16, damage: 10, temp: 2 });
  });

  it('Anpassung der höchsten TP steht in st/hpmaxmod und rechnet ab der geltenden Höchstzahl', () => {
    // Gespeichert 25 mit Anpassung +5: Grundwert 20, Regel 20.
    expect(hpMaxInfo({ ...hp(20, 25), base: 20, maxMod: 5 }, 20)).toEqual({ base: 20, rule: 20, adjust: 5 });
    // Eigene Höchstzahl (ausgewürfelt) geht vor der Regel: Grundwert 30, Regel 28.
    expect(hpMaxInfo({ ...hp(30, 30), base: 28, rule: 28 }, 28)).toEqual({ base: 30, rule: 28, adjust: 0 });
    expect(hpMaxInfo(hp(20, 20), null)).toEqual({ base: 20, rule: null, adjust: 0 });
    expect(hpAdjustChanges(hp(20, 20), 20, 5)).toEqual({ 'v/hp': { cur: 20, max: 25 }, 'st/hpmaxmod': 5 });
    // Niedrigere Höchst-TP kürzen die aktuellen.
    expect(hpAdjustChanges(hp(20, 20), 20, -4)).toEqual({ 'v/hp': { cur: 16, max: 16 }, 'st/hpmaxmod': -4 });
    expect(hpAdjustChanges({ ...hp(20, 25), base: 20, maxMod: 5 }, 20, 0)).toEqual({ 'v/hp': { cur: 20, max: 20 }, 'st/hpmaxmod': null });
    expect(hpMaxOverrideChanges({ ...hp(20, 25), base: 20, maxMod: 5 }, 30)).toEqual({ 'v/hp': { cur: 20, max: 30 }, 'st/hpmaxmod': null });
  });

  it('eigene Höchstzahl bleibt bei einer Anpassung erhalten (30 statt Regel 28)', () => {
    const own = { ...hp(30, 30), base: 28, rule: 28 };
    const { base } = hpMaxInfo(own, 28);
    const plus = hpAdjustChanges(own, base!, 5);
    expect(plus).toEqual({ 'v/hp': { cur: 30, max: 35 }, 'st/hpmaxmod': 5 });
    const adjusted = { ...hp(30, 35), base: 28, maxMod: 5 };
    const back = hpMaxInfo(adjusted, 28);
    expect(back.base).toBe(30);
    expect(hpAdjustChanges(adjusted, back.base!, 0)).toEqual({ 'v/hp': { cur: 30, max: 30 }, 'st/hpmaxmod': null });
  });

  it('höchste TP aus der Ableitung', () => {
    expect(derivedHpMax({ hp: { cur: 7, max: 22 } }, 'hp')).toBe(22);
    expect(derivedHpMax(undefined, 'hp')).toBeNull();
  });
});

describe('sheetTop – Bewegung, Übungen, Rettungswürfe', () => {
  it('Bewegungsarten aus dem Text, Gehen zuerst, Erschöpfung zieht ab', () => {
    expect(speedLines('9 m, Fliegen 9 m', [], 0)).toEqual([
      { label: 'Gehen', text: '9 m' },
      { label: 'Fliegen', text: '9 m' },
    ]);
    expect(speedLines('9 m', [{ mode: 'swim', label: 'Schwimmen', text: 'Schwimmen 6 m' }], 3)).toEqual([
      { label: 'Gehen', text: '6 m' },
      { label: 'Schwimmen', text: '6 m' },
    ]);
    expect(speedLines('', [], 0)).toEqual([]);
    // Das Komma in „13,5 m“ trennt keine Bewegungsarten.
    expect(speedLines('13,5 m', [], 0)).toEqual([{ label: 'Gehen', text: '13,5 m' }]);
    expect(speedLines('13,5 m, Klettern 7,5 m', [], 0)).toEqual([
      { label: 'Gehen', text: '13,5 m' },
      { label: 'Klettern', text: '7,5 m' },
    ]);
    expect(speedLines('13,5 m', [], 3)).toEqual([{ label: 'Gehen', text: '10,5 m' }]);
  });

  it('Übungen nach Art, Unbekanntes unter „Weitere“', () => {
    expect(proficiencyGroups('Rüstung: Leichte Rüstung, Schilde; Waffen: Einfache Waffen; Werkzeuge: Diebeswerkzeug', 'Gemeinsprache, Elfisch')).toEqual([
      { label: 'Rüstung', items: ['Leichte Rüstung', 'Schilde'] },
      { label: 'Waffen', items: ['Einfache Waffen'] },
      { label: 'Werkzeuge', items: ['Diebeswerkzeug'] },
      { label: 'Sprachen', items: ['Gemeinsprache', 'Elfisch'] },
    ]);
    expect(proficiencyGroups('Dudelsack', '')).toEqual([{ label: 'Weitere', items: ['Dudelsack'] }]);
  });

  it('Hinweise je Rettungswurf', () => {
    const notes = [
      { abilities: ['dex' as const], text: 'Vorteil gegen Wirkungen, die man sieht', source: 'Gefahrengespür' },
      { abilities: 'all' as const, text: '+3 auf alle', source: 'Aura' },
    ];
    expect(saveNotesFor(notes, 'dex').map((n) => n.source)).toEqual(['Gefahrengespür']);
    expect(saveNotesFor(notes, 'str')).toEqual([]);
    expect(saveNotesFor(notes, 'all').map((n) => n.source)).toEqual(['Aura']);
  });
});

describe('sheetTop – Verteidigungen und Zustände', () => {
  it('Verteidigungen nach Art mit Herkunft, eigene zuletzt', () => {
    const rows = [
      { kind: 'resistance' as const, key: 'fire' as const, label: 'Feuer', source: 'Sturmblut' },
      { kind: 'condition' as const, key: 'poisoned' as const, label: 'Vergiftet', source: 'Zwerg' },
    ];
    expect(defenseGroups(rows, [], 'Kälte (Ring), Blitz')).toEqual([
      { label: 'Resistenzen', items: [{ label: 'Feuer', source: 'Sturmblut' }] },
      { label: 'Zustandsimmunitäten', items: [{ label: 'Vergiftet', source: 'Zwerg' }] },
      { label: 'Eigene', items: [{ label: 'Kälte (Ring)', source: '' }, { label: 'Blitz', source: '' }] },
    ]);
    expect(defenseGroups([], ['Resistenz: Gift'], '')).toEqual([{ label: 'Aus dem Regelwerk', items: [{ label: 'Resistenz: Gift', source: '' }] }]);
  });

  it('fast alle Schadensarten aus einer Quelle stehen kurz da', () => {
    const rows = DAMAGE_TYPES.filter((t) => t.key !== 'force').map((t) => ({ kind: 'resistance' as const, key: t.key, label: t.label, source: 'Bann' }));
    const force = DAMAGE_TYPES.find((t) => t.key === 'force')!.label;
    expect(defenseGroups([...rows, { kind: 'resistance', key: 'fire', label: 'Feuer', source: 'Ring' }], [], '')).toEqual([
      { label: 'Resistenzen', items: [{ label: `alle Schadensarten außer ${force}`, source: 'Bann' }, { label: 'Feuer', source: 'Ring' }] },
    ]);
  });

  it('eigene Verteidigungen haben einen gültigen Pfad, leer löscht', () => {
    expect(isCharPath(OWN_DEFENSES)).toBe(true);
    expect(ownDefensesChanges('Feuer ')).toEqual({ [OWN_DEFENSES]: 'Feuer' });
    expect(ownDefensesChanges('  ')).toEqual({ [OWN_DEFENSES]: null });
  });

  it('Wirkung der Erschöpfung', () => {
    expect(exhaustionEffect(0)).toBe('Keine Erschöpfung.');
    expect(exhaustionEffect(2)).toBe('W20-Prüfungen −4 · Bewegung −3 m');
    expect(exhaustionEffect(6)).toBe('Stufe 6: Die Figur stirbt.');
  });
});

describe('sheetTop – Rasten', () => {
  const play: SheetPlay = {
    ...EMPTY_PLAY,
    conditions: { active: [], exhaustion: 2, d20Penalty: 4, speedPenalty: 3 },
    hitDice: [{ path: 'hd/k', label: 'W10', max: 3, used: 2, rest: 'long', classPage: 'k', die: 10 }],
    trackers: [
      { path: 'use/k/rage', label: 'Kampfrausch', max: 3, used: 2, rest: 'long', shortRegain: 1 },
      { path: 'use/k/surge', label: 'Tatendrang', max: 1, used: 1, rest: 'short' },
      { path: 'slot/1', label: '1. Grad', max: 2, used: 1, rest: 'long' },
      { path: 'hd/k', label: 'W10', max: 3, used: 2, rest: 'long' },
    ],
  };

  it('Würfe lesen und Heilung vorschauen', () => {
    expect(readRolls(['4', '', '11', 'x', '0'], 10)).toEqual([4]);
    expect(shortRestPreviewHeal([4, 1], 2, hp(5, 30))).toEqual({ heal: 9, to: 14 });
    expect(shortRestPreviewHeal([1], -3, null)).toEqual({ heal: 1, to: null });
    expect(hitDieText(10, 2)).toBe('W10+2');
    expect(hitDieText(8, -1)).toBe('W8−1');
  });

  it('Kurze Rast: was zurückkommt', () => {
    expect(shortRestPreview(play)).toEqual(['Kampfrausch: 1 zurück', 'Tatendrang: alle zurück']);
  });

  it('Lange Rast: Vorschau aus den Änderungen', () => {
    const entries = {
      'use/k/rage': { v: 2, s: { at: 1, n: 0, by: 'a' } },
      'use/k/surge': { v: 1, s: { at: 1, n: 0, by: 'a' } },
      'slot/1': { v: 1, s: { at: 1, n: 0, by: 'a' } },
      'hd/k': { v: 2, s: { at: 1, n: 0, by: 'a' } },
      'use/alt/x': { v: 1, s: { at: 1, n: 0, by: 'a' } },
      'st/exhaustion': { v: 2, s: { at: 1, n: 0, by: 'a' } },
      'st/tempHp': { v: 3, s: { at: 1, n: 0, by: 'a' } },
    };
    const h = hp(5, 30, 3);
    const changes = longRestChanges({ hp: h, play, entries });
    expect(longRestPreview(changes, h, play)).toEqual([
      'Trefferpunkte: 5 → 30',
      'Temporäre TP (3) enden',
      'Trefferwürfel zurück: 2 × W10',
      'Zauberplätze zurück: 1. Grad (1)',
      'Kampfrausch: 2 zurück',
      'Tatendrang: 1 zurück',
      '1 weiterer Zähler zurück',
      'Erschöpfung 2 → 1',
    ]);
  });
});
