import { describe, expect, it } from 'vitest';
import { exportCounts, buildTextExport, defaultExportOptions } from './textExport';
import { inlineBlock } from './blocks';
import type { CharDoc, CharEntries, Json, LostValue } from './charDoc';
import { charPages, freshOffers, knownRevs, pendingPushes, unsecuredChars } from './charLink';
import { partyOffers } from './charPage';
import { addGroupItem, bookCoins, editNote, groupView, newNote, newQuest, removeNote, setItemQty, addStep, type Booker } from './group';
import {
  ackGroup, applyGroup, commitGroup, GROUP_BLOCK_ID, GROUP_PAGE_ID, groupHello, groupHistoryRows, groupLost, groupPushes, groupRevAt, groupStuck, newGroupPage, ownGroupBlock, refuseGroup, reviveGroupBlock,
} from './groupPage';
import { lifeOfPage } from './desk';
import { panelTitle } from './table';
import { newPage } from './pages';
import { GROUP_DOC } from './playerProtocol';
import { acceptPush, groupReply, type Who } from './playerTable';
import { EMPTY_STORY } from './questions';
import { rulesPagesOf } from './rulesRelease';
import { searchPages } from './search';
import { EMPTY_LOG } from './sessionLog';
import { addItemChanges, stampChanges, type CharChanges } from './sheet';
import type { DocNode, Page } from './types';

let n = 0;
const sl: Booker = { who: 'Spielleitung', id: () => `b${++n}` };
const at = (changes: CharChanges, t: number, by = 'g1'): CharEntries => stampChanges(changes, { at: t, n: 0, by });
const en = (v: Json, t: number, by = 'g1') => ({ v, s: { at: t, n: 0, by } });
const fresh = (table = 'tischA'): Page => newGroupPage({ table, order: 3, now: 1 });
const block = (p: Page | undefined) => ownGroupBlock(p)!;
const e = (p: Page) => block(p).group.e;

/** Ein Tisch beim Dienst (dieselben Regeln wie der echte), an dem Weltwerk und ein Spieler schreiben. */
class Table {
  doc: CharDoc | null = null;
  constructor(readonly id: string) {}
  push(entries: CharEntries, who: Who) {
    const r = acceptPush(this.doc, { t: 'push', char: GROUP_DOC, e: entries }, who, 1e6);
    if (r.write) this.doc = r.stored;
    return r;
  }
  /** Weltwerk verbindet sich, holt und bringt alles. */
  meet(page: Page | undefined): Page {
    let p = groupHello(page, this.id, this.doc?.rev ?? 0);
    const reply = groupReply(Math.max(0, groupRevAt(p, this.id)), this.doc);
    if (reply) p = applyGroup(p ?? fresh(this.id), reply, this.id).page;
    return this.flush(p!);
  }
  flush(p: Page): Page {
    for (const m of groupPushes(p)) {
      const r = this.push(m.e, { role: 'sl' });
      if (r.ack) p = ackGroup(p, r.ack.acked);
      if (r.broadcast) p = applyGroup(p, r.broadcast, this.id).page;
      if (r.refused) p = refuseGroup(p, r.refused.paths);
    }
    return p;
  }
}
const player: Who = { role: 'player', id: 'sp1' };

