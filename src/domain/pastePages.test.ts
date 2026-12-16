import { describe, expect, it } from 'vitest';
import type { BlockData } from './blocks';
import type { Levels } from './levels';
import { newPage } from './pages';
import { buildPasteContext, entryToPages, pasteBlocksToDoc, pasteTargetOf, targetLabel } from './pastePages';
import type { PasteBlock, PasteContext, PasteEntry, PasteInline, PastePart } from './pasteTypes';
import { reviveRuleBlock, type RuleBlock } from './ruleBlocks';
import { srdFieldId } from './srdFormat';
import type { StatField, Stats } from './stats';
import type { DocNode, Page, ShelfArea } from './types';

// ---------------------------------------------------------------- Bausteine

type Piece = string | PasteInline;
const inl = (x: Piece): PasteInline => (typeof x === 'string' ? { text: x } : x);
const P = (...c: Piece[]): PasteBlock => ({ type: 'p', c: c.map(inl) });
const B = (text: string): PasteInline => ({ text, b: true });
const I = (text: string): PasteInline => ({ text, i: true });
const T = (caption: string | undefined, head: string[] | null, rows: string[][]): PasteBlock => ({
  type: 'table',
  ...(caption ? { caption } : {}),
  head: head ? head.map((h) => [{ text: h }]) : null,
  rows: rows.map((r) => r.map((c) => [{ text: c }])),
});
const part = (name: string, level: number | null, blocks: PasteBlock[], style: PastePart['style'] = 'heading'): PastePart => ({ name, level, style, blocks });
function entry(e: Partial<PasteEntry> & Pick<PasteEntry, 'kind' | 'title'>): PasteEntry {
  const intro = e.intro ?? [];
  const parts = e.parts ?? [];
  const blocks = e.blocks ?? [...intro, ...parts.flatMap((p) => p.blocks)];
  return { key: 'e0', kindSure: 'sure', lang: 'en', parentName: null, hints: [], ...e, intro, parts, blocks };
}

const wwBlock = (data: BlockData): DocNode => ({ type: 'wwBlock', attrs: { data } });
const doc = (...nodes: DocNode[]): DocNode => ({ type: 'doc', content: [...nodes, { type: 'paragraph' }] });
const page = (id: string, title: string, area: ShelfArea | null, extra: Partial<Page> = {}): Page => ({
  ...newPage({ id, parentId: null, order: 0, now: 1, title, area, ...(extra.isTemplate ? { isTemplate: true } : {}) }),
  ...extra,
});

const f = (key: string, name: string, type: StatField['type'] = 'text'): StatField => ({ id: srdFieldId(key), name, type });
const SPELL_FIELDS: StatField[] = [
  f('spell-level', 'Grad', 'number'), f('school', 'Schule'), f('casting-time', 'Zeitaufwand'), f('range', 'Reichweite'),
  f('components', 'Komponenten'), f('duration', 'Wirkungsdauer'), f('concentration', 'Konzentration'), f('ritual', 'Ritual'),
];
const FEATURE_FIELDS: StatField[] = [f('feature-levels', 'Stufen')];
const define = (key: string, fields: StatField[]): DocNode =>
  wwBlock({ id: `srd521-fs-${key}`, kind: 'stats', stats: { title: key, define: true, def: null, fields, values: {} } as Stats });

