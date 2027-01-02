import { describe, expect, it } from 'vitest';
import { runTimelineImport, undoTimelineImport, loadTimelineBackup } from '../storage/timelineImport';
import { revivePage, type CampaignStore } from '../storage/store';
import { Workspace } from '../storage/workspace';
import { at, CAL, para, rawTimeline, timelinePages, txt, type RawEntry } from './__fixtures__/timelineWorld';
import { linkedIds, mentionedIn, plainText } from './links';
import { importSummary, looksLikeTimeline, planTimelineImport, readTimelineFile, timelineForClaude, timelineToFile, type ImportDecisions, type TimelineFile, type TimelineImportPlan } from './timelineImport';
import { msLimit } from './testLimit';
import { changeItem, duplicateItem, itemRanks, moveItem, newItem, reviveTimeline, sortedItems, updateTimeline, type PageTimeline, type TimelineItem } from './timelineTab';
import { listEntries } from './timelineViews';
import { planTimelineUndo, makeTimelineBackup, undoText } from './timelineUndo';
import type { Page } from './types';

let n = 0;
const env = (now = 1000) => ({ now, makeId: () => `neu-${++n}` });
const open = { pageId: 'home', tabId: 'tab' };
const read = (value: unknown): TimelineFile => {
  const r = readTimelineFile(typeof value === 'string' ? value : JSON.stringify(value));
  if (!r.ok) throw new Error(r.errors.map((e) => `${e.n}: ${e.text}`).join('\n'));
  return r.file;
};
const problems = (value: unknown): string[] => {
  const r = readTimelineFile(typeof value === 'string' ? value : JSON.stringify(value));
  return r.ok ? [] : r.errors.map((e) => `${e.n ?? '-'} ${e.title}: ${e.text}`);
};
const answers: ImportDecisions = { pages: { monolith: { kind: 'page', id: 'mono2' } } };
const plan = (file: TimelineFile, pages: readonly Page[], decisions: ImportDecisions = answers, now = 1000) => planTimelineImport(file, { pages, calendar: CAL, open }, decisions, env(now));
const merge = (pages: readonly Page[], p: Pick<TimelineImportPlan, 'pages'>): Page[] => {
  const next = new Map(pages.map((x) => [x.id, x]));
  for (const x of p.pages) next.set(x.id, x);
  return [...next.values()];
};
const timeline = (pages: readonly Page[]): PageTimeline => pages.find((p) => p.id === 'home')?.tabs.find((t) => t.id === 'tab')?.timeline as PageTimeline;
const card = (pages: readonly Page[], id: string): TimelineItem => timeline(pages).items.find((i) => i.importId === id || i.id === id) as TimelineItem;
const pageOf = (pages: readonly Page[], id: string): Page => pages.find((p) => p.id === card(pages, id).pageId) as Page;
const row = (p: TimelineImportPlan, id: string) => p.rows.find((r) => r.entry.id === id) as TimelineImportPlan['rows'][number];
const one = (patch: Partial<RawEntry> & { id: string }) => {
  const raw = rawTimeline();
  raw.eintraege = [{ ...(raw.eintraege.find((e) => e.id === patch.id) as RawEntry), ...patch }];
  return read(raw);
};
const edit = (pages: readonly Page[], id: string, change: (p: Page) => Page) => pages.map((p) => (p.id === id ? change(p) : p));
const editCard = (pages: readonly Page[], id: string, patch: Partial<TimelineItem>) => edit(pages, 'home', (p) => updateTimeline(p, 'tab', (t) => changeItem(t, card(pages, id).id, patch)));
const imported = () => merge(timelinePages(), plan(read(rawTimeline()), timelinePages()));

