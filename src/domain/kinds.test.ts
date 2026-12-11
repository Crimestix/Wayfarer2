import { describe, expect, it } from 'vitest';
import { categoriesShowing, categoryMembers, categoryPages, newCategory } from './home';
import {
  addKind,
  addMissingBlocks,
  assignCandidates,
  assignDoneText,
  assignSummaryText,
  clearLiveKinds,
  moveActiveRow,
  scrollToRow,
  impliedKindIds,
  isOfKind,
  kindLineage,
  kindOptions,
  kindWithSubKinds,
  kindsWithin,
  hasNoKind,
  pagesOfKind,
  planAssign,
  removeKind,
  selectRange,
  setKinds,
  toggleKind,
  undoAssign,
} from './kinds';
import { kindOf, kindsOf, newPage, pageFromTemplate } from './pages';
import { pagesOfTemplate, syncFromTemplate } from './templateSync';
import { buildTree, duplicate, purgeCleanup } from './tree';
import type { DocNode, Page, SidebarBlock } from './types';
import { revivePage } from '../storage/store';

// Erfundene Welt mit Platzhaltern – keine echten Namen.
const text: DocNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Eigener Text' }] }] };
const fields = (id: string, ...rows: [string, string][]): SidebarBlock => ({ id, kind: 'fields', rows: rows.map(([name, value], i) => ({ id: `${id}-r${i}`, name, value })) });
const meter = (id: string, label: string): SidebarBlock => ({ id, kind: 'meter', style: 'bar', label, value: 0, max: 10 });
const image = (id: string, file: string | null = null): SidebarBlock => ({ id, kind: 'image', file, caption: '' });

const tpl = (id: string, parentId: string | null, blocks: SidebarBlock[] = [], extra: Partial<Page> = {}): Page => ({
  ...newPage({ id, parentId, order: 1, now: 1, title: id, isTemplate: true }),
  blocks,
  ...extra,
});
const page = (id: string, extra: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId: null, order: 1, now: 1, title: id }), content: text, ...extra });

const siedlung = tpl('Siedlung', null, [image('s-bild'), fields('s-felder', ['Herrscher', ''], ['Einwohner', ''], ['Lage', 'unbekannt']), meter('s-wohl', 'Wohlstand')], {
  content: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Geschichte' }] }] },
  tabs: [{ id: 'tab-v', name: 'Viertel', content: text }],
});
const dorf = tpl('Dorf', 'Siedlung', [fields('d-felder', ['Einwohner', ''], ['Dorfvorsteher', ''])]);
const weiler = tpl('Weiler', 'Dorf');
const bund = tpl('Bund', null, [fields('b-felder', ['Herrscher', ''], ['Wahlspruch', ''])]);
const sippe = tpl('Sippe', null, [fields('f-felder', ['Wahlspruch', ''], ['Stammsitz', ''])]);

const base = (): Page[] => [
  siedlung,
  dorf,
  weiler,
  bund,
  sippe,
  page('Altfurt', { kindIds: ['Siedlung'] }),
  page('Birkenhain', { kindIds: ['Dorf'] }),
  page('Dreihof', { kindIds: ['Weiler'] }),
  page('Haus Eschen', { kindIds: ['Sippe', 'Bund'] }),
  page('Leerland'),
  page('Fort', { kindIds: ['Siedlung'], deletedAt: 5 }),
  page('Unterseite', { parentId: 'Leerland', aliases: ['der Hügel'] }),
];
const lookup = (pages: Page[]) => {
  const m = new Map(pages.map((p) => [p.id, p]));
  return (id: string) => m.get(id);
};
const ids = (ps: { id: string }[]) => ps.map((p) => p.id);
let n = 0;
const makeId = () => `neu${++n}`;