/** Erfundene Mini-Kampagne (keine echten Inhalte). */
function campaign(): Page[] {
  const classRule: RuleBlock = { variant: 'class', choices: [], effects: [], hitDie: 12, primary: ['str'], subclassLevel: 3, equipment: [] } as unknown as RuleBlock;
  return [
    page('fs', 'Feldlisten', 'rules', { content: doc(define('spell', SPELL_FIELDS), define('feature', FEATURE_FIELDS)) }),
    page('fs-old', 'Alte Feldlisten', 'rules', { deletedAt: 5, content: doc(define('item', [f('rarity', 'Seltenheit')])) }),
    page('srd521-template-spell', 'Zauber', null, { isTemplate: true, icon: 'sparkles' }),
    page('srd521-template-subclass', 'Unterklasse', null, { isTemplate: true, icon: 'shield' }),
    page('srd521-template-feature', 'Merkmal', null, { isTemplate: true, icon: 'star', deletedAt: 9 }),
    page('srd521-group-classes', 'Klassen', 'rules'),
    page('cls-barbar', 'Barbar', 'rules', { parentId: 'srd521-group-classes', aliases: ['Barbarian'], content: doc(wwBlock({ id: 'cls-barbar-rule', kind: 'rule', rule: classRule })) }),
    page('cls-magier', 'Magier', 'rules', { parentId: 'srd521-group-classes', aliases: ['Wizard'] }),
    page('srd521-group-spells-0', 'Zaubertricks', 'spells'),
    page('grp-2', '2. Grad', 'spells'),
    page('own-spells', 'Eigene Zauber', 'spells'),
    page('sp-thistle', 'Thistle Spark', 'spells', { parentId: 'srd521-group-spells-0' }),
    page('srd521-group-species', 'Spezies', 'rules'),
  ];
}
let n = 0;
const counter = () => () => `n${++n}`;
const ctxOf = (pages: Page[], near?: PasteContext['near']): PasteContext => {
  n = 0;
  return buildPasteContext(pages, counter(), 100, near);
};

const SPELL = entry({
  kind: 'spell',
  title: 'Lantern of Quiet Paths',
  blocks: [
    P(I('Level 2 Divination (Bard, Wizard)')),
    P(B('Casting Time:'), ' Action or Ritual'),
    P(B('Range:'), ' Self'),
    P(B('Components:'), ' V, S, M (a candle stub)'),
    P(B('Duration:'), ' Concentration, up to 1 hour'),
    P('A pale lantern of light floats beside you.'),
  ],
});
const THISTLE = entry({
  kind: 'spell',
  title: 'Thistle Spark',
  key: 'e1',
  blocks: [P(I('Evocation Cantrip (Druid, Sorcerer)')), P(B('Casting Time:'), ' Action'), P(B('Range:'), ' 60 feet'), P(B('Components:'), ' V, S'), P(B('Duration:'), ' Instantaneous'), P('Green sparks.')],
});
const SUBCLASS = entry({
  kind: 'subclass',
  title: 'Path of the Ember Heart',
  parentName: 'Barbarian',
  intro: [P(I('Barbarian Subclass')), P('Barbarians of the Ember Heart keep a coal glowing.')],
  parts: [
    part('Kindled Fury', 3, [P('You can use this benefit a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.')]),
    part('Ashen Tongue', 3, [P('You gain proficiency in the Intimidation skill.')]),
    part('Hearthward', 6, [P('You have Resistance to Cold damage.')]),
    part('Smoke Stride', 10, [P('Your Speed increases by 10 feet.')]),
    part('Heart of the Pyre', 14, [P('As a Bonus Action, you can flare the coal. You can do this once per Long Rest.')]),
  ],
});
const CLASS = entry({
  kind: 'class',
  title: 'Lanternkeeper',
  intro: [
    P('Core Lanternkeeper Traits'),
    T(undefined, ['Primary Ability', 'Wisdom'], [['Hit Point Die', 'D8 per Lanternkeeper level']]),
    T('Lanternkeeper Features', ['Level', 'Proficiency Bonus', 'Class Features', 'Glimmers'], [
      ['1', '+2', 'Wick Sense, Spellcasting', '2'],
      ['2', '+2', 'Shade Step', '—'],
      ['3', '+2', '—', '3'],
    ]),
  ],
  parts: [part('Wick Sense', 1, [P('You sense flames within 30 feet.')]), part('Shade Step', 2, [P('As a Bonus Action, you teleport up to 15 feet.')])],
});
const SPECIES = entry({
  kind: 'species',
  title: 'Moosling',
  lang: 'de',
  intro: [P('Mooslinge sind kleine, geduldige Leute.'), P(B('Größe:'), ' Klein'), P(B('Bewegungsrate:'), ' 9 Meter')],
  parts: [
    part('Dunkelsicht', null, [P(' Du hast Dunkelsicht mit einer Reichweite von 18 Metern.')], 'lead'),
    part('Moosgeruch', null, [P(' Du riechst nach Wald.')], 'lead'),
  ],
});