describe('Datei lesen', () => {
  it('liest die Probe mit 66 Einträgen', () => {
    const f = read(rawTimeline());
    expect(f.entries).toHaveLength(66);
    expect(f.calendar).toMatchObject({ name: 'Probekalender', era: 'NZ' });
    expect(f.notes).toEqual([]);
  });

  it('lehnt andere Formate und Versionen mit klarem Satz ab', () => {
    expect(problems({ ...rawTimeline(), version: 2 })).toEqual(['- : Die Version ist „2“ – Weltwerk liest Version 1.']);
    expect(problems({ ...rawTimeline(), format: 'anderes' })[0]).toContain('Das Format ist „anderes“');
    expect(problems({ eintraege: [] })[0]).toContain('nicht angegeben');
    expect(problems('Hallo Welt')[0]).toContain('keine Zeitleiste');
    expect(problems('')[0]).toContain('noch nichts');
    expect(problems({ a: 1 })[0]).toContain('keine Zeitleiste');
  });

  it('stört sich nicht an Codeblock, Text drumherum, Beispielen und überzähligen Kommas', () => {
    const json = JSON.stringify(rawTimeline(), null, 2);
    expect(read(`Gern! Hier [1] sind {"jahr", "monat"} die Daten:\n\`\`\`json\n${json}\n\`\`\`\nViel Spaß {smile}`).entries).toHaveLength(66);
    expect(read('[{"titel": "A, }", "start": {"jahr": 3,},},]').entries[0]?.title).toBe('A, }');
    expect(problems(json.slice(0, 900))[0]).toContain('bricht mittendrin ab');
    expect(problems(json.replace('"version": 1', '"version": eins'))[0]).toContain('kein gültiges JSON (Zeile 3)');
    expect(problems('[\n{"titel": "Der "Turm"", "start": 3}]')[0]).toContain('(Zeile 2)');
  });

  it('nimmt einzelne Einträge und Listen und bildet stabile Kennungen', () => {
    const single = read({ titel: 'Die Flut', start: { jahr: '−12' } });
    expect(single).toMatchObject({ bare: true, page: null });
    expect(single.entries[0]).toMatchObject({ id: 'die-flut--12', order: null, action: 'neu', kind: 'ereignis', start: { year: -12, month: null, day: null } });
    const list = read([{ titel: 'Die Flut', start: 3 }, { titel: 'Die Flut', start: 3, ende: { jahr: 5 }, farbe: 'rot' }]);
    expect(list.entries.map((e) => [e.id, e.order, e.kind])).toEqual([['die-flut-3', 1, 'ereignis'], ['die-flut-3-2', 2, 'zeitraum']]);
    expect(list.notes).toEqual(['Übergangen: „farbe“ (1 Eintrag)']);
  });

  it('nennt jeden fehlerhaften Eintrag mit Nummer und Titel', () => {
    expect(problems([
      { titel: 'A', start: { jahr: 5 }, ende: { jahr: 4 }, id: 'x' },
      { titel: 'B', id: 'x', start: { jahr: 1 } },
      { titel: 'C' },
      { titel: 'D', start: { jahr: 1, monat: 0 }, typ: 'quatsch', aktion: 'weg' },
      { start: { jahr: 1 } },
      7,
    ])).toEqual([
      '1 A: Das Ende liegt vor dem Beginn.', '2 B: Die Kennung „x“ trägt schon Eintrag 1.', '3 C: Der Beginn fehlt.',
      '4 D: Der Beginn: Den Monat „0“ gibt es nicht.', '4 D: Den Typ „quatsch“ gibt es nicht (zeitalter, zeitraum oder ereignis).',
      '4 D: Die Aktion „weg“ gibt es nicht (neu, verknuepfen oder aktualisieren).', '5 : Der Titel fehlt.', '6 : Das ist kein Eintrag.',
    ]);
    expect(problems([{ id: 'a', titel: 'A', start: 1, uebergeordnet: 'b' }, { id: 'b', titel: 'B', start: 1, uebergeordnet: 'a' }])).toHaveLength(2);
  });

  it('erkennt Eingefügtes schnell', () => {
    expect(looksLikeTimeline(JSON.stringify(rawTimeline()))).toBe(true);
    expect(looksLikeTimeline('{"titel": "A", "start": {"jahr": 1}}')).toBe(true);
    expect(looksLikeTimeline('1204 Fall der Feste')).toBe(false);
  });
});