describe('Seite der Gruppe', () => {
  it('ist eine Seite im Bereich „Gruppe“ und gilt nirgends als Figur oder Regel', () => {
    const p = applyGroup(fresh(), { rev: 1, e: at(newNote('n1', sl, { title: 'Losung' }), 5), full: true }, 'tischA').page;
    expect([p.id, p.area, p.title]).toEqual([GROUP_PAGE_ID, 'party', 'Gruppe']);
    expect(charPages([p])).toEqual([]);
    expect(knownRevs([p])).toEqual({});
    expect(pendingPushes([commitGroup(p, at({ 'note/n1/text': 'x' }, 9, 'sl'))])).toEqual([]);
    expect(unsecuredChars({}, [p])).toEqual([]);
    expect(partyOffers([], [p])).toEqual([]);
    expect(freshOffers([], [p], [])).toEqual([]);
    expect(lifeOfPage(p, [])).toBeNull();
    expect(rulesPagesOf([p])).toEqual([]);
    expect(panelTitle({ kind: 'block', pageId: p.id, blockId: GROUP_BLOCK_ID }, () => p)).toBe('Gruppe · Inventar, Quests, Notizen');
  });

  it('lässt Titel und Text des Spielleiters in Ruhe und schickt sie nie hinaus', () => {
    const own: DocNode = { type: 'paragraph', content: [{ type: 'text', text: 'Nur für mich' }] };
    let p: Page = { ...fresh(), title: 'Die Bande' };
    p = { ...p, content: { ...p.content, content: [own, ...p.content.content!] } };
    p = commitGroup(applyGroup(p, { rev: 1, e: at(newNote('n1', sl, { text: 'Hallo' }), 5), full: true }, 'tischA').page, at(editNote('n1', { text: 'Neu' }), 9, 'sl'));
    expect(p.title).toBe('Die Bande');
    expect(p.content.content![0]).toBe(own);
    expect(JSON.stringify(groupPushes(p))).not.toContain('Nur für mich');
    expect(Object.keys(groupPushes(p)[0]!.e)).toEqual(['note/n1/text']);
  });

  it('eine Kopie anderswo ist nur ein Schnappschuss', () => {
    const p = fresh();
    expect(ownGroupBlock({ ...p, id: 'kopie' })).toBeUndefined();
  });
});

describe('Abgleich', () => {
  it('nimmt Teile nur lückenlos an und holt sonst alles', () => {
    const p = applyGroup(fresh(), { rev: 4, e: at({ 'note/a/text': 'eins' }, 1), full: true }, 'tischA').page;
    const five = applyGroup(p, { rev: 5, e: at({ 'note/b/text': 'zwei' }, 2), full: false }, 'tischA');
    expect([five.needsFull, block(five.page).group.rev]).toEqual([false, 5]);
    const eight = applyGroup(five.page, { rev: 8, e: at({ 'note/c/text': 'drei' }, 3), full: false }, 'tischA');
    expect([eight.needsFull, block(eight.page).group.rev]).toEqual([true, 5]);
    expect(e(eight.page)['note/c/text']?.v).toBe('drei');
    expect(applyGroup(five.page, { rev: 6, e: {}, full: false }, 'tischB').needsFull).toBe(true);
  });

  it('bringt einen gelöschten Baustein zurück und holt dann den ganzen Stand', () => {
    const gone: Page = { ...fresh(), content: { type: 'doc', content: [{ type: 'paragraph' }] } };
    const r = applyGroup(gone, { rev: 9, e: at({ 'note/a/text': 'eins' }, 1), full: false }, 'tischA');
    expect([r.needsFull, block(r.page).group.rev, r.page.content.content!.length]).toEqual([true, 0, 2]);
  });

  it('ein ack leert nur den Ausgang, der Stand bleibt', () => {
    const p = commitGroup(fresh(), at({ 'note/a/text': 'eins' }, 5, 'sl'));
    const later = commitGroup(p, at({ 'note/a/text': 'zwei' }, 9, 'sl'));
    expect(block(ackGroup(later, { 'note/a/text': { at: 5, n: 0, by: 'sl' } })).outbox).toEqual({ 'note/a/text': en('zwei', 9, 'sl') });
    const done = block(ackGroup(p, { 'note/a/text': { at: 5, n: 0, by: 'sl' } }));
    expect([done.outbox, done.group.rev]).toEqual([undefined, 0]);
  });

  it('schickt nichts doppelt, was schon unterwegs ist', () => {
    const p = commitGroup(fresh(), at({ 'note/a/text': 'eins', 'note/b/text': 'b' }, 5, 'sl'));
    expect(groupPushes(p, { 'note/a/text': { at: 5, n: 0, by: 'sl' } }).map((m) => Object.keys(m.e))).toEqual([['note/b/text']]);
  });

  it('Abgelehntes bleibt auf der Seite und wird beim nächsten Verbinden noch einmal versucht', () => {
    const p = refuseGroup(commitGroup(fresh(), at({ 'note/a/text': 'eins' }, 5, 'sl')), ['note/a/text']);
    expect([block(p).outbox, e(p)['note/a/text']?.v, groupStuck(block(p))]).toEqual([undefined, 'eins', ['note/a/text']]);
    const again = groupHello(p, 'tischA', 0)!;
    expect(Object.keys(block(again).outbox!)).toEqual(['note/a/text']);
    expect(groupStuck(block(again))).toEqual([]);
    const huge = refuseGroup(commitGroup(fresh(), at({ 'note/a/text': 'x'.repeat(70_000) }, 5, 'sl')), []);
    expect(groupHello(huge, 'tischA', 0)).toBe(huge);
  });
});