const nodesOf = (d: DocNode): DocNode[] => d.content ?? [];
const dataOf = (n: DocNode | undefined): BlockData | undefined => (n?.type === 'wwBlock' ? (n.attrs?.['data'] as BlockData) : undefined);
const textOf = (n: DocNode): string => (n.text ?? '') + (n.content ?? []).map(textOf).join('');

// ---------------------------------------------------------------- B13

describe('buildPasteContext (B13)', () => {
  it('liest Feldlisten aus lebenden Seiten, Papierkorb zählt nicht', () => {
    const ctx = ctxOf(campaign());
    expect(ctx.fieldSets.spell?.ref).toEqual({ page: 'fs', key: 'srd521-fs-spell' });
    expect(ctx.fieldSets.spell?.fields).toEqual(SPELL_FIELDS);
    expect(ctx.fieldSets.feature?.ref.page).toBe('fs');
    expect(ctx.fieldSets.item).toBeUndefined();
    expect(ctx.now).toBe(100);
    expect(ctx.near).toBeUndefined();
  });
  it('Kopie: Änderungen am Kontext ändern die Seite nicht', () => {
    const pages = campaign();
    const ctx = ctxOf(pages);
    ctx.fieldSets.spell!.fields[0]!.name = 'X';
    expect(SPELL_FIELDS[0]!.name).toBe('Grad');
  });
});

// ---------------------------------------------------------------- pasteBlocksToDoc

describe('pasteBlocksToDoc', () => {
  it('Überschriften, Marken, Listen, Tabellen', () => {
    const out = pasteBlocksToDoc([
      { type: 'h', level: 1, c: [{ text: 'Groß' }] },
      { type: 'h', level: 6, c: [{ text: 'Klein' }] },
      P(B('Fett'), ' und ', { text: 'beides', b: true, i: true }, '', ' Ende'),
      { type: 'ul', items: [[P('eins')], [P('zwei')]] },
      { type: 'ol', items: [[P('a')]] },
      T('Titel', ['A', 'B'], [['1'], ['2', '3']]),
    ]);
    expect(out[0]).toEqual({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Groß' }] });
    expect(out[1]?.attrs).toEqual({ level: 4 });
    expect(out[2]).toEqual({ type: 'paragraph', content: [
      { type: 'text', text: 'Fett', marks: [{ type: 'bold' }] },
      { type: 'text', text: ' und ' },
      { type: 'text', text: 'beides', marks: [{ type: 'bold' }, { type: 'italic' }] },
      { type: 'text', text: ' Ende' },
    ] });
    expect(out[3]?.type).toBe('bulletList');
    expect(out[3]?.content?.length).toBe(2);
    expect(out[4]).toMatchObject({ type: 'orderedList', attrs: { start: 1 } });
    expect(out[5]).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'Titel', marks: [{ type: 'bold' }] }] });
    const table = out[6]!;
    expect(table.type).toBe('table');
    expect(table.content?.[0]?.content?.[0]?.type).toBe('tableHeader');
    // Gleiche Breite in jeder Zeile.
    expect(table.content?.map((r) => r.content?.length)).toEqual([2, 2, 2]);
  });
});

// ---------------------------------------------------------------- B14/B15 Zauber