describe('Erster Import', () => {
  it('fragt beim doppelten Titel und lässt nur diesen Eintrag aus', () => {
    const p = plan(read(rawTimeline()), timelinePages(), {});
    expect(row(p, 'monolith')).toMatchObject({ status: 'question', included: false });
    expect(row(p, 'monolith').options.map((o) => [o.id, o.path, o.excerpt])).toEqual([['mono1', 'Weltchronik', 'Der erste Monolith.'], ['mono2', 'Hafenstadt', 'Der zweite Monolith.']]);
    expect(importSummary(p)).toBe('62 neu · 2 verknüpft · 1 überschrieben · 1 Frage');
    expect(p.work).toBe(65);
  });

  it('ergibt 66 Karten in der richtigen Reihenfolge, das Eigene bleibt', () => {
    const pages = imported();
    const t = timeline(pages);
    expect(t.items.filter((i) => i.importId !== undefined)).toHaveLength(66);
    expect(t.items).toHaveLength(67);
    const order = listEntries(CAL, t.items).map((e) => e.item.importId ?? e.item.id);
    const want = [...rawTimeline().eintraege].sort((a, b) => a.start.jahr - b.start.jahr || a.reihenfolge - b.reihenfolge).map((e) => e.id);
    expect(order.filter((id) => id !== 'hand')).toEqual(want);
    expect(order.slice(0, 2)).toEqual(['erster-riss', 'drei-waechter']);
    expect(card(pages, 'hand')).toEqual(card(timelinePages(), 'hand'));
    expect(listEntries(CAL, t.items)[0]?.date).toBe('3. Wind −4000 NZ');
  });

  it('legt Seiten unter Oberseite oder Zeitleiste an, mit Text, Feldern und Verweisen auf gerade Entstehendes', () => {
    const pages = imported();
    const war = pageOf(pages, 'krieg');
    expect(pageOf(pages, 'schlacht').parentId).toBe(war.id);
    expect(war.parentId).toBe(pageOf(pages, 'zeitalter-glut').id);
    expect(pageOf(pages, 'zeitalter-glut').parentId).toBe('home');
    expect(card(pages, 'zeitalter-glut')).toMatchObject({ era: true, start: at(-3000), end: at(-1000), precision: 'year' });
    expect(pageOf(pages, 'schlacht').blocks).toMatchObject([{ kind: 'fields', rows: [{ name: 'Beteiligte', value: 'Hafenstadt, Reiter' }] }]);
    const riss = pageOf(pages, 'erster-riss');
    expect(plainText(riss.content)).toBe('Es begann mit Die drei Wächter bei Hafenstadt und Nirgendwo.\nFolgen\nStaub\nStille');
    expect(linkedIds(riss.content)).toEqual(new Set([pageOf(pages, 'drei-waechter').id, 'hafen']));
    expect(plan(read(rawTimeline()), timelinePages()).missing).toEqual(['Nirgendwo']);
    // Papierkorb und Vorlagen gelten nicht als vorhanden.
    expect(['muell', 'vorlage']).not.toContain(card(pages, 'e20').pageId);
    expect(['muell', 'vorlage']).not.toContain(card(pages, 'e21').pageId);
  });

  it('verknüpft, ohne die Seite anzufassen; benennt um, ohne Verweise zu verlieren; Banner bleiben', () => {
    const before = timelinePages();
    const pages = imported();
    const get = (list: readonly Page[], id: string) => list.find((p) => p.id === id) as Page;
    expect(get(pages, 'hafen')).toBe(pages.find((p) => p.id === 'hafen'));
    expect({ ...get(pages, 'hafen') }).toEqual(get(before, 'hafen'));
    expect(card(pages, 'hafen-gruendung')).toMatchObject({ pageId: 'hafen', place: 'Küste', precision: 'month' });
    expect(card(pages, 'monolith').pageId).toBe('mono2');
    expect(get(pages, 'alt')).toMatchObject({ title: 'Der große Umbruch', aliases: ['Der Umbruch'], parentId: 'home', banner: { file: 'alt.png', offsetY: 70 } });
    expect(plainText(get(pages, 'alt').content)).toBe('Neuer Text mit Hafenstadt.');
    expect(mentionedIn(pages, 'alt').map((p) => p.id)).toEqual(expect.arrayContaining(['brief', 'home']));
    expect(get(pages, 'brief')).toEqual(get(before, 'brief'));
    for (const p of before) expect(get(pages, p.id).banner).toEqual(p.banner);
    expect(plainText(get(pages, 'leer').content)).toBe('Jetzt steht hier etwas.');
  });

  it('übernimmt eine von Hand angelegte Karte gleichen Titels, statt sie zu verdoppeln', () => {
    const c = card(imported(), 'leuchtturm');
    expect(c).toMatchObject({ id: 'turm', note: 'meine Notiz', color: '#7d9a78', place: 'Küste' });
  });

  it('lässt Abgewähltes ganz weg; Unterseiten rutschen unter die Zeitleiste', () => {
    const p = plan(read(rawTimeline()), timelinePages(), { ...answers, skip: new Set(['krieg', 'umbruch']) });
    const pages = merge(timelinePages(), p);
    expect(card(pages, 'krieg')).toBeUndefined();
    expect(pageOf(pages, 'schlacht').parentId).toBe('home');
    expect(row(p, 'schlacht').hints[0]).toContain('Die übergeordnete Seite kommt nicht mit');
    expect(pages.find((x) => x.id === 'alt')?.title).toBe('Alte Fassung');
    expect(p.work).toBe(64);
  });

  it('legt fehlende Zielseite und fehlenden Reiter an', () => {
    const raw = { ...rawTimeline(), seite: 'Neue Chronik', reiter: 'Ablauf' };
    const p = plan(read(raw), timelinePages());
    expect(p.target).toMatchObject({ newPage: true, newTab: true, pageTitle: 'Neue Chronik', tabName: 'Ablauf' });
    const home = p.pages.find((x) => x.id === p.target.pageId) as Page;
    expect(home).toMatchObject({ title: 'Neue Chronik', parentId: null });
    expect(home.tabs[0]).toMatchObject({ name: 'Ablauf' });
    expect(home.tabs[0]?.timeline?.items).toHaveLength(66);
    const again = planTimelineImport(read(raw), { pages: merge(timelinePages(), p), calendar: CAL }, answers, env());
    expect([again.pages, again.work]).toEqual([[], 0]);
    const other = plan(read({ ...rawTimeline(), reiter: 'Ablauf' }), timelinePages());
    expect(other.target).toMatchObject({ pageId: 'home', newPage: false, newTab: true });
  });

  it('meldet Verknüpfen ohne Seite und unmögliche Daten am Eintrag', () => {
    const file = read([{ id: 'a', titel: 'A', start: 1, aktion: 'verknuepfen', seite: 'Fehlt' }, { id: 'b', titel: 'B', start: { jahr: 1, monat: 2, tag: 31 } }, { id: 'c', titel: 'C', start: { jahr: 1, monat: 13 } }, { id: 'd', titel: 'D', start: 2 }]);
    const p = plan(file, timelinePages(), {});
    expect(p.rows.map((r) => [r.status, r.problem])).toEqual([
      ['error', 'Die Seite „Fehlt“ gibt es nicht.'], ['error', 'Der Beginn: Blüte hat nur 30 Tage.'], ['error', 'Der Beginn: Der Kalender hat keinen 13. Monat.'], ['new', null],
    ]);
    expect(row(p, 'a').offers).toContain('new');
    const empty = plan(file, timelinePages(), { pages: { a: { kind: 'new' } } });
    expect(pageOf(merge(timelinePages(), empty), 'a')).toMatchObject({ title: 'Fehlt', blocks: [] });
  });

  it('weist auf einen anderen Kalender hin, statt still zu verschieben', () => {
    const raw = { ...rawTimeline(), kalender: { name: 'X', ära: 'AD', monatsnamen: ['Erster', ...CAL.months.slice(1).map((m) => m.name)] } };
    const p = plan(read(raw), timelinePages());
    expect(p.notes).toHaveLength(2);
    expect(p.notes[0]).toContain('1. „Erster“ statt „Saat“');
    expect(card(merge(timelinePages(), p), 'erster-riss').start).toBe(at(-4000, 9, 3));
  });
});