describe('Neuer Tisch', () => {
  const filled = (): { a: Table; p: Page } => {
    const a = new Table('tischA');
    a.push(at({ ...addGroupItem({}, addItemChanges('seil', 'Seil'), 3, { ...sl, who: 'Rabe' }), ...bookCoins({}, 'in', { cp: 0, sp: 0, ep: 0, gp: 40, pp: 0 }, sl) }, 10), player);
    const p = a.meet(undefined);
    return { a, p: a.flush(commitGroup(p, at(newQuest('q1', 'Der Turm', sl), 20, 'sl'))) };
  };

  it('bekommt den ganzen Stand, ohne dass Mengen sich verdoppeln', () => {
    const { a, p } = filled();
    expect([groupRevAt(p, 'tischA'), block(p).outbox]).toEqual([a.doc!.rev, undefined]);
    const b = new Table('tischB');
    const q = b.meet(p);
    expect(b.doc!.e).toEqual(e(p));
    expect([block(q).table, groupRevAt(q, 'tischB'), groupRevAt(q, 'tischA')]).toEqual(['tischB', b.doc!.rev, -1]);
    expect(groupView(e(b.meet(q))).items[0]?.qty).toBe(3);
  });

  it('verschmilzt mit dem, was dort schon steht – auch wenn dessen Stand zufällig gleich weit ist', () => {
    const { p } = filled();
    const b = new Table('tischB');
    for (let i = 0; i < block(p).group.rev; i++) b.push(at({ [`note/x${i}/text`]: `Notiz ${i}` }, 30 + i), player);
    expect(b.doc!.rev).toBe(block(p).group.rev);
    const q = b.meet(p);
    expect(groupView(e(q)).notes.length).toBe(block(p).group.rev);
    expect(b.doc!.e).toEqual(e(q));
    expect(groupView(b.doc!.e).purseText).toBe('40 GM');
  });

  it('ein geleerter Tisch bekommt alles wieder', () => {
    const { a, p } = filled();
    a.doc = null;
    a.meet(p);
    expect(a.doc!.e).toEqual(e(p));
  });
});

describe('Verlauf', () => {
  it('merkt sich verdrängten Text, aber keine Buchungen und kein bloßes Weiterschreiben', () => {
    let p = applyGroup(fresh(), { rev: 1, e: at({ ...newNote('a', sl, { title: 'Wirt', text: 'Er lügt' }), 'mv/seil/k1': { n: 1, who: 'Rabe', why: 'new' } }, 5), full: true }, 'tischA').page;
    p = commitGroup(p, at({ 'note/a/text': 'Er lügt immer', 'mv/seil/k1': { n: 1, who: 'Eule', why: 'new' }, 'note/a/pin': true }, 6, 'sl'));
    expect(block(p).history).toEqual([]);
    p = commitGroup(p, at({ 'note/a/text': 'Ganz anders' }, 7, 'sl'));
    expect(block(p).history.map((l) => l.v)).toEqual(['Er lügt immer']);
    const lost: LostValue[] = [{ path: 'note/a/text', v: 'Vom Handy', s: { at: 6, n: 1, by: 'g1' }, replacedAt: 7 }];
    const q = groupLost(p, lost);
    expect(block(q).history).toHaveLength(2);
    expect(groupLost(q, lost)).toBe(q);
    expect(groupHistoryRows(block(q).history, e(q)).map((r) => [r.what, r.value])).toContainEqual(['Notiz · Wirt · Text', 'Vom Handy']);
  });

  it('holt eine entfernte Notiz als Ganzes zurück', () => {
    let p = applyGroup(fresh(), { rev: 1, e: at({ ...newNote('a', { ...sl, who: 'Rabe' }, { title: 'Wirt', text: 'Er lügt' }), 'note/a/pin': true }, 5), full: true }, 'tischA').page;
    p = commitGroup(p, at(removeNote(e(p), 'a'), 9, 'sl'));
    expect(groupView(e(p)).notes).toEqual([]);
    const rows = groupHistoryRows(block(p).history, e(p));
    expect(rows.map((r) => [r.what, r.value, r.same])).toEqual([['Notiz', 'Wirt (entfernt)', false]]);
    p = commitGroup(p, at(Object.fromEntries(rows[0]!.lost.map((l) => [l.path, l.v])), 12, 'sl'));
    expect(groupView(e(p)).notes[0]).toMatchObject({ title: 'Wirt', text: 'Er lügt', by: 'Rabe', pinned: true });
    expect(groupHistoryRows(block(p).history, e(p))[0]?.same).toBe(true);
  });
});