describe('entryToPages Zauber (B14, B15)', () => {
  it('mit Feldliste: gebundener Werte-Block, Klassen-Verweise, Text ohne Kopfzeilen, Vorlage, Ziel', () => {
    const ctx = ctxOf(campaign());
    const set = entryToPages(SPELL, ctx);
    expect(set.drafts.length).toBe(1);
    const d = set.drafts[0]!;
    expect(d.id).toBe('n1');
    expect(d.parentDraft).toBeNull();
    expect(d.title).toBe('Lantern of Quiet Paths');
    expect(d.icon).toBe('sparkles');
    expect(d.kindIds).toEqual(['srd521-template-spell']);
    expect(d.blocks).toEqual([]);
    const nodes = nodesOf(d.content);
    const stats = dataOf(nodes[0]);
    expect(stats?.kind).toBe('stats');
    if (stats?.kind !== 'stats') throw new Error('stats erwartet');
    expect(stats.id).toBe('n1-stats');
    expect(stats.stats.def).toEqual({ page: 'fs', key: 'srd521-fs-spell' });
    expect(stats.stats.values).toEqual({
      [srdFieldId('spell-level')]: 2,
      [srdFieldId('school')]: 'Erkenntnismagie',
      [srdFieldId('casting-time')]: 'Aktion',
      [srdFieldId('ritual')]: 'Ja',
      [srdFieldId('range')]: 'Self',
      [srdFieldId('components')]: 'V, S, M (a candle stub)',
      [srdFieldId('duration')]: 'Concentration, up to 1 hour',
      [srdFieldId('concentration')]: 'Ja',
    });
    expect(nodes[1]).toEqual({ type: 'paragraph', content: [
      { type: 'text', text: 'Klassen: ', marks: [{ type: 'bold' }] },
      { type: 'text', text: 'Bard, ' },
      { type: 'pageLink', attrs: { id: 'cls-magier', label: 'Wizard' } },
    ] });
    expect(nodes.slice(2).map(textOf)).toEqual(['A pale lantern of light floats beside you.', '']);
    expect(nodes[nodes.length - 1]).toEqual({ type: 'paragraph' });
    expect(set.target).toEqual({ area: 'spells', parentId: 'grp-2', label: 'Zauber › 2. Grad', sure: 'sure' });
    expect(set.targetOptions.map((t) => t.parentId)).toEqual(['grp-2', null]);
    expect(set.duplicate).toBeNull();
    expect(set.hints.some((h) => h.code === 'fieldset-missing')).toBe(false);
  });

  it('ohne Feldliste: Werte als Felder in der Seitenleiste mit deutschen Namen, Hinweis', () => {
    const pages = campaign().filter((p) => p.id !== 'fs');
    const set = entryToPages(SPELL, ctxOf(pages));
    const d = set.drafts[0]!;
    expect(dataOf(nodesOf(d.content)[0])).toBeUndefined();
    expect(d.blocks.length).toBe(1);
    const fields = d.blocks[0]!;
    expect(fields).toMatchObject({ id: 'n1-fields', kind: 'fields' });
    if (fields.kind !== 'fields') throw new Error('fields erwartet');
    expect(fields.rows.map((r) => [r.name, r.value])).toContainEqual(['Grad', '2']);
    expect(fields.rows.map((r) => r.name)).toContain('Zeitaufwand');
    expect(set.hints.some((h) => h.code === 'fieldset-missing')).toBe(true);
  });

  it('ohne Vorlage: keine Art, Symbol nach Sorte', () => {
    const pages = campaign().filter((p) => p.id !== 'srd521-template-spell');
    const d = entryToPages(SPELL, ctxOf(pages)).drafts[0]!;
    expect(d.kindIds).toEqual([]);
    expect(d.icon).toBe('sparkles');
  });
});

// ---------------------------------------------------------------- B16 Unterklasse

