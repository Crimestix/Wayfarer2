import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { buildPasteContext, entryToPages } from './pastePages';
import { pasteResultText, planPasteImport, undoPasteImport } from './pastePlan';
import type { PasteBlock, PasteDraftSet, PasteEntry, PastePart, PastePlan } from './pasteTypes';
import type { Page, ShelfArea } from './types';

const P = (text: string): PasteBlock => ({ type: 'p', c: [{ text }] });
const part = (name: string, level: number, text: string): PastePart => ({ name, level, style: 'heading', blocks: [P(text)] });
function entry(e: Partial<PasteEntry> & Pick<PasteEntry, 'kind' | 'title' | 'key'>): PasteEntry {
  const intro = e.intro ?? [];
  const parts = e.parts ?? [];
  return { kindSure: 'sure', lang: 'en', parentName: null, hints: [], blocks: e.blocks ?? [...intro, ...parts.flatMap((p) => p.blocks)], ...e, intro, parts };
}
const page = (id: string, title: string, area: ShelfArea | null, extra: Partial<Page> = {}): Page => ({
  ...newPage({ id, parentId: null, order: 0, now: 1, title, area, ...(extra.isTemplate ? { isTemplate: true } : {}) }),
  ...extra,
});

/** Erfundene Mini-Kampagne. */
function campaign(): Page[] {
  return [
    page('srd521-template-spell', 'Zauber', null, { isTemplate: true }),
    page('srd521-template-subclass', 'Unterklasse', null, { isTemplate: true, deletedAt: 4 }),
    page('srd521-group-classes', 'Klassen', 'rules', { order: 3 }),
    page('cls-barbar', 'Barbar', 'rules', { parentId: 'srd521-group-classes', aliases: ['Barbarian'], order: 0 }),
    page('sub-old', 'Pfad des Sturms', 'rules', { parentId: 'cls-barbar', order: 2 }),
    page('sub-gone', 'Pfad im Papierkorb', 'rules', { parentId: 'cls-barbar', order: 9, deletedAt: 3 }),
    page('grp-2', '2. Grad', 'spells', { order: 0 }),
    page('sp-a', 'Erster Zauber', 'spells', { parentId: 'grp-2', order: 4 }),
    page('srd521-group-spells-0', 'Zaubertricks', 'spells', { order: 1 }),
    page('sp-thistle', 'Thistle Spark', 'spells', { parentId: 'srd521-group-spells-0' }),
    page('trash-target', 'Alter Ort', 'rules', { deletedAt: 2 }),
    page('w-top', 'Hafenstadt', 'party', { order: 7 }),
  ];
}

const SPELL = entry({
  key: 'e-spell',
  kind: 'spell',
  title: 'Lantern of Quiet Paths',
  blocks: [P('Level 2 Divination (Wizard)'), P('A pale lantern floats beside you.')],
});
const THISTLE = entry({ key: 'e-thistle', kind: 'spell', title: 'Thistle Spark', blocks: [P('Evocation Cantrip (Druid)'), P('Green sparks.')] });
const SUBCLASS = entry({
  key: 'e-sub',
  kind: 'subclass',
  title: 'Path of the Ember Heart',
  parentName: 'Barbarian',
  intro: [P('Barbarian Subclass')],
  parts: [
    part('Kindled Fury', 3, 'You can do this once per Long Rest.'),
    part('Ashen Tongue', 3, 'You gain proficiency in the Intimidation skill.'),
    part('Hearthward', 6, 'You have Resistance to Cold damage.'),
    part('Smoke Stride', 10, 'Your Speed increases by 10 feet.'),
    part('Heart of the Pyre', 14, 'As a Bonus Action, you flare the coal.'),
  ],
});
const LORE = entry({ key: 'e-lore', kind: 'page', title: 'Die Brückenwächter', lang: 'de', blocks: [P('Sie bewachen die Brücke.')] });

function setsFor(pages: Page[], entries: PasteEntry[], near?: { area: ShelfArea; parentId: string | null }): PasteDraftSet[] {
  let n = 0;
  const ctx = buildPasteContext(pages, () => `new-${++n}`, 50, near);
  return entries.map((e) => entryToPages(e, ctx));
}

// ---------------------------------------------------------------- B21