describe('Laden, Suche und Textausgabe', () => {
  const full = (): Page => {
    let g: CharEntries = {};
    const add = (c: CharChanges, t: number) => (g = { ...g, ...at(c, t) });
    add(addGroupItem({}, addItemChanges('seil', 'Zauberseil'), 2, sl), 1);
    add(addGroupItem({}, addItemChanges('weg', 'Fackelbündel'), 1, sl), 2);
    add(setItemQty(g, 'weg', 0, sl), 3);
    add(newQuest('q1', 'Der schiefe Turm', sl), 4);
    add(addStep('q1', 's1', 'Schlüssel finden', sl), 5);
    add(newNote('n1', { ...sl, who: 'Echter Name' }, { title: 'Losung', text: 'Mondschein' }), 6);
    add(bookCoins(g, 'in', { cp: 0, sp: 5, ep: 0, gp: 12, pp: 0 }, sl)!, 7);
    return applyGroup(fresh(), { rev: 3, e: g, full: true }, 'tischA').page;
  };

  it('übersteht Kopieren und Datei', () => {
    const b = inlineBlock(commitGroup(full(), at({ 'note/n1/text': 'x' }, 9, 'sl')), GROUP_BLOCK_ID);
    expect(reviveGroupBlock(JSON.parse(JSON.stringify(b)))).toEqual(b);
    expect(reviveGroupBlock({ id: 'x', group: { id: 'andere', owner: '', rev: 0, e: {} } })).toBeNull();
  });

  it('findet Gegenstände, Quests und Notizen, aber nichts Verbrauchtes', () => {
    const p = full();
    for (const q of ['zauberseil', 'mondschein', 'schiefe', 'schlüssel']) expect(searchPages([p], q)).toHaveLength(1);
    expect(searchPages([p], 'fackelbündel')).toHaveLength(0);
    // Nur ein Verweis auf eine Regelseite: gefunden unter deren Titel, solange er da ist.
    const rule = newPage({ id: 'regel-1', parentId: null, order: 0, now: 1, title: 'Wurfanker', area: 'items' });
    const at = (n: number) => ({ at: 9_000 + n, n: 0, by: 'g1' });
    const some = commitGroup(p, { 'inv/w/ref': { v: 'regel-1', s: at(1) }, 'mv/w/b1': { v: { n: 1, who: 'x', why: 'new' }, s: at(1) } });
    expect(searchPages([some, rule], 'wurfanker').map((h) => h.page.id).sort()).toEqual(['gruppe-tisch', 'regel-1']);
    const gone = commitGroup(some, { 'mv/w/b2': { v: { n: -1, who: 'x', why: 'drop' }, s: at(2) } });
    expect(searchPages([gone, rule], 'wurfanker').map((h) => h.page.id)).toEqual(['regel-1']);
  });

  it('steht lesbar in der Textausgabe, ohne Kennungen, Tisch und Namen der Spieler', () => {
    const p = full();
    const text = buildTextExport({ name: 'N', pages: [p, newPage({ id: 'b', parentId: null, order: 0, now: 1, title: 'B' })], world: { calendar: null, now: 0, previousNow: null, placeId: null }, log: EMPTY_LOG, events: [], story: EMPTY_STORY }, defaultExportOptions(), 'heute');
    expect(exportCounts([p])).toEqual([{ section: 'party', own: 1, srd: 0 }]);
    for (const s of ['**Gruppenkasse:** 12 GM, 5 SM', '- 2 × Zauberseil', '**Quest „Der schiefe Turm“** (Offen)', '- [ ] Schlüssel finden', '**Gruppennotiz „Losung“**\nMondschein']) expect(text).toContain(s);
    for (const s of ['tischA', 'mv/', 'Echter Name', 'Fackelbündel']) expect(text).not.toContain(s);
  });
});