describe('entryToPages Unterklasse (B16)', () => {
  it('Ziel Klassen-Seite über Zweitnamen; Merkmale als Unterseiten nach Stufe', () => {
    const set = entryToPages(SUBCLASS, ctxOf(campaign()));
    expect(set.target).toMatchObject({ area: 'rules', parentId: 'cls-barbar', label: 'Regelwerk › Klassen › Barbar', sure: 'sure' });
    expect(set.drafts.length).toBe(6);
    const [top, ...feats] = set.drafts;
    expect(top!.kindIds).toEqual(['srd521-template-subclass']);
    expect(dataOf(nodesOf(top!.content)[0])).toMatchObject({ kind: 'rule', id: 'n1-rule' });
    expect(feats.map((x) => x.parentDraft)).toEqual(['n1', 'n1', 'n1', 'n1', 'n1']);
    expect(feats.map((x) => x.title)).toEqual(['Kindled Fury', 'Ashen Tongue', 'Hearthward', 'Smoke Stride', 'Heart of the Pyre']);
    const orders = feats.map((x) => x.order);
    expect([...orders].sort((a, b) => a - b)).toEqual(orders);
    // Vorlage „Merkmal“ liegt im Papierkorb → keine Art, aber Symbol.
    expect(feats.every((x) => x.kindIds.length === 0 && x.icon === 'star')).toBe(true);
    const fury = nodesOf(feats[0]!.content);
    const st = dataOf(fury[0]);
    expect(st?.kind === 'stats' && st.stats.values[srdFieldId('feature-levels')]).toBe('3');
    const rule = dataOf(fury[1]);
    expect(rule?.kind).toBe('rule');
    if (rule?.kind !== 'rule') return;
    expect(rule.id).toBe(`${feats[0]!.id}-rule`);
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(rule.rule)))).toEqual(rule.rule);
    expect(rule.rule.effects).toContainEqual(expect.objectContaining({ t: 'uses', count: { pb: true } }));
    expect(nodesOf(feats[0]!.content).at(-1)).toEqual({ type: 'paragraph' });
  });
  it('ohne Klassen-Seite → „Klassen“ mit Hinweis; ganz ohne → oben im Regelwerk', () => {
    const noClass = campaign().filter((p) => p.id !== 'cls-barbar');
    const a = entryToPages(SUBCLASS, ctxOf(noClass));
    expect(a.target).toMatchObject({ area: 'rules', parentId: 'srd521-group-classes', sure: 'unsure' });
    expect(a.hints.some((h) => h.code === 'parent-missing')).toBe(true);
    const bare = noClass.filter((p) => p.id !== 'srd521-group-classes');
    const b = entryToPages(SUBCLASS, ctxOf(bare));
    expect(b.target).toEqual({ area: 'rules', parentId: null, label: 'Regelwerk', sure: 'unsure' });
  });
});

// ---------------------------------------------------------------- B17 Klasse

describe('entryToPages Klasse (B17)', () => {
  it('Stufen-Block mit Vorzeichen, Zahl, Verweisen und Text für Merkmale ohne Seite; Tabelle nicht doppelt', () => {
    const set = entryToPages(CLASS, ctxOf(campaign()));
    const top = set.drafts[0]!;
    const nodes = nodesOf(top.content);
    const lv = nodes.map(dataOf).find((x) => x?.kind === 'levels');
    if (lv?.kind !== 'levels') throw new Error('levels erwartet');
    const levels: Levels = lv.levels;
    expect(lv.id).toBe('n1-levels');
    expect(levels.title).toBe('Lanternkeeper Features');
    const byName = Object.fromEntries(levels.columns.map((c) => [c.name, c]));
    expect(byName['Proficiency Bonus']).toMatchObject({ type: 'number', sign: true });
    expect(byName['Glimmers']).toMatchObject({ type: 'number' });
    expect(byName['Glimmers']?.sign).toBeUndefined();
    expect(byName['Class Features']?.type).toBe('refs');
    expect(byName['Class Features (ohne eigene Seite)']?.type).toBe('text');
    const [wick, shade] = set.drafts.slice(1);
    const feat = byName['Class Features']!.id;
    const extra = byName['Class Features (ohne eigene Seite)']!.id;
    const pb = byName['Proficiency Bonus']!.id;
    const gl = byName['Glimmers']!.id;
    expect(levels.rows).toEqual([
      { level: 1, cells: { [pb]: 2, [feat]: [{ id: wick!.id, label: 'Wick Sense' }], [extra]: 'Spellcasting', [gl]: 2 } },
      { level: 2, cells: { [pb]: 2, [feat]: [{ id: shade!.id, label: 'Shade Step' }] } },
      { level: 3, cells: { [pb]: 2, [gl]: 3 } },
    ]);
    expect(set.hints.some((h) => h.code === 'field-unsure' && h.at === 'levels')).toBe(true);
    // Die Stufentabelle steht nicht noch einmal als Tabelle im Text (die Kerneigenschaften schon).
    expect(nodes.filter((x) => x.type === 'table').length).toBe(0);
    expect(nodes.some((x) => textOf(x) === 'Lanternkeeper Features')).toBe(false);
    expect(set.target).toMatchObject({ parentId: 'srd521-group-classes', sure: 'sure' });
    expect(wick!.order).toBeLessThan(shade!.order);
  });
});