describe('planPasteImport (B21)', () => {
  it('nur neue Seiten, oberste hinter den Geschwistern, Unterseiten unter ihrem Entwurf', () => {
    const pages = campaign();
    const before = JSON.stringify(pages);
    const sets = setsFor(pages, [SPELL, SUBCLASS]);
    const plan = planPasteImport(sets, {}, pages, 777);
    const ids = new Set(pages.map((p) => p.id));
    expect(plan.pages.every((p) => !ids.has(p.id))).toBe(true);
    expect(plan.created).toEqual(plan.pages.map((p) => p.id));
    expect(plan.pages.length).toBe(7);
    const spell = plan.pages.find((p) => p.title === 'Lantern of Quiet Paths')!;
    expect(spell).toMatchObject({ parentId: 'grp-2', area: 'spells', createdAt: 777, updatedAt: 777, deletedAt: null, isTemplate: false, story: false });
    expect(spell.order).toBeGreaterThan(4);
    expect(spell.kindIds).toEqual(['srd521-template-spell']);
    expect(spell.origin).toBeUndefined();
    const sub = plan.pages.find((p) => p.title === 'Path of the Ember Heart')!;
    expect(sub.parentId).toBe('cls-barbar');
    // Hinter „Pfad des Sturms“ (2); die Seite im Papierkorb (9) zählt nicht.
    expect(sub.order).toBeGreaterThan(2);
    expect(sub.order).toBeLessThan(9);
    // Vorlage „Unterklasse“ liegt im Papierkorb → keine Art.
    expect(sub.kindIds).toEqual([]);
    const feats = plan.pages.filter((p) => p.parentId === sub.id);
    expect(feats.map((p) => p.title)).toEqual(['Kindled Fury', 'Ashen Tongue', 'Hearthward', 'Smoke Stride', 'Heart of the Pyre']);
    expect(new Set(plan.pages.filter((p) => p.id !== spell.id).map((p) => p.area))).toEqual(new Set(['rules']));
    expect(plan.counts).toMatchObject({ spell: 1, subclass: 1, class: 0, page: 0 });
    expect(plan.skipped).toEqual([]);
    expect(plan.touchesRelease).toBe(true);
    // Die Entwürfe und die Kampagne bleiben, wie sie waren.
    expect(JSON.stringify(pages)).toBe(before);
    plan.pages[0]!.content.content?.push({ type: 'paragraph' });
    expect(sets[0]!.drafts[0]!.content).not.toBe(plan.pages[0]!.content);
  });

  it('zwei Einträge an dieselbe Stelle: fortlaufende Ordnung', () => {
    const pages = campaign();
    const other = { ...SPELL, key: 'e-spell-2', title: 'Second Lantern' };
    const plan = planPasteImport(setsFor(pages, [SPELL, other]), {}, pages, 1);
    const [a, b] = plan.pages;
    expect(a!.parentId).toBe(b!.parentId);
    expect(b!.order).toBeGreaterThan(a!.order);
  });

  it('Doppel ohne Wahl übersprungen, mit „neu“ angelegt; abgewählt übersprungen; eigener Titel', () => {
    const pages = campaign();
    const sets = setsFor(pages, [THISTLE, SPELL, LORE]);
    expect(sets[0]!.duplicate).not.toBeNull();
    const skip = planPasteImport(sets, { 'e-lore': { include: false } }, pages, 1);
    expect(skip.skipped).toEqual(['e-thistle', 'e-lore']);
    expect(skip.pages.map((p) => p.title)).toEqual(['Lantern of Quiet Paths']);
    const make = planPasteImport(sets, { 'e-thistle': { onDuplicate: 'new', title: '  Distelfunke ' } }, pages, 1);
    expect(make.skipped).toEqual([]);
    expect(make.pages.map((p) => p.title)).toEqual(['Distelfunke', 'Lantern of Quiet Paths', 'Die Brückenwächter']);
    expect(make.counts).toMatchObject({ spell: 2, page: 1 });
    const blank = planPasteImport(sets, { 'e-spell': { title: '   ' } }, pages, 1);
    expect(blank.pages.find((p) => p.id === sets[1]!.drafts[0]!.id)?.title).toBe('Lantern of Quiet Paths');
  });

  it('Ziel im Papierkorb, unbekannt oder in einem anderen Bereich → oben im Bereich', () => {
    const pages = campaign();
    const sets = setsFor(pages, [LORE]);
    const trash = planPasteImport(sets, { 'e-lore': { target: { area: 'rules', parentId: 'trash-target' } } }, pages, 1);
    expect(trash.pages[0]).toMatchObject({ area: 'rules', parentId: null });
    const unknown = planPasteImport(sets, { 'e-lore': { target: { area: 'rules', parentId: 'gibt-es-nicht' } } }, pages, 1);
    expect(unknown.pages[0]!.parentId).toBeNull();
    const wrongArea = planPasteImport(sets, { 'e-lore': { target: { area: 'rules', parentId: 'w-top' } } }, pages, 1);
    expect(wrongArea.pages[0]!.parentId).toBeNull();
    const world = planPasteImport(sets, { 'e-lore': { target: { area: 'party', parentId: null } } }, pages, 1);
    expect(world.pages[0]).toMatchObject({ area: 'party', parentId: null });
    expect(world.pages[0]!.order).toBeGreaterThan(7);
    expect(world.touchesRelease).toBe(false);
  });

  it('nie eine vorhandene Kennung überschreiben', () => {
    const pages = campaign();
    const sets = setsFor(pages, [LORE]);
    const clash = [...pages, page(sets[0]!.drafts[0]!.id, 'Schon da', null)];
    const plan = planPasteImport(sets, {}, clash, 1);
    expect(plan.pages).toEqual([]);
    expect(plan.skipped).toEqual(['e-lore']);
    expect(pasteResultText(plan)).toBe('nichts angelegt, 1 übersprungen');
  });
});