describe('Arten an einer Seite', () => {
  it('setzt mehrere Arten, wählt ab und doppelt nichts', () => {
    let p = page('a');
    p = addKind(p, 'Sippe');
    p = addKind(p, 'Bund');
    expect(addKind(p, 'Sippe')).toBe(p);
    expect(p.kindIds).toEqual(['Sippe', 'Bund']);
    p = toggleKind(p, 'Sippe');
    expect(p.kindIds).toEqual(['Bund']);
    p = toggleKind(p, 'Sippe');
    expect(p.kindIds).toEqual(['Bund', 'Sippe']);
    expect(removeKind(p, 'gibtsnicht')).toBe(p);
    expect(setKinds(p, ['Bund', 'Bund', '']).kindIds).toEqual(['Bund']);
    expect(setKinds(p, []).kindIds).toEqual([]);
    // Abwählen fasst nichts anderes an.
    expect(toggleKind(p, 'Bund')).toMatchObject({ content: text, blocks: [] });
  });

  it('gibt Vorlagen keine Art', () => {
    expect(setKinds(siedlung, ['Bund'])).toBe(siedlung);
    expect(kindsOf({ ...siedlung, kindIds: ['Bund'] }, lookup(base()))).toEqual([]);
  });

  it('zeigt nur Arten, deren Vorlage es noch gibt, die erste als Seitenart', () => {
    const all = base();
    const get = lookup(all);
    const p = page('x', { kindIds: ['fehlt', 'Bund', 'Sippe', 'Leerland'] });
    expect(ids(kindsOf(p, get))).toEqual(['Bund', 'Sippe']);
    expect(kindOf(p, get)?.id).toBe('Bund');
    expect(hasNoKind(page('y', { kindIds: ['fehlt'] }), get)).toBe(true);
    expect(hasNoKind(p, get)).toBe(false);
  });

  it('übernimmt die Art beim Anlegen aus einer Vorlage und beim Kopieren', () => {
    const p = pageFromTemplate(dorf, { id: 'p', parentId: null, order: 1, now: 2 }, makeId);
    expect(p.kindIds).toEqual(['Dorf']);
    expect(pageFromTemplate(dorf, { id: 't', parentId: null, order: 1, now: 2, isTemplate: true }, makeId).kindIds).toEqual([]);
    // Eine Kurzfassung der Vorlage kommt mit, wie ihr Text – sie ist auf der neuen Seite sichtbar und änderbar.
    expect(pageFromTemplate({ ...dorf, summary: 'Ein Dorf am Fluss' }, { id: 'q', parentId: null, order: 1, now: 2 }, makeId).summary).toBe('Ein Dorf am Fluss');
    const all = [...base(), page('Zwei', { kindIds: ['Sippe', 'Bund'], aliases: ['Zwilling'] })];
    const tree = buildTree(all);
    expect(duplicate(tree, 'Zwei', 9, makeId)[0]).toMatchObject({ kindIds: ['Sippe', 'Bund'], aliases: ['Zwilling'], placements: [] });
    expect(duplicate(tree, 'Zwei', 9, makeId, { asTemplate: true })[0]).toMatchObject({ kindIds: [], aliases: [], isTemplate: true });
  });
});

describe('Alte Daten', () => {
  it('liest die frühere einzelne Seitenart verlustfrei als erste Art', () => {
    const old = revivePage({ id: 'a', title: 'Alt', kindId: 'Siedlung' });
    expect(old).toMatchObject({ kindIds: ['Siedlung'], aliases: [], placements: [] });
    expect(old && 'kindId' in old).toBe(false);
    expect(revivePage({ id: 'a' })?.kindIds).toEqual([]);
    expect(revivePage({ id: 'a', kindId: null })?.kindIds).toEqual([]);
    expect(revivePage({ id: 'a', kindId: 'Siedlung', kindIds: ['Bund', 'Siedlung', 7] })?.kindIds).toEqual(['Siedlung', 'Bund']);
    expect(revivePage({ id: 'a', kindIds: ['Bund', 'Sippe'] })?.kindIds).toEqual(['Bund', 'Sippe']);
  });

  it('liest Zweitnamen und Verweis-Einträge fehlertolerant', () => {
    const p = revivePage({
      id: 'a',
      title: 'Alt',
      aliases: ['der Hügel', ' der  hügel ', 4, ''],
      placements: [{ id: 'v1', parentId: 'x' }, { id: 'v1', parentId: 'y' }, { parentId: 'z' }, 'kaputt', { id: 'v2', parentId: 'y', order: 3, label: 'Name', tabId: 't' }],
    });
    expect(p?.aliases).toEqual(['der Hügel']);
    expect(p?.placements).toEqual([
      { id: 'v1', parentId: 'x', order: 0, label: '', tabId: null },
      { id: 'v2', parentId: 'y', order: 3, label: 'Name', tabId: 't' },
    ]);
  });

  it('gleicht Vorlagenänderungen weiter nur für die eigene Vorlage an', () => {
    const all = base();
    expect(ids(pagesOfTemplate(all, 'Siedlung'))).toEqual(['Altfurt']);
    expect(ids(pagesOfTemplate(all, 'Bund'))).toEqual(['Haus Eschen']);
    const old = revivePage({ id: 'alt', kindId: 'Siedlung' }) as Page;
    expect(ids(pagesOfTemplate([old], 'Siedlung'))).toEqual(['alt']);
    expect(syncFromTemplate(siedlung, old, makeId, 9).changes).toBeGreaterThan(0);
  });
});

