import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { buildPasteContext, entryToPages } from './pastePages';
import { planPasteImport } from './pastePlan';
import type { PasteBlock, PasteEntry } from './pasteTypes';
import {
  chosenTarget, chosenTitle, joinInList, parseTargetKey, pasteCountText, pasteNearOf, pasteNoticeText, retypeInList, targetCandidates,
  chosenDuplicate, pasteTwins, subclassCount, targetChoices, targetForAllSubclasses, targetKey, willCreate,
} from './pasteView';
import type { Page, ShelfArea } from './types';

// Erfundene Mini-Kampagne und erfundene Einträge.

const P = (text: string): PasteBlock => ({ type: 'p', c: [{ text }] });
const page = (id: string, title: string, area: ShelfArea | null, extra: Partial<Page> = {}): Page => ({
  ...newPage({ id, parentId: null, order: 0, now: 1, title, area }),
  ...extra,
});
const entry = (key: string, kind: PasteEntry['kind'], title: string, blocks: PasteBlock[]): PasteEntry => ({
  key, kind, kindSure: 'sure', title, lang: 'de', blocks, intro: blocks, parts: [], parentName: null, hints: [],
});

const pages: Page[] = [
  page('grp-classes', 'Klassen', 'rules'),
  page('cls-a', 'Laternenhüter', 'rules', { parentId: 'grp-classes', aliases: ['Lanternkeeper'] }),
  page('sp-1', 'Funkenregen', 'spells'),
  page('w-1', 'Hafenstadt', null),
  page('tpl', 'Vorlage', null, { isTemplate: true }),
  page('gone', 'Alter Ort', 'rules', { deletedAt: 3 }),
];

function setsFor(list: PasteEntry[]) {
  let i = 0;
  const ctx = buildPasteContext(pages, () => `id${i++}`, 0);
  return list.map((e) => entryToPages(e, ctx));
}

describe('pasteNearOf', () => {
  it('nur Regelwerk, Zauber, Gegenstände', () => {
    expect(pasteNearOf(pages[1]!)).toEqual({ area: 'rules', parentId: 'cls-a' });
    expect(pasteNearOf(pages[2]!)).toEqual({ area: 'spells', parentId: 'sp-1' });
    expect(pasteNearOf(pages[3]!)).toBeNull();
    expect(pasteNearOf(pages[4]!)).toBeNull();
    expect(pasteNearOf(page('g', 'Held', 'party'))).toBeNull();
  });
});

describe('Ziel', () => {
  it('Schlüssel hin und zurück', () => {
    expect(parseTargetKey(targetKey({ area: 'rules', parentId: 'cls-a' }))).toEqual({ area: 'rules', parentId: 'cls-a' });
    expect(parseTargetKey(targetKey({ area: 'items', parentId: null }))).toEqual({ area: 'items', parentId: null });
    expect(parseTargetKey('world|x')).toBeNull();
  });

  it('eigene Wahl geht vor und steht in der Auswahl', () => {
    const [set] = setsFor([entry('e0', 'page', 'Notiz', [P('Etwas Text.')])]);
    if (!set) throw new Error('kein Entwurf');
    expect(chosenTarget(set, undefined, pages)).toBe(set.target);
    const own = { target: { area: 'rules' as const, parentId: 'cls-a' } };
    expect(chosenTarget(set, own, pages).label).toBe('Regelwerk › Klassen › Laternenhüter');
    const list = targetChoices(set, own, pages);
    expect(list[0]?.parentId).toBe('cls-a');
    expect(list.length).toBe(set.targetOptions.length + 1);
  });

  it('Andere Stelle: Bereiche oben, keine Welt, keine Vorlage, kein Papierkorb', () => {
    const all = targetCandidates(pages, '');
    expect(all.slice(0, 5).every((t) => t.parentId === null)).toBe(true);
    const ids = all.map((t) => t.parentId);
    expect(ids).toContain('cls-a');
    expect(ids).not.toContain('w-1');
    expect(ids).not.toContain('tpl');
    expect(ids).not.toContain('gone');
    // Suche auch im Zweitnamen
    expect(targetCandidates(pages, 'lantern').map((t) => t.parentId)).toEqual(['cls-a']);
  });
});

describe('Liste ändern', () => {
  const list = [entry('e0', 'page', 'Erster', [P('A.')]), entry('e1', 'page', 'Zweiter', [P('B.')])];

  it('Art umstellen lässt Titel, nimmt eigenes Ziel weg', () => {
    const r = retypeInList(list, { e0: { title: 'Neu', target: { area: 'items', parentId: null } } }, 'e0', 'spell');
    expect(r.entries[0]?.kind).toBe('spell');
    expect(r.entries[1]).toBe(list[1]);
    expect(r.choices['e0']).toEqual({ title: 'Neu' });
  });

  it('Zusammenlegen nimmt die Wahl des hinteren weg', () => {
    const r = joinInList(list, { e0: { title: 'Vorn' }, e1: { include: false } }, 1);
    expect(r.entries).toHaveLength(1);
    expect(r.choices).toEqual({ e0: { title: 'Vorn' } });
    expect(joinInList(list, {}, 0).entries).toHaveLength(2);
  });

  it('Zusammenlegen nach losem Text behält die Wahl des hinteren (er bleibt Grundlage)', () => {
    const loose = { ...entry('e0', 'page', 'Notizen', [P('Notizen.')]), hints: [{ code: 'loose-text' as const, text: 'lose' }] };
    const spell = entry('e1', 'spell', 'Funkenregen', [P('Funken.')]);
    const r = joinInList([loose, spell], { e0: { title: 'Vorn' }, e1: { title: 'Hinten' } }, 1);
    expect(r.entries.map((e) => [e.key, e.title, e.kind])).toEqual([['e1', 'Funkenregen', 'spell']]);
    expect(r.choices).toEqual({ e1: { title: 'Hinten' } });
  });
});

