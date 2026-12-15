import { expect, it } from 'vitest';
import type { DocNode } from '../domain/types';
import { BLOCK_INFO, filterSlash, SLASH_GROUPS, slashInsertPos, slashItems, slashSections } from './commands';

const items = slashItems(async () => 'bild');
const titles = (q: string) => filterSlash(items, q).map((i) => i.title);
const INTERACTIVE = ['Skala', 'Meter', 'Felder', 'Werte', 'Wertekasten', 'Stufen', 'Begegnung', 'Unterkunft', 'Frage', 'Einbetten'];

it('zeigt ohne Suchwort die interaktiven Bausteine zuerst', () => {
  expect(titles('')[0]).toBe('Skala');
  expect(titles('').slice(0, INTERACTIVE.length)).toEqual(INTERACTIVE);
  expect(items.filter((i) => i.group === 'interactive').every((i) => i.description)).toBe(true);
});

it('findet mit „interaktiv“ genau die interaktiven, mit „block“ sie zuerst', () => {
  expect(titles('interaktiv')).toEqual(INTERACTIVE);
  expect(titles('block').slice(0, INTERACTIVE.length).sort()).toEqual([...INTERACTIVE].sort());
});

it('findet Lebenspunkte, Spalten, Tavernen und Rätsel', () => {
  for (const q of ['hp', 'tp', 'leben', 'werte', 'statblock', 'attribute']) expect(titles(q)[0]).toBe('Werte');
  expect(titles('balken')[0]).toBe('Meter');
  expect(titles('spalte')[0]).toBe('Spalten');
  expect(titles('taverne')[0]).toBe('Unterkunft');
  expect(titles('rätsel')[0]).toBe('Frage');
  for (const q of ['stufen', 'level', 'übungsbonus']) expect(titles(q)[0]).toBe('Stufen');
});

it('behält die Kurzformen der Überschriften', () => {
  expect(titles('ü1')[0]).toBe('Überschrift 1');
  expect(titles('#')[0]).toBe('Überschrift 1');
  expect(titles('##')[0]).toBe('Überschrift 2');
});

it('zeigt Überschriften nur ohne Suchwort, in fester Reihenfolge', () => {
  expect(slashSections(filterSlash(items, 'x'), 'x')).toEqual([]);
  const sections = slashSections(items, '');
  expect(sections.map((s) => s.label)).toEqual(Object.values(SLASH_GROUPS));
  expect(sections[0]).toEqual({ group: 'interactive', label: 'Interaktiv', start: 0 });
  for (const s of sections) expect(items[s.start]?.group).toBe(s.group);
});

it('setzt „Block hinzufügen“ in den leeren Absatz am Ende oder legt einen an', () => {
  const p = (text?: string): DocNode => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });
  // <p>abc</p> = 5, danach ein neuer Absatz: Marke bei 6.
  expect(slashInsertPos({ type: 'doc', content: [p('abc')] }, 5)).toEqual({ pos: 6, needsParagraph: true });
  // <p>abc</p><p></p> = 7: Marke im leeren Absatz bei 6.
  expect(slashInsertPos({ type: 'doc', content: [p('abc'), p()] }, 7)).toEqual({ pos: 6, needsParagraph: false });
  expect(slashInsertPos({ type: 'doc', content: [p('abc'), { type: 'wwBlock' }] }, 6)).toEqual({ pos: 7, needsParagraph: true });
});

it('nennt Bausteine im Text und in der Seitenleiste gleich – ein Verzeichnis für beide', () => {
  for (const b of Object.values(BLOCK_INFO)) {
    const item = items.find((i) => i.title === b.label);
    expect(item?.description, b.label).toBe(b.note);
    expect(item?.icon).toBe(b.icon);
  }
});

it('legt die Unterkunft mit einem Befehl an – „Tabelle“ bleibt die leere Tabelle', () => {
  expect(items.filter((i) => i.title === 'Unterkunft')).toHaveLength(1);
  expect(titles('unterkunft')[0]).toBe('Unterkunft');
  expect(titles('tabelle')[0]).toBe('Tabelle');
});

it('findet Werte und Begegnung je nur einmal, beide unter „Interaktiv“', () => {
  for (const q of ['begegnung', 'kampf', 'gegner', 'hinterhalt']) expect(titles(q)[0]).toBe('Begegnung');
  expect(titles('monster').slice(0, 3).sort()).toEqual(['Begegnung', 'Werte', 'Wertekasten']);
  expect(titles('trefferpunkte').slice(0, 2).sort()).toEqual(['Begegnung', 'Werte']);
  expect(items.find((i) => i.title === 'Werte')?.group).toBe('interactive');
  expect(items.find((i) => i.title === 'Begegnung')?.group).toBe('interactive');
  // Felder und Meter melden sich für Werte nicht mehr doppelt.
  expect(titles('werte').includes('Felder')).toBe(false);
  expect(titles('tp').includes('Meter')).toBe(false);
});

it('legt einen Werte-Block mit den Daten des Editors an', () => {
  let made = 0;
  const own = slashItems(async () => 'bild', () => {
    made++;
    return { title: '', define: true, def: null, fields: [], values: {} };
  });
  expect(own.find((i) => i.title === 'Werte')).toBeDefined();
  expect(made).toBe(0);
});

it('findet den Wertekasten und legt ihn mit den ersten Abschnitten der Anordnung an', () => {
  for (const q of ['wertekasten', 'legendär', 'mythisch']) expect(titles(q)[0]).toBe('Wertekasten');
  expect(titles('statblock').slice(0, 2)).toEqual(['Werte', 'Wertekasten']);
  const item = items.find((i) => i.title === 'Wertekasten');
  expect(item?.group).toBe('interactive');
});