describe('Noch einmal', () => {
  it('ändert dieselbe Datei nichts, auch nach Speichern und Laden', () => {
    const pages = imported().map((p) => revivePage(JSON.parse(JSON.stringify(p))) as Page);
    const p = plan(read(rawTimeline()), pages, {}, 9999);
    expect(p.rows.filter((r) => r.status !== 'same').map((r) => [r.entry.id, r.changes, r.problem])).toEqual([]);
    expect(p.pages).toEqual([]);
    expect(importSummary(p)).toBe('Alles ist schon da.');
  });

  it('lässt stehen, was danach von Hand geändert wurde', () => {
    let pages = imported();
    pages = edit(pages, 'alt', (p) => ({ ...p, title: 'Mein Name', content: para(txt('Mein Text.')) }));
    pages = editCard(pages, 'krieg', { start: at(-2490), title: 'Mein Krieg' });
    pages = editCard(pages, 'e3', { pageId: null });
    const gone = card(pages, 'e5').pageId as string;
    pages = edit(pages, gone, (p) => ({ ...p, deletedAt: 7, deletedRoot: true }));
    expect(plan(read(rawTimeline()), pages, {}).pages).toEqual([]);
  });

  it('zieht nach, was sich nur in der Datei geändert hat', () => {
    const pages = imported();
    const p = plan(one({ id: 'schlacht', titel: 'Schlacht an der Furt', start: { jahr: -2449, monat: 3, tag: 12 }, ort: 'Furt', felder: { Beteiligte: 'Alle' }, text: 'Anders erzählt.' }), pages);
    expect(row(p, 'schlacht').status).toBe('change');
    expect(row(p, 'schlacht').changes.map((c) => [c.label, c.before, c.after])).toEqual([
      ['Seitentitel', 'Schlacht am Fluss', 'Schlacht an der Furt'], ['Text', 'Ein Tag, zwei Heere.', 'Anders erzählt.'], ['Beteiligte', 'Hafenstadt, Reiter', 'Alle'],
      ['Titel', 'Schlacht am Fluss', 'Schlacht an der Furt'], ['Datum', '12. Glut −2450 NZ', '12. Glut −2449 NZ'], ['Ort', 'Nordfeld', 'Furt'],
    ]);
    const next = merge(pages, p);
    expect(pageOf(next, 'schlacht')).toMatchObject({ title: 'Schlacht an der Furt' });
    expect(p.pages).toHaveLength(2);
    expect(timeline(next).items).toHaveLength(67);
  });

  it('fragt bei beidseitigen Änderungen; Vorgabe ist das Eigene, und die Frage kommt nicht wieder', () => {
    let pages = imported();
    pages = edit(pages, 'alt', (p) => ({ ...p, content: para(txt('Mein Text.')) }));
    pages = editCard(pages, 'umbruch', { place: 'Mein Ort' });
    const file = one({ id: 'umbruch', text: 'Dritter Text.', ort: 'Dritter Ort' });
    const p = plan(file, pages);
    expect(row(p, 'umbruch')).toMatchObject({ status: 'conflict', conflicts: [{ key: 'text', mine: 'Mein Text.', file: 'Dritter Text.', side: 'mine' }, { key: 'place', side: 'mine' }] });
    const mine = merge(pages, p);
    expect(plainText(pageOf(mine, 'umbruch').content)).toBe('Mein Text.');
    expect(card(mine, 'umbruch').place).toBe('Mein Ort');
    expect(plan(file, mine).pages).toEqual([]);
    const theirs = merge(pages, plan(file, pages, { sides: { umbruch: { text: 'file', place: 'file' } } }));
    expect(plainText(pageOf(theirs, 'umbruch').content)).toBe('Dritter Text.');
    expect(card(theirs, 'umbruch').place).toBe('Dritter Ort');
  });

  it('löscht mit Leerem nie etwas', () => {
    const pages = imported();
    const p = plan(one({ id: 'schlacht', text: '', felder: { Beteiligte: '' }, ort: null }), pages);
    expect(p.pages).toEqual([]);
    expect(p.work).toBe(0);
  });

  it('gibt einer Seite mit eigenem Text nur auf Wunsch den aus der Datei', () => {
    const file = read([{ id: 'h', titel: 'Hafenstadt', start: 3, text: 'Fremder Text.' }]);
    const p = plan(file, timelinePages());
    expect(row(p, 'h')).toMatchObject({ status: 'conflict', page: { id: 'hafen' } });
    const pages = merge(timelinePages(), p);
    expect(plainText(pages.find((x) => x.id === 'hafen')?.content as Page['content'])).toBe('Eigener Text der Hafenstadt.');
    expect(plan(file, pages).pages).toEqual([]);
    // Wird daraus später „aktualisieren“, gilt der Text der Datei.
    const upd = plan(read([{ id: 'h', titel: 'Hafenstadt', start: 3, text: 'Fremder Text.', aktion: 'aktualisieren', seite: 'Hafenstadt' }]), pages);
    expect(row(upd, 'h').status).toBe('overwrite');
  });
});