describe('Unterarten', () => {
  const all = base();
  const get = lookup(all);
  const tree = buildTree(all);

  it('kennt die Oberarten einer Art', () => {
    expect(ids(kindLineage('Weiler', get))).toEqual(['Weiler', 'Dorf', 'Siedlung']);
    expect(kindLineage('Leerland', get)).toEqual([]);
    expect(kindLineage('fehlt', get)).toEqual([]);
    expect(ids(kindWithSubKinds(tree, 'Siedlung'))).toEqual(['Siedlung', 'Dorf', 'Weiler']);
    expect(kindWithSubKinds(tree, 'Leerland')).toEqual([]);
  });

  it('lässt eine Seite der Unterart überall auch als Oberart gelten', () => {
    const hof = get('Dreihof') as Page;
    expect(isOfKind(hof, 'Weiler', get)).toBe(true);
    expect(isOfKind(hof, 'Dorf', get)).toBe(true);
    expect(isOfKind(hof, 'Siedlung', get)).toBe(true);
    expect(isOfKind(hof, 'Bund', get)).toBe(false);
    expect(isOfKind(get('Altfurt') as Page, 'Dorf', get)).toBe(false);
    expect([...impliedKindIds(hof, get)].sort()).toEqual(['Dorf', 'Siedlung', 'Weiler']);
    expect(kindsWithin(page('x', { kindIds: ['Bund', 'Weiler', 'Siedlung'] }), 'Siedlung', get)).toEqual(['Weiler', 'Siedlung']);
    expect(isOfKind(dorf, 'Siedlung', get)).toBe(false);
  });

  it('listet die Seiten einer Art samt Unterarten, ohne Papierkorb', () => {
    expect(ids(pagesOfKind(all, tree, 'Siedlung'))).toEqual(['Altfurt', 'Birkenhain', 'Dreihof']);
    expect(ids(pagesOfKind(all, tree, 'Dorf'))).toEqual(['Birkenhain', 'Dreihof']);
    expect(ids(pagesOfKind(all, tree, 'Weiler'))).toEqual(['Dreihof']);
    expect(ids(pagesOfKind(all, tree, 'Bund'))).toEqual(['Haus Eschen']);
    expect(pagesOfKind(all, tree, 'fehlt')).toEqual([]);
  });

  it('vergisst die Unterart nicht, wenn die Vorlage im Papierkorb liegt, zählt sie aber nicht', () => {
    const trashed = all.map((p) => (p.id === 'Dorf' || p.id === 'Weiler' ? { ...p, deletedAt: 7 } : p));
    const t2 = buildTree(trashed);
    expect(ids(pagesOfKind(trashed, t2, 'Siedlung'))).toEqual(['Altfurt']);
    expect(trashed.find((p) => p.id === 'Birkenhain')?.kindIds).toEqual(['Dorf']);
    // Wiederhergestellt gilt alles wieder.
    expect(ids(pagesOfKind(all, tree, 'Siedlung'))).toHaveLength(3);
  });

  it('ordnet die Arten fürs Menü: nach Name, Unterarten eingerückt', () => {
    expect(kindOptions(tree).map((o) => `${o.depth}:${o.kind.id}`)).toEqual(['0:Bund', '0:Siedlung', '1:Dorf', '2:Weiler', '0:Sippe']);
  });

  it('räumt Arten auf, deren Vorlage endgültig gelöscht wird', () => {
    const changed = purgeCleanup(all, ['Dorf', 'Weiler']);
    expect(changed.map((p) => [p.id, p.kindIds])).toEqual([
      ['Birkenhain', []],
      ['Dreihof', []],
    ]);
    expect(purgeCleanup(all, [])).toEqual([]);
  });
});