describe('Anlegen', () => {
  it('Titel, Häkchen, Doppel', () => {
    const [a, dup] = setsFor([entry('e0', 'page', 'Notiz', [P('x')]), entry('e1', 'spell', 'Funkenregen', [P('2nd-level evocation'), P('Funken.')])]);
    if (!a || !dup) throw new Error('kein Entwurf');
    expect(chosenTitle(a, { title: '  ' })).toBe('Notiz');
    expect(chosenTitle(a, { title: 'Eigen' })).toBe('Eigen');
    expect(willCreate(a, undefined, pages)).toBe(true);
    expect(willCreate(a, { include: false }, pages)).toBe(false);
    const d = { ...dup, duplicate: { pageId: 'sp-1', title: 'Funkenregen', where: 'Zauber' } };
    expect(willCreate(d, undefined, pages)).toBe(false);
    expect(willCreate(d, { onDuplicate: 'new' }, pages)).toBe(true);
    expect(willCreate(d, { onDuplicate: 'new', include: false }, pages)).toBe(false);
  });

  it('Zählung und Meldung', () => {
    const sets = setsFor([entry('e0', 'page', 'Notiz', [P('x')]), entry('e1', 'page', 'Zweite', [P('y')])]);
    const plan = planPasteImport(sets, { e1: { include: false } }, pages, 5);
    expect(pasteCountText(plan)).toBe('1 Seite · 1 übersprungen');
    const none = planPasteImport(sets, { e0: { include: false }, e1: { include: false } }, pages, 5);
    expect(pasteCountText(none)).toBe('Nichts anzulegen · 2 übersprungen');
    const inRules = planPasteImport(sets, { e0: { target: { area: 'rules', parentId: null } }, e1: { include: false } }, pages, 5);
    expect(inRules.touchesRelease).toBe(true);
    expect(pasteNoticeText(inRules, true)).toEqual({ text: '1 Seite angelegt, 1 übersprungen. Regelwerk neu freigeben, damit die Spieler den neuen Stand sehen.', release: true });
    expect(pasteNoticeText(inRules, false).release).toBe(false);
    const inParty = planPasteImport(sets, { e0: { target: { area: 'party', parentId: null } }, e1: { include: false } }, pages, 5);
    expect(pasteNoticeText(inParty, true).release).toBe(false);
  });
});

describe('Doppel nach eigener Wahl', () => {
  it('umbenannt → kein Doppel mehr, wird angelegt; anderer Titel, der eins ergibt → Doppel', () => {
    const [note, dup] = setsFor([entry('e0', 'page', 'Notiz', [P('x')]), entry('e1', 'spell', 'Funkenregen', [P('2nd-level evocation'), P('Funken.')])]);
    if (!note || !dup) throw new Error('kein Entwurf');
    expect(dup.duplicate).not.toBeNull();
    expect(chosenDuplicate(dup, { title: 'Funkenregen (Variante)' }, pages)).toBeNull();
    expect(willCreate(dup, { title: 'Funkenregen (Variante)' }, pages)).toBe(true);
    const plan = planPasteImport([dup], { e1: { title: 'Funkenregen (Variante)' } }, pages, 1);
    expect(plan.pages.map((p) => p.title)).toEqual(['Funkenregen (Variante)']);
    expect(plan.skipped).toEqual([]);
    // Eigener Titel, der ein Doppel ergibt, im gewählten Bereich.
    const hit = chosenDuplicate(note, { title: 'funkenregen', target: { area: 'spells', parentId: null } }, pages);
    expect(hit?.pageId).toBe('sp-1');
    expect(willCreate(note, { title: 'funkenregen', target: { area: 'spells', parentId: null } }, pages)).toBe(false);
  });

  it('gleicher Titel zweimal im selben Einfügen → Hinweis beim zweiten', () => {
    const sets = setsFor([entry('e0', 'page', 'Notiz', [P('x')]), entry('e1', 'page', 'Notiz', [P('y')]), entry('e2', 'page', 'Andere', [P('z')])]);
    expect(pasteTwins(sets, {}, pages)).toEqual({ e1: 'Notiz' });
    expect(pasteTwins(sets, { e1: { title: 'Notiz 2' } }, pages)).toEqual({});
    expect(pasteTwins(sets, { e0: { include: false } }, pages)).toEqual({});
  });
});

describe('Für alle Unterklassen übernehmen', () => {
  it('das gültige Ziel des einen Eintrags wird die Wahl aller Unterklassen; andere Wahlen bleiben', () => {
    const sub = (key: string, title: string): PasteEntry => ({ ...entry(key, 'subclass', title, [P('x')]), parentName: 'Lanternkeeper' });
    const sets = setsFor([sub('e0', 'Glaswacht'), sub('e1', 'Rußwacht'), entry('e2', 'spell', 'Funke', [P('y')])]);
    expect(subclassCount(sets)).toBe(2);
    const own = { e0: { target: { area: 'rules' as const, parentId: 'grp-classes' } }, e1: { title: 'Eigener Titel' } };
    const next = targetForAllSubclasses(sets, own, 'e0', pages);
    expect(next['e1']).toEqual({ title: 'Eigener Titel', target: { area: 'rules', parentId: 'grp-classes' } });
    expect(next['e2']).toBeUndefined();
    expect(chosenTarget(sets[1]!, next['e1'], pages).label).toBe('Regelwerk › Klassen');
  });
});