describe('Reihenfolge', () => {
  it('ist eindeutig, unabhängig vom Anfang, und reiht Karten ohne Reihenfolge nach der Zeit ein', () => {
    const items = [
      newItem('a', at(5, 9), { title: 'a', order: 1 }), newItem('b', at(5, 2), { title: 'b', order: 2 }), newItem('c', at(5, 11), { title: 'c', order: 3 }),
      newItem('x', at(5, 4), { title: 'x' }), newItem('y', at(5, 10), { title: 'y' }), newItem('z', at(5, 12), { title: 'z' }),
      newItem('vor', at(4, 12), { title: 'vor', order: 99 }), newItem('nach', at(6), { title: 'nach', order: 0 }),
    ];
    const want = ['vor', 'x', 'a', 'b', 'y', 'c', 'z', 'nach'];
    expect(sortedItems(items, CAL).map((i) => i.id)).toEqual(want);
    expect(sortedItems([...items].reverse(), CAL).map((i) => i.id)).toEqual(want);
    expect(sortedItems([3, 7, 0, 5, 2, 6, 1, 4].map((k) => items[k] as TimelineItem), CAL).map((i) => i.id)).toEqual(want);
    expect(itemRanks(items, CAL).get('a')).toBe(2);
    expect(itemRanks([newItem('q', 0)], CAL).size).toBe(0);
  });

  it('nimmt beim Umdatieren von Hand die Reihenfolge weg, sonst nicht', () => {
    const i = newItem('a', at(5), { order: 4, title: 'a' });
    const t = { ...timeline(timelinePages()), items: [i] };
    expect(changeItem(t, 'a', { start: at(6) }).items[0]).not.toHaveProperty('order');
    expect(changeItem(t, 'a', { start: at(5), title: 'b' }).items[0]?.order).toBe(4);
    expect(moveItem(i, 0, 'l2').order).toBe(4);
    expect(moveItem(i, 1440)).not.toHaveProperty('order');
    expect(changeItem(changeItem(t, 'a', { start: at(6) }), 'a', { start: at(5), order: 4 }).items[0]).toEqual(i);
  });

  it('hält neue Felder wahlfrei und eine Kopie ohne Kennung', () => {
    expect(Object.keys(newItem('a', 0))).not.toContain('importId');
    const t = timeline(imported());
    expect(reviveTimeline(JSON.parse(JSON.stringify(t)))).toEqual(t);
    const copy = duplicateItem(t, card(imported(), 'hand').id, 'kopie');
    expect(copy.items.find((i) => i.id === 'kopie')).not.toHaveProperty('imported');
    const src = t.items.find((i) => i.importId === 'krieg') as TimelineItem;
    expect(duplicateItem(t, src.id, 'k2').items.find((i) => i.id === 'k2')).toMatchObject({ title: src.title, place: 'Nordfeld' });
    expect(duplicateItem(t, src.id, 'k2').items.find((i) => i.id === 'k2')).not.toHaveProperty('importId');
  });
});

