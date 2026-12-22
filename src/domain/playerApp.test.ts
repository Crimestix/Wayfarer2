/** Kleine Bausteine der Spieler-App: Figuren weglegen, Entwurf und Rückgängig, Aufstiegsknopf, Nachschlagen. */
import { describe, expect, it } from 'vitest';
import { FULL_WORLD, STURMRUFER, WAECHTER } from './__fixtures__/rulesWorld';
import { B } from './build';
import { fillSpread, spreadStart, switchClassChanges, switchLossText } from './buildWizard';
import { isCharPath, mergeEntries, P, type CharEntries } from './charDoc';
import { equipChanges } from './character';
import { mergeDraft, revertChanges, withChanges } from './entryDraft';
import { archiveChanges, ARCHIVED, newFigureBlock, shownFigure, splitFigures } from './figures';
import { jumpOpen, levelUpButton, splitHpHints } from './levelUpButton';
import { longListPicks, searchRules } from './ruleSearch';
import { rulesLookup } from './rulesPackage';
import { stampChanges, type CharChanges } from './sheet';

let t = 0;
const apply = (e: CharEntries, c: CharChanges): CharEntries => mergeEntries(e, stampChanges(c, { at: ++t, n: 0, by: 'g1' })).merged;
const values = (e: CharEntries) => Object.fromEntries(Object.entries(e).flatMap(([k, x]) => (x.v === null ? [] : [[k, x.v]])));
const rules = rulesLookup(FULL_WORLD);
const levels = (n: number, hp: number | null = 4): CharChanges => Object.fromEntries(Array.from({ length: n }, (_, i) => [B.level(i + 1), { cls: STURMRUFER, hp: i ? hp : null }]));

describe('Figuren', () => {
  it('weglegen ist nur ein Eintrag, zurückholen löscht ihn', () => {
    expect(isCharPath(ARCHIVED)).toBe(true);
    const a = { id: 'a', e: apply({}, { [P.name]: 'Eins' }) };
    const b = { id: 'b', e: apply(a.e, archiveChanges(true)) };
    expect(splitFigures([a, b])).toEqual({ active: [a], away: [b] });
    expect(splitFigures([{ ...b, e: apply(b.e, archiveChanges(false)) }]).away).toEqual([]);
    expect(newFigureBlock(3)).toBeNull();
    expect(newFigureBlock(4)).toContain('weggelegte zählen mit');
  });
});

describe('Entwurf und Rückgängig', () => {
  it('Entwurf: nur Abweichungen vom gespeicherten Stand', () => {
    const e = apply({}, levels(2));
    const six = { cls: STURMRUFER, hp: null };
    const d = mergeDraft(e, {}, { [B.level(3)]: six, [B.level(4)]: six });
    expect(Object.keys(withChanges(e, d))).toContain(B.level(4));
    expect(mergeDraft(e, d, { [B.level(4)]: null })).toEqual({ [B.level(3)]: six });
    expect(mergeDraft(e, d, { [B.level(3)]: null, [B.level(4)]: null })).toEqual({});
  });

  it('Klassenwechsel: sagt, was wegfällt, und lässt sich ganz zurücknehmen', () => {
    let e = apply({}, levels(5));
    const pick = rules.page(STURMRUFER)!.rules.flatMap((r) => (r.rule.variant === 'class' ? r.rule.equipment : []))[0]!;
    e = apply(e, equipChanges(rules, e, STURMRUFER, pick.id));
    const c = switchClassChanges(rules, e, WAECHTER);
    expect(switchLossText(e, c)).toMatch(/^4 TP-Würfe und \d+ (Gegenstand|Gegenstände) der Startausrüstung sind weggefallen\. Würfle die TP und wähle die Ausrüstung neu\.$/);
    expect(values(apply(apply(e, c), revertChanges(e, c)))).toEqual(values(e));
    const fresh = apply({}, levels(1));
    expect(switchLossText(fresh, switchClassChanges(rules, fresh, WAECHTER))).toBe('');
  });
});

