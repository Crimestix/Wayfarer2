// @vitest-environment jsdom
/**
 * Heilfenster im Bogen (gleich in Weltwerk und Spieler-App): „Auf mich anwenden“ heilt und verbraucht, „Anderes Ziel“
 * verbraucht nur; gewürfelte Heilung erst mit Ergebnis. Erfundene Figuren mit SRD-Klassen.
 */
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { B } from '../../domain/build';
import { mergeEntries, type CharEntries } from '../../domain/charDoc';
import { deriveCharacter, sheetDerived } from '../../domain/character';
import type { CharacterFieldSet } from '../../domain/playerProtocol';
import { buildRulesPackage, rulesLookup } from '../../domain/rulesPackage';
import { damageChanges, sheetModel, stampChanges, type CharChanges } from '../../domain/sheet';
import { sheetPlay } from '../../domain/sheetPlay';
import { SRD_CATEGORIES, srdPageId, type SrdStructure } from '../../domain/srdFormat';
import { planSrdImport, srdStatField, type SrdSnapshot } from '../../domain/srdImport';
import type { SheetCtx } from '../parts/types';
import { HealPanel } from './HealPanel';

const files = import.meta.glob('../../../content/srd-5.2.1/de/*.json', { eager: true, import: 'default' });
const byName = (name: string): unknown => files[`../../../content/srd-5.2.1/de/${name}.json`];
const structure = byName('structure') as SrdStructure;
const snapshot = Object.fromEntries(SRD_CATEGORIES.map((c) => [c, byName(c)])) as SrdSnapshot;
const SRD = rulesLookup(buildRulesPackage(planSrdImport(snapshot, structure, [], [], 1000).pages, { now: 0 }).index.pages);
const spec = structure.fieldSets.find((f) => f.id === 'srd-5.2.1:fieldset:character')!;
const SET: CharacterFieldSet = { title: spec.name, fields: spec.fields.map(srdStatField), layout: null };
const cls = (k: string) => srdPageId(`srd-5.2.1:classes:${k}`);

let t = 0;
const apply = (e: CharEntries, ...all: CharChanges[]): CharEntries => all.reduce((x, ch) => mergeEntries(x, stampChanges(ch, { at: ++t, n: 0, by: 'g' })).merged, e);
function hurtHero(c: string, n: number, damage: number): CharEntries {
  const ch: CharChanges = {};
  for (let i = 1; i <= n; i++) ch[B.level(i)] = { cls: cls(c), hp: i === 1 ? null : 6 };
  for (const [k, v] of Object.entries({ str: 16, dex: 12, con: 14, int: 10, wis: 12, cha: 14 })) ch[B.abilityBase(k as 'str')] = v;
  const e = apply({}, ch);
  const m = sheetModel(SET, e, sheetDerived(SET.fields, deriveCharacter(SRD, e), SRD));
  return apply(e, damageChanges(m.hp!, damage));
}
function ctx(e: CharEntries, commit: (c: CharChanges) => void): SheetCtx {
  const derived = sheetDerived(SET.fields, deriveCharacter(SRD, e), SRD);
  const m = sheetModel(SET, e, derived);
  return {
    m, play: sheetPlay({ model: m, entries: e, derived, rules: SRD }), fieldSet: SET, entries: e, derived, rules: SRD, readOnly: false,
    commit, setValue: () => {}, newId: () => 'x', open: () => {}, close: () => {}, roll: () => null, d20: () => null, attack: () => null, attackDamage: () => null, cast: () => {}, done: () => {}, endRun: () => {}, settle: (c) => c, ownMode: (mode) => mode, damage: () => {}, addItem: () => {}, unpack: () => {}, fresh: null, rand: () => 0.5,
  };
}

let root: Root | null = null;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});
const render = (s: SheetCtx, page: string, title: string) => {
  root = createRoot(host);
  act(() => root!.render(h(HealPanel, { s, req: { kind: 'heal', page, title } })));
};
const button = (text: string): HTMLButtonElement => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.includes(text));
  if (!b) throw new Error(`Knopf „${text}“ fehlt: ${[...document.querySelectorAll('button')].map((x) => x.textContent).join(' | ')}`);
  return b;
};

it('Handauflegen: Menge vorbelegt mit dem Fehlenden; auf mich heilt, anderes Ziel verbraucht nur', () => {
  const e = hurtHero('paladin', 20, 22);
  const got: CharChanges[] = [];
  const s = ctx(e, (c) => got.push(c));
  const path = s.play.combat.actions.find((a) => a.title === 'Handauflegen')!.uses!.path;
  render(s, cls('paladin/lay-on-hands'), 'Handauflegen');
  expect((document.querySelector('input[aria-label="Menge in TP"]') as HTMLInputElement).value).toBe('22');
  act(() => button('Auf mich anwenden').click());
  expect(got[0]?.[path]).toBe(22);
  expect(Object.keys(got[0] ?? {}).some((k) => k !== path)).toBe(true);
  act(() => root!.unmount());
  root = null;
  render(s, cls('paladin/lay-on-hands'), 'Handauflegen');
  act(() => button('Anderes Ziel').click());
  expect(got[1]).toEqual({ [path]: 22 });
});

it('Durchschnaufen: erst würfeln (1W10+3), dann auf mich anwenden', () => {
  const e = hurtHero('fighter', 3, 10);
  const got: CharChanges[] = [];
  const s = ctx(e, (c) => got.push(c));
  const path = s.play.combat.actions.find((a) => a.title === 'Durchschnaufen')!.uses!.path;
  render(s, cls('fighter/second-wind'), 'Durchschnaufen');
  expect(button('Auf mich anwenden').disabled).toBe(true);
  act(() => button('1W10+3 würfeln').click());
  // rand 0,5 → 6 + 3 = 9
  expect((document.querySelector('input[aria-label="Geheilte TP"]') as HTMLInputElement).value).toBe('9');
  act(() => button('Auf mich anwenden').click());
  expect(got[0]?.[path]).toBe(1);
  expect(Object.keys(got[0] ?? {}).length).toBe(2);
});

it('Unermüdlichkeit: temporäre TP würfeln und setzen, der höhere Wert gilt', () => {
  const e = hurtHero('ranger', 10, 5);
  const got: CharChanges[] = [];
  const s = ctx(e, (c) => got.push(c));
  const path = s.play.combat.actions.find((a) => a.page === cls('ranger/tireless'))!.uses!.path;
  render(s, cls('ranger/tireless'), 'Unermüdlichkeit');
  expect(document.body.textContent).toContain('der höhere Wert gilt');
  // Würfeln mit der Formel auf dem Knopf (1W8 + Weisheitsmodifikator).
  const roll = [...document.querySelectorAll('button')].find((b) => /würfeln$/.test(b.textContent ?? ''))!;
  act(() => roll.click());
  const value = Number((document.querySelector('input[aria-label="Temporäre TP"]') as HTMLInputElement).value);
  expect(value).toBeGreaterThan(0);
  act(() => button('Auf mich anwenden').click());
  expect(got[0]).toEqual({ [path]: 1, 'st/tempHp': value });
});