describe('Für Claude kopieren', () => {
  const out = (pages: readonly Page[]) => ({ page: pages.find((p) => p.id === 'home') as Page, tabId: 'tab', timeline: timeline(pages), cal: CAL, get: (id: string) => pages.find((p) => p.id === id) });

  it('ergibt zurückgelesen null Änderungen – auch mit eigenen Karten, Doppelten und Handarbeit', () => {
    let pages = imported();
    expect(plan(read(timelineForClaude(out(pages))), pages, {}).pages).toEqual([]);
    pages = editCard(pages, 'krieg', { start: at(-2490, 4, 2), title: 'Mein Krieg', precision: 'day' });
    pages = editCard(pages, 'e1', { pageId: null });
    pages = edit(pages, 'alt', (p) => ({ ...p, title: 'Mein Name' }));
    pages = edit(pages, 'home', (p) => updateTimeline(p, 'tab', (t) => ({ ...t, items: [...t.items, newItem('uhr', at(3, 4, 5) + 90, { title: 'Hafenstadt', precision: 'time' }), newItem('ohne', at(3), { pageId: 'mono1' })] })));
    const p = plan(read(timelineToFile(out(pages))), pages, {});
    expect(p.rows.filter((r) => r.status !== 'same').map((r) => [r.entry.id, r.status, r.changes, r.conflicts])).toEqual([]);
    expect(p.pages).toEqual([]);
  });

  it('nimmt Geändertes und Neues aus der Antwort an', () => {
    const pages = imported();
    const answer = [{ id: 'hand', titel: 'Meine Karte', start: { jahr: 78 }, aktion: 'verknuepfen' }, { id: 'neues', titel: 'Ganz neu', start: 79, uebergeordnet: 'zeitalter-glut' }];
    const next = merge(pages, plan(read(answer), pages));
    expect(card(next, 'hand')).toMatchObject({ id: 'hand', title: 'Meine Karte', start: at(78), note: 'bleibt', importId: 'hand', pageId: null });
    expect(pageOf(next, 'neues').parentId).toBe(card(pages, 'zeitalter-glut').pageId);
  });
});