describe('Seitenwahl fürs Zuweisen', () => {
  const all = base();
  const tree = buildTree(all);

  it('bietet alle Seiten nach Titel, ohne Vorlagen und Papierkorb', () => {
    expect(ids(assignCandidates(all, tree))).toEqual(['Altfurt', 'Birkenhain', 'Dreihof', 'Haus Eschen', 'Leerland', 'Unterseite']);
  });

  it('filtert nach Suche (auch Zweitnamen), „ohne Art“ und „unter Seite“', () => {
    expect(ids(assignCandidates(all, tree, { query: 'ei' }))).toEqual(['Dreihof', 'Unterseite']);
    expect(ids(assignCandidates(all, tree, { query: 'HÜGEL' }))).toEqual(['Unterseite']);
    expect(ids(assignCandidates(all, tree, { withoutKind: true }))).toEqual(['Leerland', 'Unterseite']);
    expect(ids(assignCandidates(all, tree, { underId: 'Leerland' }))).toEqual(['Unterseite']);
    expect(ids(assignCandidates(all, tree, { underId: 'Leerland', query: 'x' }))).toEqual([]);
    const stale = [...all, page('Rest', { kindIds: ['fehlt'] })];
    expect(ids(assignCandidates(stale, buildTree(stale), { withoutKind: true }))).toContain('Rest');
  });

  it('wählt mit Umschalt-Klick den Bereich zwischen Anker und Ziel', () => {
    const v = ['a', 'b', 'c', 'd', 'e'];
    expect(selectRange(v, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(selectRange(v, 'd', 'b')).toEqual(['b', 'c', 'd']);
    expect(selectRange(v, null, 'c')).toEqual(['c']);
    expect(selectRange(v, 'weg', 'c')).toEqual(['c']);
    expect(selectRange(v, 'a', 'weg')).toEqual([]);
  });
});

describe('Viele Seiten zuweisen', () => {
  it('plant je Seite, was dazukommt, und fasst in Zahlen zusammen', () => {
    const all = base();
    const get = lookup(all);
    const chosen = ['Leerland', 'Unterseite', 'Altfurt', 'Haus Eschen', 'Fort', 'Dorf', 'Leerland'].map((id) => get(id) as Page);
    const plan = planAssign(siedlung, chosen, makeId, 50);
    expect(plan.items).toEqual([
      { pageId: 'Leerland', addsKind: true, blocks: 2, fields: 3 },
      { pageId: 'Unterseite', addsKind: true, blocks: 2, fields: 3 },
      { pageId: 'Altfurt', addsKind: false, blocks: 2, fields: 3 },
      { pageId: 'Haus Eschen', addsKind: true, blocks: 2, fields: 3 },
    ]);
    expect(plan.summary).toEqual({ selected: 4, pages: 3, already: 1, fields: 3, blocks: 2, changed: 4 });
    expect(assignSummaryText(plan.summary, 'Siedlung')).toBe(
      '3 Seiten bekommen die Art Siedlung (1 weitere hat sie schon); 3 Felder und 2 Bausteine kommen dazu. Dein Text bleibt unberührt.',
    );
    // Der Plan rechnet nur: die Seiten selbst sind unverändert.
    expect(get('Leerland')).toMatchObject({ kindIds: [], blocks: [] });
  });

  it('wendet nur auf die Seitenleiste an: Text, Reiter, Banner und Symbol bleiben', () => {
    const before = page('Neuort', { icon: 'star', banner: { file: 'b.png', offsetY: 20 }, tabs: [{ id: 't1', name: 'Notizen', content: text }] });
    const plan = planAssign(siedlung, [before], makeId, 50);
    const after = plan.changed[0] as Page;
    expect(after.kindIds).toEqual(['Siedlung']);
    expect(after.content).toBe(before.content);
    expect(after.tabs).toBe(before.tabs);
    expect(after.banner).toBe(before.banner);
    expect(after.icon).toBe('star');
    expect(after.title).toBe('Neuort');
    expect(after.updatedAt).toBe(50);
    expect(after.blocks.map((b) => b.kind)).toEqual(['image', 'fields', 'meter']);
    expect(after.blocks.map((b) => b.sourceId)).toEqual(['s-bild', 's-felder', 's-wohl']);
    const f = after.blocks[1] as Extract<SidebarBlock, { kind: 'fields' }>;
    expect(f.rows.map((r) => [r.name, r.value])).toEqual([['Herrscher', ''], ['Einwohner', ''], ['Lage', 'unbekannt']]);
    expect(f.rows.every((r) => !r.id.startsWith('s-felder'))).toBe(true);
  });

  it('überschreibt und löscht nichts Vorhandenes', () => {
    const own = [fields('eigen', ['herrscher', 'Die Alte'], ['Notiz', 'bleibt']), meter('m', 'wohlstand'), image('bild', 'foto.png')];
    const before = page('Alt', { blocks: [...own.map((b) => (b.kind === 'meter' ? { ...b, value: 7, max: 20 } : b))] });
    const plan = planAssign(siedlung, [before], makeId, 50);
    const after = plan.changed[0] as Page;
    // Bild und Meter gibt es schon – nichts kommt doppelt, Einrichtung und Werte bleiben.
    expect(after.blocks.map((b) => b.kind)).toEqual(['fields', 'meter', 'image']);
    expect(after.blocks[1]).toEqual(before.blocks[1]);
    expect(after.blocks[2]).toEqual(before.blocks[2]);
    const f = after.blocks[0] as Extract<SidebarBlock, { kind: 'fields' }>;
    expect(f.rows.map((r) => [r.name, r.value])).toEqual([['herrscher', 'Die Alte'], ['Notiz', 'bleibt'], ['Einwohner', ''], ['Lage', 'unbekannt']]);
    expect(plan.items[0]).toEqual({ pageId: 'Alt', addsKind: true, blocks: 0, fields: 2 });
    expect(assignSummaryText(plan.summary, 'Siedlung')).toBe('1 Seite bekommt die Art Siedlung; 2 Felder kommen dazu. Dein Text bleibt unberührt.');
  });

  it('bringt bei zwei Arten beide Feldsätze, gleichnamige Felder nur einmal', () => {
    const first = planAssign(bund, [page('Haus')], makeId, 50).changed[0] as Page;
    const second = planAssign(sippe, [first], makeId, 51);
    const after = second.changed[0] as Page;
    expect(after.kindIds).toEqual(['Bund', 'Sippe']);
    const rows = after.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows.map((r) => r.name) : []));
    expect(rows).toEqual(['Herrscher', 'Wahlspruch', 'Stammsitz']);
    expect(second.items[0]).toMatchObject({ fields: 1, blocks: 0 });
    // Gibt es schon alle Felder, kommt kein leerer Feldblock dazu.
    const third = planAssign(tpl('Doppel', null, [fields('x', ['wahlspruch', ''], ['STAMMSITZ', ''])]), [after], makeId, 52);
    expect((third.changed[0] as Page).blocks).toBe(after.blocks);
    expect(third.summary).toMatchObject({ pages: 1, fields: 0, blocks: 0 });
  });

  it('gibt der Unterart nur die Felder ihrer eigenen Vorlage', () => {
    const after = planAssign(dorf, [page('Hof')], makeId, 50).changed[0] as Page;
    expect(after.kindIds).toEqual(['Dorf']);
    expect(after.blocks.flatMap((b) => (b.kind === 'fields' ? b.rows.map((r) => r.name) : []))).toEqual(['Einwohner', 'Dorfvorsteher']);
    expect(isOfKind(after, 'Siedlung', lookup([...base(), after]))).toBe(true);
  });

  it('ändert beim zweiten Zuweisen nichts mehr', () => {
    const once = planAssign(siedlung, [page('Ort')], makeId, 50).changed[0] as Page;
    const again = planAssign(siedlung, [once], makeId, 60);
    expect(again.changed).toEqual([]);
    expect(again.summary).toEqual({ selected: 1, pages: 0, already: 1, fields: 0, blocks: 0, changed: 0 });
    expect(assignSummaryText(again.summary, 'Siedlung')).toBe('Die gewählte Seite hat die Art Siedlung schon. Dein Text bleibt unberührt.');
    expect(assignSummaryText(planAssign(siedlung, [], makeId, 1).summary, 'Siedlung')).toBe('Noch keine Seite gewählt.');
  });

  it('weist nichts zu, wenn die Art keine (lebende) Vorlage ist', () => {
    expect(planAssign(page('Leer'), [page('a')], makeId, 1).changed).toEqual([]);
    expect(planAssign({ ...siedlung, deletedAt: 3 }, [page('a')], makeId, 1).summary.selected).toBe(0);
  });

  it('ergänzt eine leere Skala und erkennt vorhandene am Schlüssel', () => {
    const scale: SidebarBlock = { id: 'sk', kind: 'scale', key: 'k1', title: 'Haltung', steps: ['a', 'b', 'c'], value: 1, from: '#111111', to: '#222222' } as SidebarBlock;
    const add = addMissingBlocks([scale], [], makeId);
    expect(add.newBlocks[0]).toMatchObject({ kind: 'scale', key: 'k1', value: null, sourceId: 'sk' });
    const own = { ...scale, id: 'meins', title: 'Anders', value: 2 } as SidebarBlock;
    const none = addMissingBlocks([scale], [own], makeId);
    expect(none.blocks).toEqual([own]);
    expect(none.newBlocks).toEqual([]);
  });
});