// ---------------------------------------------------------------- B18 Spezies

describe('entryToPages Spezies (B18)', () => {
  it('Merkmal als „**Name:** Text“ und direkt danach sein Baustein', () => {
    const set = entryToPages(SPECIES, ctxOf(campaign()));
    const nodes = nodesOf(set.drafts[0]!.content);
    expect(dataOf(nodes[0])).toMatchObject({ kind: 'rule', id: 'n1-rule' });
    expect(nodes.some((x) => textOf(x).startsWith('Größe'))).toBe(false);
    expect(nodes.some((x) => textOf(x) === 'Mooslinge sind kleine, geduldige Leute.')).toBe(true);
    const h = nodes.findIndex((x) => x.type === 'heading' && textOf(x) === 'Merkmale');
    expect(h).toBeGreaterThan(0);
    const dv = nodes[h + 1]!;
    expect(dv.content?.[0]).toEqual({ type: 'text', text: 'Dunkelsicht:', marks: [{ type: 'bold' }] });
    expect(textOf(dv)).toBe('Dunkelsicht: Du hast Dunkelsicht mit einer Reichweite von 18 Metern.');
    expect(dataOf(nodes[h + 2])).toMatchObject({ kind: 'rule', id: 'n1-rule-dunkelsicht' });
    // Merkmal ohne Wirkung: kein Baustein.
    expect(textOf(nodes[h + 3]!)).toBe('Moosgeruch: Du riechst nach Wald.');
    expect(dataOf(nodes[h + 4])).toBeUndefined();
    expect(set.target).toMatchObject({ parentId: 'srd521-group-species' });
  });
});

// ---------------------------------------------------------------- B19 Doppel

describe('Doppel (B19)', () => {
  it('gleicher Titel im Zielbereich → Doppel und Hinweis; Papierkorb oder anderer Bereich → nicht', () => {
    const set = entryToPages(THISTLE, ctxOf(campaign()));
    expect(set.duplicate).toEqual({ pageId: 'sp-thistle', title: 'Thistle Spark', where: 'Zauber › Zaubertricks' });
    expect(set.hints.some((h) => h.code === 'duplicate')).toBe(true);
    expect(set.target.parentId).toBe('srd521-group-spells-0');
    const trashed = campaign().map((p) => (p.id === 'sp-thistle' ? { ...p, deletedAt: 3 } : p));
    expect(entryToPages(THISTLE, ctxOf(trashed)).duplicate).toBeNull();
    const elsewhere = campaign().map((p) => (p.id === 'sp-thistle' ? { ...p, area: 'bestiary' as ShelfArea, parentId: null } : p));
    expect(entryToPages(THISTLE, ctxOf(elsewhere)).duplicate).toBeNull();
  });
});

// ---------------------------------------------------------------- B20 near