class Store implements CampaignStore {
  name = 'Probe';
  location = 'Speicher';
  saved = new Map<string, Page>();
  settings = new Map<string, string>();
  fail: 'pages' | 'setting' | null = null;
  async loadPages() { return [...this.saved.values()]; }
  async putPages(pages: Page[]) {
    if (this.fail === 'pages') throw new Error('Platte voll');
    for (const p of pages) this.saved.set(p.id, p);
  }
  async deletePages() {}
  async loadSetting(key: string) { return this.settings.get(key) ?? null; }
  async saveSetting(key: string, value: string) {
    if (this.fail === 'setting') throw new Error('Platte voll');
    this.settings.set(key, value);
  }
  async saveImage() { return 'x.png'; }
  imageUrl(f: string) { return f; }
  async close() {}
}
const workspace = (pages = timelinePages()) => {
  const store = new Store();
  for (const p of pages) store.saved.set(p.id, p);
  return { store, ws: new Workspace(store, pages, 10_000, { calendar: CAL, now: 0, previousNow: null, placeId: null }) };
};
const bare = (pages: readonly Page[]) => pages.map(({ updatedAt: _u, ...p }) => p).sort((a, b) => a.id.localeCompare(b.id));

describe('Anwenden und zurücknehmen', () => {
  it.each(['pages', 'setting'] as const)('verändert bei einem Fehler (%s) nichts', async (fail) => {
    const { store, ws } = workspace();
    store.settings.set('timeline-import.backup', '"alt"');
    const before = ws.all();
    store.fail = fail;
    await expect(runTimelineImport(ws, read(rawTimeline()), open, answers, env())).rejects.toThrow('Platte voll');
    expect(ws.all()).toEqual(before);
    expect([...store.saved.values()]).toEqual(before);
    expect(store.settings.get('timeline-import.backup')).toBe('"alt"');
    expect(ws.saveState).toBe('saved');
    store.fail = null;
    await runTimelineImport(ws, read(rawTimeline()), open, answers, env());
    expect(timeline(ws.all()).items).toHaveLength(67);
    expect(timeline([...store.saved.values()]).items).toHaveLength(67);
  });

  it('verliert nichts, was während des Schreibens entsteht, und schreibt nicht über Neueres', async () => {
    const { store, ws } = workspace();
    const old = ws.get('alt') as Page;
    const put = store.putPages.bind(store);
    store.putPages = async (pages) => {
      store.putPages = put;
      ws.update('alt', (p) => ({ ...p, summary: 'währenddessen' }));
      await put(pages);
    };
    await ws.commit([{ ...old, title: 'Neu' }]);
    expect(ws.get('alt')).toMatchObject({ title: 'Neu', summary: 'währenddessen' });
    await ws.flush();
    expect(store.saved.get('alt')).toMatchObject({ title: 'Neu', summary: 'währenddessen' });
    await expect(ws.commit([{ ...old, title: 'Veraltet' }], { expected: [old] })).rejects.toThrow('gerade geändert');
    expect(ws.get('alt')?.title).toBe('Neu');
  });

  it('nimmt alles zurück, auch nach einem Neustart; Angelegtes liegt im Papierkorb', async () => {
    const { store, ws } = workspace();
    await runTimelineImport(ws, read(rawTimeline()), open, answers, env());
    await runTimelineImport(ws, read(rawTimeline()), open, {}, env(2000));
    const again = new Workspace(store, [...store.saved.values()].map((p) => revivePage(JSON.parse(JSON.stringify(p))) as Page), 10_000, ws.world);
    expect((await loadTimelineBackup(again))?.title).toBe('Zeitleiste');
    const undo = await undoTimelineImport(again, 3000);
    expect(undo).toMatchObject({ kept: [], trashedPages: 62 });
    expect(bare(again.all().filter((p) => !p.id.startsWith('neu-')))).toEqual(bare(timelinePages()));
    const made = again.all().filter((p) => p.id.startsWith('neu-'));
    expect(made.every((p) => p.deletedAt === 3000)).toBe(true);
    expect(made.find((p) => p.title === 'Der lange Krieg')?.deletedRoot).toBe(false);
    expect(await undoTimelineImport(again, 4000)).toBeNull();
    // Danach wieder importierbar.
    await runTimelineImport(again, read(rawTimeline()), open, answers, env());
    expect(timeline(again.all()).items).toHaveLength(67);
  });

  it('behält beim Zurücknehmen, was seither geändert wurde, und sagt es', () => {
    const before = timelinePages();
    const p = plan(read(rawTimeline()), before);
    const backup = makeTimelineBackup(p, 1);
    let pages = merge(before, p);
    const battle = pageOf(pages, 'schlacht').id;
    const war = pageOf(pages, 'krieg').id;
    pages = edit(pages, battle, (x) => ({ ...x, content: para(txt('Weitergeschrieben.')) }));
    pages = edit(pages, 'alt', (x) => ({ ...x, content: para(txt('Mein Text.')) }));
    pages = editCard(pages, 'leuchtturm', { note: 'neue Notiz' });
    pages = editCard(pages, 'e7', { color: '#5f9e9a' });
    const kept7 = card(pages, 'e7').pageId;
    const undo = planTimelineUndo(backup as NonNullable<typeof backup>, pages, 5);
    const next = merge(pages, undo);
    const get = (id: string) => next.find((x) => x.id === id) as Page;
    expect(get(battle)).toMatchObject({ deletedAt: null });
    expect(get(war).deletedAt).toBeNull();
    expect(get(kept7 as string).deletedAt).toBeNull();
    expect(get('alt')).toMatchObject({ title: 'Alte Fassung' });
    expect(plainText(get('alt').content)).toBe('Mein Text.');
    expect(card(next, 'turm')).toMatchObject({ note: 'neue Notiz' });
    expect(card(next, 'turm')).not.toHaveProperty('importId');
    expect(card(next, 'turm')).not.toHaveProperty('place');
    expect(timeline(next).items.map((i) => i.title)).toEqual(['Eine eigene Karte', 'Bau des Leuchtturms', 'Ereignis 7']);
    expect(undo.kept).toEqual(['Karte „Ereignis 7“', 'Text von „Der große Umbruch“', 'Seite „Schlacht am Fluss“']);
    expect(undoText(undo)).toContain('Geblieben ist');
  });
});

it('bleibt mit 5000 Einträgen flott', () => {
  const list = Array.from({ length: 5000 }, (_, i) => ({ id: `m${i}`, titel: `Vorfall ${i}`, start: { jahr: (i * 37) % 900 - 300, monat: (i % 12) + 1 }, reihenfolge: i, text: `Absatz ${i} mit [[Vorfall ${i + 1}]].` }));
  const json = JSON.stringify(list);
  const t0 = performance.now();
  const p = plan(read(json), timelinePages());
  const pages = merge(timelinePages(), p);
  const t1 = performance.now();
  expect(p.created).toHaveLength(5000);
  expect(plan(read(json), pages).pages).toEqual([]);
  const t2 = performance.now();
  listEntries(CAL, timeline(pages).items);
  const t3 = performance.now();
  expect(t1 - t0).toBeLessThan(msLimit(4000));
  expect(t2 - t1).toBeLessThan(msLimit(2000));
  expect(t3 - t2).toBeLessThan(msLimit(400));
}, 60_000);