describe('Zuweisen zurücknehmen', () => {
  it('nimmt Art und leere Bausteine wieder weg', () => {
    const before = [page('Eins'), page('Zwei', { blocks: [fields('eigen', ['Herrscher', 'X'])], kindIds: ['Bund'] })];
    const plan = planAssign(siedlung, before, makeId, 50);
    const get = lookup(plan.changed);
    const back = undoAssign(plan.undo, get, 60);
    expect(back.map((p) => [p.id, p.kindIds, p.blocks, p.updatedAt])).toEqual([
      ['Eins', [], [], 60],
      ['Zwei', ['Bund'], before[1]?.blocks, 60],
    ]);
    expect(back[0]?.content).toBe(text);
  });

  it('lässt stehen, was inzwischen ausgefüllt oder geändert wurde', () => {
    const plan = planAssign(siedlung, [page('Eins', { blocks: [fields('eigen', ['Notiz', 'alt'])] })], makeId, 50);
    const applied = plan.changed[0] as Page;
    const edited: Page = {
      ...applied,
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Inzwischen weitergeschrieben' }] }] },
      blocks: applied.blocks.map((b) => {
        if (b.kind === 'fields') return { ...b, rows: b.rows.map((r) => (r.name === 'Einwohner' ? { ...r, value: '300' } : r.name === 'Lage' ? { ...r, name: 'Gegend' } : r)) };
        if (b.kind === 'image') return { ...b, file: 'neu.png' };
        return b;
      }),
    };
    const back = undoAssign(plan.undo, lookup([edited]), 60)[0] as Page;
    expect(back.kindIds).toEqual([]);
    expect(back.content).toBe(edited.content);
    expect(back.blocks.map((b) => b.kind)).toEqual(['image', 'fields']);
    const f = back.blocks[1] as Extract<SidebarBlock, { kind: 'fields' }>;
    expect(f.rows.map((r) => [r.name, r.value])).toEqual([['Notiz', 'alt'], ['Einwohner', '300'], ['Gegend', 'unbekannt']]);
  });

  it('behält einen neuen Feldblock, solange darin etwas ausgefüllt ist', () => {
    const plan = planAssign(bund, [page('Eins')], makeId, 50);
    const applied = plan.changed[0] as Page;
    const edited = { ...applied, blocks: applied.blocks.map((b) => (b.kind === 'fields' ? { ...b, rows: b.rows.map((r) => (r.name === 'Wahlspruch' ? { ...r, value: 'Immer weiter' } : r)) } : b)) };
    const back = undoAssign(plan.undo, lookup([edited]), 60)[0] as Page;
    expect(back.blocks).toHaveLength(1);
    expect((back.blocks[0] as Extract<SidebarBlock, { kind: 'fields' }>).rows.map((r) => r.name)).toEqual(['Wahlspruch']);
  });

  it('nimmt die Art nicht weg, wenn die Seite sie schon vorher hatte', () => {
    const plan = planAssign(siedlung, [page('Eins', { kindIds: ['Siedlung'] })], makeId, 50);
    const back = undoAssign(plan.undo, lookup(plan.changed), 60)[0] as Page;
    expect(back.kindIds).toEqual(['Siedlung']);
    expect(back.blocks).toEqual([]);
  });

  it('übergeht Seiten, die es nicht mehr gibt, und ändert nichts ohne Grund', () => {
    const plan = planAssign(siedlung, [page('Eins')], makeId, 50);
    expect(undoAssign(plan.undo, () => undefined, 60)).toEqual([]);
    const reverted = undoAssign(plan.undo, lookup(plan.changed), 60);
    expect(undoAssign(plan.undo, lookup(reverted), 70)).toEqual([]);
  });
});

