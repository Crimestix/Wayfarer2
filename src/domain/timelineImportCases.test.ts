/** Einzelfälle des Zeitleisten-Imports: was beim Nachprüfen auffiel, hält hier fest, dass es behoben bleibt. */
import { describe, expect, it } from 'vitest';
import { runTimelineImport } from '../storage/timelineImport';
import type { CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { at, CAL, para, rawTimeline, timelinePages, txt } from './__fixtures__/timelineWorld';
import { plainText } from './links';
import { mergePage } from './mergePage';
import { importSummary, planTimelineImport, readTimelineFile, timelineToFile, type ImportDecisions, type ImportWorld, type TimelineFile, type TimelineImportPlan } from './timelineImport';
import { alreadyText, importTargets } from './timelineImportView';
import { packDense } from './timelineDense';
import { readQuickLine } from './timelineQuick';
import { buildTree } from './tree';
import { addTimelineTab, changeItem, moveTextToOwnTab, newItem, updateTimeline, type TimelineItem } from './timelineTab';
import type { Page } from './types';

let n = 0;
const env = (now = 1000) => ({ now, makeId: () => `neu-${++n}` });
const open = { pageId: 'home', tabId: 'tab' };
const HEAD = { format: 'weltwerk-zeitleiste', version: 1, titel: 'Zeiten', seite: 'Weltchronik' as string | null, reiter: 'Zeitleiste' as string | null };
const read = (eintraege: unknown[], head: Partial<typeof HEAD> | null = {}): TimelineFile => {
  const r = readTimelineFile(JSON.stringify(head === null ? eintraege : { ...HEAD, ...head, eintraege }));
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.n}: ${e.text}`).join('\n'));
  return r.file;
};
const plan = (file: TimelineFile, pages: readonly Page[], decisions: ImportDecisions = {}, at: ImportWorld['open'] = open) => planTimelineImport(file, { pages, calendar: CAL, open: at }, decisions, env());
const merge = (pages: readonly Page[], p: Pick<TimelineImportPlan, 'pages'>): Page[] => {
  const next = new Map(pages.map((x) => [x.id, x]));
  for (const x of p.pages) next.set(x.id, x);
  return [...next.values()];
};
const items = (pages: readonly Page[]): TimelineItem[] => pages.flatMap((p) => p.tabs.flatMap((t) => t.timeline?.items ?? []));
const card = (pages: readonly Page[], id: string) => items(pages).find((i) => i.importId === id || i.id === id) as TimelineItem;
const edit = (pages: readonly Page[], id: string, change: (p: Page) => Page) => pages.map((p) => (p.id === id ? change(p) : p));
const withCards = (...cards: TimelineItem[]) => edit(timelinePages(), 'home', (p) => updateTimeline(p, 'tab', (t) => ({ ...t, items: cards })));
const row = (p: TimelineImportPlan, id: string) => p.rows.find((r) => r.entry.id === id) as TimelineImportPlan['rows'][number];
const titled = (pages: readonly Page[], title: string) => pages.filter((p) => p.title === title && p.deletedAt === null);

describe('Karten von Hand', () => {
  const hand = (title: string, year: number) => newItem('h', at(year), { title, precision: 'year', pageId: 'hafen' });
  const entry = { id: 'x', titel: 'Gründung der Stadt', start: -12, aktion: 'verknuepfen', seite: 'Hafenstadt' };

  it.each([['Ankunft der Gruppe', 50], ['Die Pest', -12], ['', 50], ['Hafenstadt', 50]])('bleibt neben einem anderen Ereignis derselben Seite stehen: „%s“ %i', (title, year) => {
    const pages = withCards(hand(title, year));
    const next = merge(pages, plan(read([entry]), pages));
    expect(items(next)).toHaveLength(2);
    expect(card(next, 'h')).toEqual(card(pages, 'h'));
    expect(card(next, 'x')).toMatchObject({ title: 'Gründung der Stadt', start: at(-12), pageId: 'hafen' });
    expect(plan(read([entry]), next).pages).toEqual([]);
  });

  it('wird übernommen, wenn sie dasselbe meint, und zeigt Ersetztes als Überschreiben', () => {
    const same = withCards(hand('Hafenstadt', -12));
    expect(row(plan(read([entry]), same), 'x')).toMatchObject({ status: 'overwrite', changes: [{ key: 'title', before: 'Hafenstadt' }, { key: 'order' }] });
    const moved = withCards(hand('Gründung der Stadt', -50));
    const p = plan(read([entry]), moved);
    expect(row(p, 'x').status).toBe('overwrite');
    expect(items(merge(moved, p))).toHaveLength(1);
    expect(row(plan(read([entry]), withCards(hand('Gründung der Stadt', -12))), 'x').status).toBe('link');
  });
});

describe('Ziel', () => {
  const two = () => [{ id: 'flut', titel: 'Die Flut', start: 3 }, { id: 'feuer', titel: 'Das Feuer', start: 4 }];
  const once = (head = {}) => merge(timelinePages(), plan(read(two(), head), timelinePages()));

  it('findet die Zeitleiste über ihre Karten, auch wenn Seite oder Reiter anders heißen', () => {
    const page = edit(once(), 'home', (p) => ({ ...p, title: 'Chronik der Welt' }));
    const tab = edit(once(), 'home', (p) => ({ ...p, tabs: p.tabs.map((t) => ({ ...t, name: 'Ablauf' })) }));
    for (const pages of [page, tab]) for (const at of [open, null]) expect(plan(read(two()), pages, {}, at)).toMatchObject({ pages: [], work: 0, target: { pageId: 'home', tabId: 'tab', newPage: false, newTab: false } });
    const more = plan(read([...two(), { id: 'neu', titel: 'Der Sturm', start: 5 }]), page);
    expect(more.work).toBe(1);
    expect(more.notes.join()).toContain('„Chronik der Welt › Zeitleiste“');
  });

  it('bleibt dabei, wenn die Datei die Seite der Zeitleiste selbst umbenennt', () => {
    const file = read([...two(), { id: 'selbst', titel: 'Große Chronik', start: 1, aktion: 'aktualisieren', seite: 'Weltchronik' }]);
    const next = merge(timelinePages(), plan(file, timelinePages()));
    expect(next.find((p) => p.id === 'home')?.title).toBe('Große Chronik');
    expect(plan(file, next, {}, null).pages).toEqual([]);
  });

  it('verwechselt gleiche Kennungen anderer Ereignisse nicht', () => {
    const other = read([{ id: 'flut', titel: 'Krönung', start: 900 }, { id: 'feuer', titel: 'Hochzeit', start: 901 }], { seite: 'Königshaus' });
    expect(plan(other, once()).target).toMatchObject({ newPage: true, pageTitle: 'Königshaus' });
  });

  it('findet eine Datei ohne „seite“ beim zweiten Mal wieder', () => {
    const file = read(two(), { seite: null, reiter: null });
    const next = merge(timelinePages(), plan(file, timelinePages(), {}, null));
    expect(titled(next, 'Zeiten')).toHaveLength(1);
    expect(plan(file, next, {}, null).pages).toEqual([]);
    // Auch ganz neue Einträge mit demselben Titel gehen dorthin.
    const more = plan(read([{ id: 'n', titel: 'Neues', start: 9 }], { seite: null, reiter: null }), next, {}, null);
    expect(more.target).toMatchObject({ newPage: false, pageTitle: 'Zeiten' });
  });

  it('findet auch die Zeitleiste einer Vorlage', () => {
    const pages = edit(timelinePages(), 'home', (p) => ({ ...p, isTemplate: true }));
    const home = pages.find((p) => p.id === 'home') as Page;
    const file = readTimelineFile(timelineToFile({ page: home, tabId: 'tab', timeline: home.tabs[0]!.timeline!, cal: CAL, get: (id) => pages.find((p) => p.id === id) }));
    if (!file.ok) throw new Error('unlesbar');
    expect(plan(file.file, pages)).toMatchObject({ pages: [], target: { pageId: 'home', tabId: 'tab' } });
    expect(plan(read([{ id: 'n', titel: 'Neues', start: 9 }]), pages).target).toMatchObject({ pageId: 'home', newPage: false });
  });
});

describe('Verknüpfen mit einer Seite derselben Datei', () => {
  const later = (seite: string) => ({ id: 'b', titel: 'Jahrestag', start: 20, aktion: 'verknuepfen', seite });

  it.each([[0, 1], [1, 0]])('verbindet mit der gerade entstehenden Seite (Stellen %i, %i)', (...order) => {
    const both = [{ id: 'a', titel: 'Brand', start: 10, text: 'Es brannte.' }, later('Brand')];
    const file = read(order.map((i) => both[i]));
    const p = plan(file, timelinePages());
    expect([row(p, 'b').status, row(p, 'b').page?.title, p.created.length]).toEqual(['link', 'Brand', 1]);
    const next = merge(timelinePages(), p);
    expect(card(next, 'b').pageId).toBe(card(next, 'a').pageId);
    expect(plan(file, next).pages).toEqual([]);
  });

  it('verbindet mit der gerade umbenannten Seite', () => {
    const file = read([{ id: 'a', titel: 'Neuname', start: 10, aktion: 'aktualisieren', seite: 'Alte Fassung' }, later('Neuname')]);
    const next = merge(timelinePages(), plan(file, timelinePages()));
    expect(card(next, 'b').pageId).toBe('alt');
    expect(plan(file, next).pages).toEqual([]);
  });

  it('sagt, was fehlt, wenn der andere Eintrag abgewählt ist', () => {
    const p = plan(read([{ id: 'a', titel: 'Brand', start: 10 }, later('Brand')]), timelinePages(), { skip: new Set(['a']) });
    expect(row(p, 'b')).toMatchObject({ status: 'error', problem: 'Die Seite „Brand“ legt Eintrag 1 an, und der ist abgewählt.' });
  });
});

describe('Antworten und Handarbeit halten', () => {
  it('lässt eine gelöste Karte gelöst, auch nach mehreren Importen', () => {
    const entry = (patch = {}) => read([{ id: 'x', titel: 'Brand', start: 3, text: 'Eins.', ...patch }]);
    let pages = merge(timelinePages(), plan(entry(), timelinePages()));
    const pageId = card(pages, 'x').pageId as string;
    pages = edit(pages, 'home', (p) => updateTimeline(p, 'tab', (t) => changeItem(t, card(pages, 'x').id, { pageId: null })));
    for (const patch of [{ start: 4 }, { start: 4, text: 'Zwei.' }, { start: 5, text: 'Drei.' }]) {
      const p = plan(entry(patch), pages);
      expect(row(p, 'x').hints.join()).toContain('gelöst');
      pages = merge(pages, p);
      expect(card(pages, 'x').pageId).toBeNull();
      expect(plainText(pages.find((p) => p.id === pageId)!.content)).toBe('Eins.');
    }
  });

  it('merkt sich „Nur die Karte“ auch beim Verknüpfen mit Text', () => {
    const file = read([{ id: 'x', titel: 'Fest', start: 3, aktion: 'verknuepfen', seite: 'Ort', text: 'info' }]);
    const next = merge(timelinePages(), plan(file, timelinePages(), { pages: { x: { kind: 'none' } } }));
    expect(plan(file, next)).toMatchObject({ pages: [], work: 0, rows: [{ status: 'same' }] });
    const later = [...next, { ...(next.find((p) => p.id === 'leer') as Page), id: 'ort', title: 'Ort' }];
    expect(plan(file, later).pages).toEqual([]);
    // Nennt die Datei später eine andere Seite, gilt die.
    const other = read([{ id: 'x', titel: 'Fest', start: 3, aktion: 'verknuepfen', seite: 'Hafenstadt' }]);
    expect(card(merge(next, plan(other, next)), 'x').pageId).toBe('hafen');
  });

  it('fasst gleichnamige Felder zusammen', () => {
    const file = read([{ id: 'x', titel: 'Rat', start: 3, felder: [{ name: 'Beteiligte', wert: 'Anna' }, { name: 'beteiligte ', wert: 'Bert' }, { name: 'Ort', wert: 'Turm' }, { name: ' Ort', wert: 'Turm' }] }]);
    expect(file.entries[0]?.fields).toEqual([['Beteiligte', 'Anna, Bert'], ['Ort', 'Turm']]);
    expect(file.notes[0]).toContain('„Beteiligte“');
    const next = merge(timelinePages(), plan(file, timelinePages()));
    expect(plan(file, next).pages).toEqual([]);
  });

  it('lässt Abgewähltes keine Seite sperren', () => {
    const file = read([{ id: 'a', titel: 'Hafenstadt', start: 3, text: 'A' }, { id: 'b', titel: 'Hafenstadt', start: 4, aktion: 'aktualisieren', seite: 'Hafenstadt', text: 'B' }]);
    const both = plan(file, timelinePages(), { pages: { b: { kind: 'page', id: 'hafen' } } });
    expect(row(both, 'b').problem).toBe('Die Seite „Hafenstadt“ beschreibt schon Eintrag 1 „Hafenstadt“. Wähle ihn ab, dann gilt dieser hier.');
    const p = plan(file, timelinePages(), { skip: new Set(['a']), pages: { b: { kind: 'page', id: 'hafen' } } });
    expect(row(p, 'b')).toMatchObject({ status: 'overwrite', included: true });
    // Kommt der andere später doch dazu, nimmt er dem ersten die Seite nicht weg.
    const next = merge(timelinePages(), p);
    expect(row(plan(file, next), 'b').status).toBe('same');
  });
});

describe('Was nicht geht', () => {
  it('lehnt ein zu großes Jahr am Eintrag ab, statt hängen zu bleiben', () => {
    for (const jahr of [Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER, 2e10]) {
      const r = readTimelineFile(JSON.stringify([{ titel: 'Anfang', start: { jahr } }]));
      expect(r).toMatchObject({ ok: false, errors: [{ n: 1, title: 'Anfang', text: 'Der Beginn: Das Jahr ist zu groß.' }] });
    }
    const far = plan(read([{ id: 'x', titel: 'Urknall', start: -10_000_000_000 }]), timelinePages());
    expect(row(far, 'x').status).toBe('new');
    // Ein Kalender mit sehr langen Jahren kommt früher an die Grenze.
    const long = { ...CAL, months: CAL.months.map((m) => ({ ...m, days: 900 })) };
    expect(planTimelineImport(read([{ id: 'x', titel: 'Urknall', start: -10_000_000_000 }]), { pages: timelinePages(), calendar: long, open }, {}, env()).rows[0]).toMatchObject({ status: 'error', problem: 'Der Beginn: Das Jahr ist zu groß.' });
    expect(readQuickLine(CAL, '9007199254740991 Anfang', [])?.problem).not.toBeNull();
  });

  it('nennt den Eintrag mit unlesbarem Text und lässt die anderen laufen', () => {
    const p = plan(read([{ id: 'tief', titel: 'Abgrund', start: 1, text: '>'.repeat(20_000) }, { id: 'gut', titel: 'Gut', start: 2, text: 'Nach dem [[Abgrund]].' }]), timelinePages());
    expect(row(p, 'tief')).toMatchObject({ status: 'error', included: false });
    expect(row(p, 'tief').problem).toContain('verschachtelt');
    expect([row(p, 'gut').status, p.created.length, p.missing]).toEqual(['new', 1, ['Abgrund']]);
  });
});

describe('Vorschau', () => {
  it('gibt einer Karte ohne Titel nie den Platzhalter', () => {
    const pages = withCards(newItem('h', at(5), { precision: 'year', pageId: 'hafen' }), newItem('leer', at(6), { precision: 'year' }));
    const gone = edit(pages, 'hafen', (p) => ({ ...p, deletedAt: 5, deletedRoot: true }));
    const home = gone.find((p) => p.id === 'home') as Page;
    const text = timelineToFile({ page: home, tabId: 'tab', timeline: home.tabs[0]!.timeline!, cal: CAL, get: (id) => gone.find((p) => p.id === id) });
    const r = readTimelineFile(text);
    if (!r.ok) throw new Error('unlesbar');
    expect(r.file.entries.map((e) => e.title)).toEqual(['Hafenstadt', 'Ohne Titel']);
    expect(plan(r.file, gone).pages).toEqual([]);
    expect(plan(read([{ id: 'h', titel: 'Ohne Titel', start: 5, reihenfolge: null, aktion: 'verknuepfen' }]), gone).pages).toEqual([]);
  });

  it('sagt, dass Bausteine im Text mit wegfallen', () => {
    const block = { type: 'wwBlock', attrs: { data: '{}' } };
    const pages = edit(timelinePages(), 'alt', (p) => ({ ...p, content: { type: 'doc', content: [...(para(txt('a')).content ?? []), block, { type: 'image', attrs: { src: 'x' } }] } }));
    const entry = { id: 'x', titel: 'Alte Fassung', start: 3, seite: 'Alte Fassung', text: 'neu' };
    expect(row(plan(read([{ ...entry, aktion: 'aktualisieren' }]), pages), 'x').hints).toEqual(['Im alten Text stehen 2 Bausteine oder Bilder. Sie fallen mit weg.']);
    expect(row(plan(read([entry]), pages), 'x').hints).toEqual(['In deinem Text stehen 2 Bausteine oder Bilder. Mit „Datei“ fallen sie weg.']);
  });

  it('zählt Lösbares als Frage, benennt Konflikte neutral und schreibt Tausender mit Punkt', () => {
    const p = plan(read([{ id: 'x', titel: 'Fest', start: 3, aktion: 'verknuepfen', seite: 'Ort' }, { id: 'y', titel: 'Hafenstadt', start: 4, text: 'Fremd.' }, { id: 'z', titel: 'Nie', start: { jahr: 1, monat: 13 } }]), timelinePages());
    expect(importSummary(p)).toBe('1 zu wählen · 1 Frage · 1 nicht möglich');
    expect(importSummary({ counts: { ...p.counts, new: 5000 } })).toContain('5.000 neu');
  });

  it('weiß, welche Einträge von Hand anders sind', () => {
    const file = read([{ id: 'a', titel: 'A', start: 3, text: 'Text.' }, { id: 'b', titel: 'B', start: 4 }, { id: 'c', titel: 'C', start: 5, text: 'Text.' }]);
    let pages = merge(timelinePages(), plan(file, timelinePages()));
    expect(plan(file, pages).rows.map((r) => r.own)).toEqual([false, false, false]);
    pages = edit(pages, 'home', (p) => updateTimeline(p, 'tab', (t) => changeItem(t, card(pages, 'b').id, { start: at(7) })));
    pages = edit(pages, card(pages, 'c').pageId as string, (p) => ({ ...p, content: para(txt('Meins.')) }));
    expect(plan(file, pages).rows.map((r) => r.own)).toEqual([false, true, true]);
    expect(alreadyText(plan(file, pages))).toBe('Alle 3 Einträge stehen in „Weltchronik › Zeitleiste“. 2 davon hast du geändert – das bleibt.');
  });
});

describe('Gleichzeitig geändert', () => {
  class Slow implements CampaignStore {
    name = 'Probe';
    location = 'Speicher';
    saved = new Map<string, Page>();
    settings = new Map<string, string>();
    async loadPages() { return [...this.saved.values()]; }
    async putPages(pages: Page[]) {
      await new Promise((r) => setTimeout(r, 20));
      for (const p of pages) this.saved.set(p.id, p);
    }
    async deletePages(ids: string[]) { for (const id of ids) this.saved.delete(id); }
    async loadSetting(key: string) { return this.settings.get(key) ?? null; }
    async saveSetting(key: string, value: string) { this.settings.set(key, value); }
    async saveImage() { return 'x.png'; }
    imageUrl(f: string) { return f; }
    async close() {}
  }

  it('behält importierte und eben von Hand angelegte Karten', async () => {
    const store = new Slow();
    for (const p of timelinePages()) store.saved.set(p.id, p);
    const ws = new Workspace(store, timelinePages(), 10_000, { calendar: CAL, now: 0, previousNow: null, placeId: null });
    const run = runTimelineImport(ws, read([{ id: 'x', titel: 'Brand', start: 3 }]), open, {}, env());
    await new Promise((r) => setTimeout(r, 5));
    ws.update('home', (p) => updateTimeline(p, 'tab', (t) => ({ ...changeItem(t, 'hand', { note: 'neu' }), items: [...changeItem(t, 'hand', { note: 'neu' }).items, newItem('eben', at(9), { title: 'Eben' })] })));
    await run;
    await ws.flush();
    for (const pages of [ws.all(), [...store.saved.values()]]) {
      expect(items(pages).map((i) => i.title).sort()).toEqual(['Bau des Leuchtturms', 'Brand', 'Eben', 'Eine eigene Karte']);
      expect(card(pages, 'hand').note).toBe('neu');
      expect(titled(pages, 'Brand')).toHaveLength(1);
    }
  });

  it('mischt je Reiter, Karte und Feld; Entferntes bleibt entfernt', () => {
    const was = timelinePages()[0] as Page;
    const next = { ...updateTimeline(was, 'tab', (t) => ({ ...t, items: [...t.items.filter((i) => i.id !== 'turm').map((i) => ({ ...i, place: 'Küste' })), newItem('n', 1)] })), title: 'Neu' };
    const now = addTimelineTab(updateTimeline(was, 'tab', (t) => changeItem(t, 'hand', { color: '#000000' })), 'zwei', 'Zweite', 'l2');
    const out = mergePage(was, next, now);
    expect([out.title, out.tabs.map((t) => t.id)]).toEqual(['Neu', ['tab', 'zwei']]);
    expect(out.tabs[0]?.timeline?.items).toMatchObject([{ id: 'hand', place: 'Küste', color: '#000000' }, { id: 'n' }]);
    // Was eben geändert wurde, geht auch dann nicht verloren, wenn die andere Fassung es entfernt.
    const edited = updateTimeline(was, 'tab', (t) => changeItem(t, 'turm', { note: 'bleib' }));
    expect(mergePage(was, next, edited).tabs[0]?.timeline?.items.map((i) => i.id)).toEqual(['hand', 'turm', 'n']);
    expect(mergePage(was, next, was)).toEqual(next);
  });
});

it('liest die große Probe mit Kopf ohne fremde Zeitleisten zu berühren', () => {
  const r = readTimelineFile(JSON.stringify({ ...rawTimeline(), seite: 'Andere', reiter: null }));
  if (!r.ok) throw new Error('unlesbar');
  const done = merge(timelinePages(), plan(r.file, timelinePages(), { pages: { monolith: { kind: 'page', id: 'mono1' } } }));
  expect(plan(r.file, done, {}, null).pages).toEqual([]);
});

it('bietet die Zeitleiste einer Vorlage nur an, wenn sie das Ziel ist', () => {
  const pages = edit(timelinePages(), 'home', (p) => ({ ...p, isTemplate: true }));
  expect(importTargets(pages, buildTree(pages), 'X').map((t) => t.key)).toEqual(['new']);
  expect(importTargets(pages, buildTree(pages), 'X', 'home').map((t) => t.key)).toEqual(['home|tab', 'new']);
});

it('ordnet auch dichte Gruppen im selben Jahr nach der Reihenfolge', () => {
  const { rows, clusters } = packDense([{ id: 'zweites', a: 10, b: 100, start: 1, rank: 1 }, { id: 'erstes', a: 11, b: 100, start: 2, rank: 0 }], 1);
  expect([[...rows], clusters[0]?.ids]).toEqual([[['erstes', 0]], ['zweites']]);
});

it('legt Text aus dem Reiter der Zeitleiste in einen eigenen Reiter', () => {
  const home = timelinePages()[0] as Page;
  expect(moveTextToOwnTab(home, 'tab', 'neu', 'Notizen').tabs).toHaveLength(1);
  const written = { ...home, tabs: home.tabs.map((t) => ({ ...t, content: para(txt('Am Tisch notiert.')) })) };
  const out = moveTextToOwnTab(written, 'tab', 'neu', 'Notizen');
  expect(out.tabs.map((t) => [t.id, plainText(t.content), t.timeline?.items.length])).toEqual([['tab', '', 2], ['neu', 'Am Tisch notiert.', undefined]]);
});