describe('Knopf für den Aufstieg', () => {
  it('nennt, was ansteht', () => {
    expect(levelUpButton({}, null)).toBeNull();
    const e = apply({}, levels(5));
    expect(levelUpButton(e, null)).toMatchObject({ to: 6, text: 'Aufstieg auf Stufe 6' });
    expect(levelUpButton(e, 4)).toMatchObject({ to: 5, text: 'Aufstieg auf Stufe 5 fortsetzen' });
    expect(jumpOpen(e, 5)).toBe(false);
    expect(levelUpButton(apply({}, levels(2, null)), null)).toMatchObject({ to: 2, text: 'TP für Stufe 2 würfeln' });
    expect(levelUpButton(apply({}, levels(3, null)), null)?.text).toBe('TP für 2 Stufen würfeln');
    expect(levelUpButton(apply({}, levels(20)), null)).toBeNull();
  });

  it('fehlende Würfe stehen bei den TP', () => {
    expect(splitHpHints(['Stufe 2: TP-Wurf fehlt.', 'Anderes'])).toEqual({ hp: 'Der TP-Wurf für Stufe 2 fehlt noch.', rest: ['Anderes'] });
    expect(splitHpHints(['Stufe 2: TP-Wurf fehlt.', 'Stufe 3: TP-Wurf fehlt.']).hp).toBe('Die TP-Würfe für die Stufen 2 und 3 fehlen noch.');
    expect(splitHpHints([]).hp).toBeNull();
  });
});

describe('Nachschlagen', () => {
  const p = (id: string, title: string, aliases: string[] = [], chunk: number | undefined = 0) => ({ id, title, aliases, icon: '', parentId: null, order: 0, area: 'rules' as const, kindIds: [], rules: [], levels: null, ...(chunk === undefined ? {} : { chunk }) });
  const book = rulesLookup([p('a', 'Ausweichen', ['Dodge']), p('b', 'Reaktionsschnelles Ausweichen'), { ...p('c', 'Sammlung Ausweichen'), chunk: undefined }]);
  it('deutsch und englisch, Genaues zuerst, keine leeren Seiten', () => {
    expect(searchRules(book, 'ausweichen').map((h) => h.page.id)).toEqual(['a', 'b']);
    expect(searchRules(book, 'dodge')).toMatchObject([{ page: { id: 'a' }, alias: 'Dodge', kind: 'Regel' }]);
    expect(searchRules(book, 'a')).toEqual([]);
  });
});

describe('Kleine Erleichterungen', () => {
  it('+1 / +1 / +1 bei genau drei Attributen steht fest', () => {
    const three = ['str', 'dex', 'con'] as const;
    expect(fillSpread('1-1-1', [null, null, null], three)).toEqual(['str', 'dex', 'con']);
    expect(fillSpread('2-1', ['str', null], three)).toEqual(['str', null]);
    expect(fillSpread('1-1-1', ['str', null, null], [...three, 'int'])).toEqual(['str', null, null]);
    expect(spreadStart([], null, three).spread).toBe('2-1');
    expect(spreadStart([], '1-1-1', three).spread).toBe('1-1-1');
    expect(spreadStart(['str', 'dex', 'con'], null, three)).toEqual({ spread: '1-1-1', slots: ['str', 'dex', 'con'] });
  });

  it('lange Listen: nur das Gewählte', () => {
    const options = Array.from({ length: 6 }, (_, i) => ({ id: `o${i}`, label: `Gabe ${i}`, effects: [] }));
    const base = rules.page(STURMRUFER)!;
    const page = { ...base, rules: [{ id: 'r', rule: { ...base.rules[0]!.rule, choices: [{ id: 'g', label: 'Gaben', count: 2, from: { from: 'list' as const, options } }] } }] };
    expect(longListPicks(page, [{ label: 'Gaben', picked: ['Gabe 2', 'Anderes'] }])).toEqual(['Gabe 2']);
    expect(longListPicks(undefined, [{ label: 'Gaben', picked: ['Gabe 2'] }])).toEqual([]);
  });
});

describe('gezeigte Figur', () => {
  it('ohne Wahl immer dieselbe, egal in welcher Reihenfolge die Figuren kommen; die gewählte geht vor', () => {
    const a = { id: 'a', e: {} };
    const b = { id: 'b', e: {} };
    const away = { id: '0', e: { [ARCHIVED]: { v: true, s: { at: 1, n: 0, by: 'x' } } } };
    expect(shownFigure([b, away, a], null)).toBe(a);
    expect(shownFigure([a, b, away], null)).toBe(a);
    expect(shownFigure([a, b], 'b')).toBe(b);
    expect(shownFigure([a, b, away], '0')).toBe(a);
    expect(shownFigure([away], null)).toBeNull();
  });
});