describe('Kategorien der Startseite als Sicht auf eine Art', () => {
  const all = base();
  const get = lookup(all);

  it('zeigt bei einer Vorlage Handliste und alle Seiten der Art samt Unterarten', () => {
    const cat = { ...newCategory('k'), templateId: 'Siedlung', pageIds: ['Leerland', 'Altfurt', 'Fort', 'Siedlung', 'fehlt'] };
    expect(categoryMembers(cat, all, get).map((m) => [m.page.id, m.byHand, m.byKind])).toEqual([
      ['Altfurt', true, true],
      ['Birkenhain', false, true],
      ['Dreihof', false, true],
      ['Leerland', true, false],
    ]);
    expect(ids(categoryPages(cat, get, all))).toEqual(['Altfurt', 'Birkenhain', 'Dreihof', 'Leerland']);
    // Ohne die Seitenliste bleibt es bei der Handliste (früheres Verhalten).
    expect(ids(categoryPages(cat, get))).toEqual(['Altfurt', 'Leerland']);
  });

  it('lässt Kategorien ohne Vorlage reine Handlisten sein', () => {
    const cat = { ...newCategory('k'), pageIds: ['Leerland', 'Dreihof'] };
    expect(categoryMembers(cat, all, get).map((m) => [m.page.id, m.byHand, m.byKind])).toEqual([
      ['Dreihof', true, false],
      ['Leerland', true, false],
    ]);
  });

  it('fällt auf die Handliste zurück, wenn die Vorlage im Papierkorb liegt – nichts geht verloren', () => {
    const gone = all.map((p) => (p.id === 'Siedlung' ? { ...p, deletedAt: 3 } : p));
    const cat = { ...newCategory('k'), templateId: 'Siedlung', pageIds: ['Leerland'] };
    expect(ids(categoryPages(cat, lookup(gone), gone))).toEqual(['Leerland']);
    expect(cat.templateId).toBe('Siedlung');
  });

  it('zeigt nach dem Zuweisen an der Kategorie die neuen Seiten', () => {
    const cat = { ...newCategory('k'), templateId: 'Bund' };
    const plan = planAssign(bund, [get('Leerland') as Page], makeId, 50);
    const next = all.map((p) => plan.changed.find((c) => c.id === p.id) ?? p);
    expect(ids(categoryPages(cat, lookup(next), next))).toEqual(['Haus Eschen', 'Leerland']);
    const undone = undoAssign(plan.undo, lookup(next), 60);
    const prev = next.map((p) => undone.find((c) => c.id === p.id) ?? p);
    expect(ids(categoryPages(cat, lookup(prev), prev))).toEqual(['Haus Eschen']);
  });

  it('nennt die Kategorien, in denen eine Seite erscheint', () => {
    const cats = [
      { ...newCategory('a'), templateId: 'Siedlung' },
      { ...newCategory('b'), pageIds: ['Dreihof'] },
      { ...newCategory('c'), templateId: 'Bund' },
    ];
    expect(categoriesShowing(cats, get('Dreihof') as Page, get).map((c) => c.id)).toEqual(['a', 'b']);
    expect(categoriesShowing(cats, get('Leerland') as Page, get)).toEqual([]);
  });
});