describe('Rechtsklick-Ziel (B20)', () => {
  it('Zauber: Rechtsklick in „Eigene Zauber“ ist der Vorschlag', () => {
    const set = entryToPages(SPELL, ctxOf(campaign(), { area: 'spells', parentId: 'own-spells' }));
    expect(set.target).toMatchObject({ area: 'spells', parentId: 'own-spells', label: 'Zauber › Eigene Zauber' });
    expect(set.targetOptions.map((t) => t.parentId)).toEqual(['own-spells', 'grp-2', null]);
  });
  it('Unterklasse: Klasse bleibt Vorschlag, Rechtsklick als zweite Möglichkeit', () => {
    const set = entryToPages(SUBCLASS, ctxOf(campaign(), { area: 'spells', parentId: 'own-spells' }));
    expect(set.target.parentId).toBe('cls-barbar');
    expect(set.targetOptions[1]).toMatchObject({ area: 'spells', parentId: 'own-spells' });
  });
  it('Seite: Rechtsklick gilt für jeden Bereich (hier Gruppe); Ziel im Papierkorb → oben', () => {
    const pages = [...campaign(), page('w1', 'Hafenstadt', 'party'), page('w2', 'Alt', 'party', { deletedAt: 2 })];
    const lore = entry({ kind: 'page', title: 'Die Brückenwächter', lang: 'de', blocks: [P('Sie bewachen die Brücke.')] });
    expect(entryToPages(lore, ctxOf(pages, { area: 'party', parentId: 'w1' })).target).toMatchObject({ area: 'party', parentId: 'w1', label: 'Gruppe › Hafenstadt' });
    expect(entryToPages(lore, ctxOf(pages, { area: 'party', parentId: 'w2' })).target).toMatchObject({ area: 'party', parentId: null });
    const plain = entryToPages(lore, ctxOf(pages));
    expect(plain.target).toMatchObject({ area: 'rules', parentId: null, sure: 'unsure' });
    expect(nodesOf(plain.drafts[0]!.content).map(textOf)).toEqual(['Sie bewachen die Brücke.', '']);
    expect(plain.drafts[0]!.kindIds).toEqual([]);
  });
  it('Anzeige der Ziele', () => {
    const pages = campaign();
    expect(targetLabel(pages, 'rules', 'cls-barbar')).toBe('Regelwerk › Klassen › Barbar');
    expect(pasteTargetOf(pages, { area: 'spells', parentId: null })).toEqual({ area: 'spells', parentId: null, label: 'Zauber', sure: 'sure' });
  });
});

describe('Reinheit', () => {
  it('gleiche Eingabe, gleicher Zähler → gleiches Ergebnis; Seiten bleiben unverändert', () => {
    const pages = campaign();
    const before = JSON.stringify(pages);
    const a = entryToPages(SUBCLASS, ctxOf(pages));
    const b = entryToPages(SUBCLASS, ctxOf(pages));
    expect(a).toEqual(b);
    expect(JSON.stringify(pages)).toBe(before);
  });
});

describe('Funde der Prüfung (Seiten)', () => {
  it('Hintergrund: „**Feat**: Alert“ und schlicht „Feat: Alert“ ergeben die Zeile „Talent: Alert …“ ohne Doppelpunkt davor', () => {
    for (const line of [P(B('Feat'), ': Alert (see chapter 5)'), P('Feat: Alert (see chapter 5)')]) {
      const e = entry({
        kind: 'background', title: 'Lamplighter',
        blocks: [P(B('Ability Scores:'), ' Dexterity, Wisdom, Charisma'), line, P('You walked the night streets.')],
      });
      const set = entryToPages(e, ctxOf(campaign()));
      const texts = nodesOf(set.drafts[0]!.content).map(textOf);
      expect(texts).toContain('Talent: Alert (see chapter 5)');
      expect(texts.some((t) => t.includes(': :'))).toBe(false);
    }
  });
});