// ---------------------------------------------------------------- B22

describe('undoPasteImport (B22)', () => {
  it('alle angelegten in den Papierkorb, deletedRoot nur an den obersten; zweimal → leer; fremde Seiten unberührt', () => {
    const pages = campaign();
    const plan = planPasteImport(setsFor(pages, [SPELL, SUBCLASS]), {}, pages, 10);
    const all = new Map([...pages, ...plan.pages].map((p) => [p.id, p]));
    const undone = undoPasteImport([...plan.created, 'cls-barbar-fremd'], (id) => all.get(id), 20);
    expect(undone.length).toBe(plan.created.length);
    expect(undone.every((p) => p.deletedAt === 20 && p.updatedAt === 20)).toBe(true);
    const roots = undone.filter((p) => p.deletedRoot).map((p) => p.title).sort();
    expect(roots).toEqual(['Lantern of Quiet Paths', 'Path of the Ember Heart']);
    expect(undone.some((p) => pages.some((q) => q.id === p.id))).toBe(false);
    for (const p of undone) all.set(p.id, p);
    expect(undoPasteImport(plan.created, (id) => all.get(id), 30)).toEqual([]);
  });
  it('schon einzeln gelöschtes Merkmal bleibt, wie es ist', () => {
    const pages = campaign();
    const plan = planPasteImport(setsFor(pages, [SUBCLASS]), {}, pages, 10);
    const all = new Map(plan.pages.map((p) => [p.id, p]));
    const one = plan.pages[2]!;
    all.set(one.id, { ...one, deletedAt: 15, deletedRoot: true });
    const undone = undoPasteImport(plan.created, (id) => all.get(id), 20);
    expect(undone.map((p) => p.id)).not.toContain(one.id);
    expect(undone.length).toBe(plan.created.length - 1);
  });
});

// ---------------------------------------------------------------- B23

describe('pasteResultText (B23)', () => {
  const base = (over: Partial<PastePlan>): PastePlan => ({
    pages: [], created: [], skipped: [], touchesRelease: false,
    counts: { spell: 0, item: 0, class: 0, subclass: 0, species: 0, background: 0, feat: 0, page: 0 },
    ...over,
  });
  it('Texte', () => {
    const pages = campaign();
    expect(pasteResultText(planPasteImport(setsFor(pages, [LORE]), {}, pages, 1))).toBe('1 Seite angelegt');
    const plan = planPasteImport(setsFor(pages, [SUBCLASS]), {}, pages, 1);
    expect(pasteResultText(plan)).toBe('6 Seiten angelegt (1 Unterklasse mit 5 Merkmalen)');
    const withSkip = planPasteImport(setsFor(pages, [SUBCLASS, THISTLE]), {}, pages, 1);
    expect(pasteResultText(withSkip)).toBe('6 Seiten angelegt (1 Unterklasse mit 5 Merkmalen), 1 übersprungen');
    const spells = planPasteImport(setsFor(pages, [SPELL, { ...SPELL, key: 'x', title: 'Zweiter' }]), {}, pages, 1);
    expect(pasteResultText(spells)).toBe('2 Seiten angelegt (2 Zauber)');
    expect(pasteResultText(base({}))).toBe('nichts angelegt');
  });
});