describe('Meldung nach dem Zuweisen', () => {
  const base = { selected: 3, pages: 0, already: 0, fields: 0, blocks: 0, changed: 0 };
  it('nennt, wie viele Seiten die Art jetzt haben', () => {
    expect(assignDoneText({ ...base, pages: 3, changed: 3 }, 'Siedlung')).toBe('3 Seiten haben jetzt die Art Siedlung.');
    expect(assignDoneText({ ...base, pages: 1, changed: 1 }, 'Siedlung')).toBe('1 Seite hat jetzt die Art Siedlung.');
  });
  it('sagt es eigens, wenn nur Felder dazukamen oder nichts geschah', () => {
    expect(assignDoneText({ ...base, already: 3, changed: 2 }, 'Siedlung')).toBe('Auf 2 Seiten sind fehlende Felder der Art Siedlung dazugekommen.');
    expect(assignDoneText({ ...base, already: 3 }, 'Siedlung')).toBe('Nichts geändert.');
  });
});

describe('„Keine Art“ lässt ruhende Arten stehen', () => {
  it('wählt nur Arten ab, deren Vorlage es gerade gibt', () => {
    const all = base().map((p) => (p.id === 'Sippe' ? { ...p, deletedAt: 7 } : p));
    const get = lookup(all);
    const haus = get('Haus Eschen') as Page;
    const cleared = clearLiveKinds(haus, get);
    expect(cleared.kindIds).toEqual(['Sippe']);
    // Nur noch eine ruhende Art: nichts zu tun, dieselbe Seite kommt zurück.
    expect(clearLiveKinds(cleared, get)).toBe(cleared);
    // Kommt die Vorlage aus dem Papierkorb zurück, gilt die Art wieder.
    expect(ids(kindsOf(cleared, lookup(base())))).toEqual(['Sippe']);
  });
});

describe('Zuweisen und Angleichen ordnen Bausteine gleich zu', () => {
  const m = (id: string, label: string, value: number, max: number): SidebarBlock => ({ id, kind: 'meter', style: 'bar', label, value, max });
  const assign = (kind: Page, p: Page): Page => planAssign(kind, [p], makeId, 5).changed[0] ?? p;

  it('ein eigener Meter mit anderem Namen wird beim Angleichen nicht überschrieben', () => {
    const kind = tpl('Ansehen', null, [m('t-ruf', 'Ruf', 0, 10)]);
    const own = page('Ort', { blocks: [m('wohl', 'Wohlstand', 80, 100), m('ruf', 'Ruf', 4, 10)] });
    const assigned = assign(kind, own);
    expect(assigned.blocks).toEqual(own.blocks);
    const synced = syncFromTemplate(kind, assigned, makeId, 9);
    expect(synced.changes).toBe(0);
    expect(synced.page.blocks.map((b) => (b.kind === 'meter' ? [b.label, b.value, b.max] : null))).toEqual([['Wohlstand', 80, 100], ['Ruf', 4, 10]]);
    // Ein Meter ganz anderen Namens gilt nie als derselbe: der fehlende kommt dazu, der eigene bleibt.
    const other = syncFromTemplate(kind, page('Ort2', { kindIds: ['Ansehen'], blocks: [m('wohl', 'Wohlstand', 80, 100)] }), makeId, 9);
    expect(other.page.blocks.map((b) => (b.kind === 'meter' ? [b.label, b.value, b.max] : null))).toEqual([['Ruf', 0, 10], ['Wohlstand', 80, 100]]);
  });

  it('zwei Arten in einem gemeinsamen Feldblock: beide angleichen legt nichts doppelt an', () => {
    const a = tpl('A', null, [fields('a1', ['Herrscher', ''])]);
    const b = tpl('B', null, [fields('b1', ['Wappen', ''])]);
    let p = page('Ort', { blocks: [fields('own', ['Einwohner', '500'])] });
    p = assign(b, assign(a, p));
    expect(p.blocks).toHaveLength(1);
    const afterA = syncFromTemplate(a, p, makeId, 9);
    const afterB = syncFromTemplate(b, afterA.page, makeId, 9);
    expect(afterA.changes + afterB.changes).toBe(0);
    expect(afterB.page.blocks).toHaveLength(1);
    expect(afterB.page.blocks.flatMap((x) => (x.kind === 'fields' ? x.rows.map((r) => r.name) : []))).toEqual(['Einwohner', 'Herrscher', 'Wappen']);
  });

  it('gleichnamiges Feld der zweiten Art kommt auch beim Angleichen kein zweites Mal', () => {
    const a = tpl('A', null, [fields('a1', ['Name', ''], ['Alter', ''])]);
    const b = tpl('B', null, [fields('b1', ['Name', ''], ['Wappen', ''])]);
    const p = assign(b, pageFromTemplate(a, { id: 'Ort', parentId: null, order: 1, now: 1 }, makeId));
    const names = (x: Page) => x.blocks.flatMap((blk) => (blk.kind === 'fields' ? blk.rows.map((r) => r.name) : []));
    expect(names(p)).toEqual(['Name', 'Alter', 'Wappen']);
    for (const kind of [a, b]) {
      const r = syncFromTemplate(kind, p, makeId, 9);
      expect(r.changes).toBe(0);
      expect(names(r.page)).toEqual(['Name', 'Alter', 'Wappen']);
    }
  });

  it('Feld in einem anderen eigenen Feldblock gilt auch beim Angleichen als vorhanden', () => {
    const kind = tpl('K', null, [fields('k1', ['Einwohner', ''], ['Wappen', ''])]);
    const p = assign(kind, page('Ort', { blocks: [fields('f1', ['Herrscher', 'x']), fields('f2', ['Einwohner', '9'])] }));
    const r = syncFromTemplate(kind, p, makeId, 9);
    expect(r.changes).toBe(0);
    expect(r.page.blocks.flatMap((x) => (x.kind === 'fields' ? x.rows.map((row) => row.name) : []))).toEqual(['Herrscher', 'Wappen', 'Einwohner']);
  });

  it('Meter der anderen Art mit gleicher Beschriftung bleibt der einzige und behält seine Herkunft', () => {
    const a = tpl('A', null, [m('a-ruf', 'Ruf', 0, 20)]);
    const b = tpl('B', null, [m('b-ruf', 'Ruf', 0, 10)]);
    const p = assign(a, pageFromTemplate(b, { id: 'Ort', parentId: null, order: 1, now: 1 }, makeId));
    const r = syncFromTemplate(a, p, makeId, 9);
    expect(r.changes).toBe(0);
    expect(r.page.blocks).toHaveLength(1);
    expect(r.page.blocks[0]).toMatchObject({ label: 'Ruf', max: 10, sourceId: 'b-ruf' });
  });
});

describe('Tastatur in der Liste „Seiten zuweisen“', () => {
  it('bewegt die aktive Zeile und bleibt in den Grenzen', () => {
    expect(moveActiveRow(-1, 'ArrowDown', 5, 3)).toBe(0);
    expect(moveActiveRow(-1, 'ArrowUp', 5, 3)).toBe(4);
    expect(moveActiveRow(4, 'ArrowDown', 5, 3)).toBe(4);
    expect(moveActiveRow(0, 'ArrowUp', 5, 3)).toBe(0);
    expect(moveActiveRow(1, 'PageDown', 10, 3)).toBe(4);
    expect(moveActiveRow(1, 'PageUp', 10, 3)).toBe(0);
    expect(moveActiveRow(3, 'Home', 10, 3)).toBe(0);
    expect(moveActiveRow(3, 'End', 10, 3)).toBe(9);
    expect(moveActiveRow(3, 'x', 10, 3)).toBeNull();
    expect(moveActiveRow(0, 'ArrowDown', 0, 3)).toBeNull();
  });
  it('rollt nur, wenn die Zeile nicht ganz zu sehen ist', () => {
    expect(scrollToRow(2, 0, 320, 32)).toBe(0);
    expect(scrollToRow(10, 0, 320, 32)).toBe(32);
    expect(scrollToRow(1, 100, 320, 32)).toBe(32);
    expect(scrollToRow(-1, 100, 320, 32)).toBe(100);
  });
});
