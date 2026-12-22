import { describe, expect, it } from 'vitest';
import { acceptPush } from './playerTable';
import type { CharEntries, Entry, Json, Stamp } from './charDoc';
import { awaitsAck, completeUnknown, emptyLocalGroup, hasOutbox, lackingAt, latestStamp, mergeSaved, oversizePaths, probeOf, pushesOf, retryStuck, reupload, splitEntries, stuckPaths, withAck, withLocal, withRefused, withRescued, withServer, type LocalChar } from './charOutbox';
import type { AckMessage, CharMessage } from './playerProtocol';

const st = (at: number, by = 'dev1', n = 0): Stamp => ({ at, n, by });
const en = (v: Json, at: number, by = 'dev1'): Entry => ({ v, s: st(at, by) });

const fresh = (e: CharEntries = {}): LocalChar => ({ id: 'char0001', owner: 'spieler01', rev: 0, e, outbox: e, known: false });

describe('charOutbox', () => {
  it('neue Figur: push mit create, ack leert den Ausgang', () => {
    const c = fresh({ name: en('Testfigur', 10) });
    const push = pushesOf(c)[0];
    if (!push) throw new Error('kein push');
    expect(push).toEqual({ t: 'push', char: 'char0001', e: c.outbox, create: true });
    const r = acceptPush(null, push, { role: 'player', id: 'spieler01' }, 100);
    expect(r.ack).toBeDefined();
    const after = withAck(c, r.ack as AckMessage);
    expect(hasOutbox(after)).toBe(false);
    expect(after.known).toBe(true);
    expect(pushesOf(after)).toEqual([]);
  });

  it('eigene Änderung kommt in Stand und Ausgang', () => {
    const c = withLocal({ ...fresh(), known: true, outbox: {} }, { 'v/str': en(14, 20) });
    expect(c.e['v/str']?.v).toBe(14);
    expect(Object.keys(c.outbox)).toEqual(['v/str']);
    expect(pushesOf(c)[0]?.create).toBeUndefined();
  });

  it('Stand vom Dienst: eigenes Echo und gleicher Wert erledigen den Ausgang; Verdrängtes geht noch hinaus (für den Verlauf)', () => {
    const c = withLocal({ ...fresh(), known: true, outbox: {} }, { 'v/str': en(14, 20), 'v/dex': en(12, 20), 'v/con': en(10, 20), 'v/int': en(9, 20) });
    const m: CharMessage = {
      t: 'char',
      char: 'char0001',
      owner: 'spieler01',
      rev: 3,
      e: { 'v/str': en(16, 30, 'sl'), 'v/dex': en(8, 5, 'sl'), 'v/con': en(10, 20), 'v/int': en(9, 30, 'sl') },
      full: true,
    };
    const after = withServer(c, m);
    expect(after.e['v/str']?.v).toBe(16);
    expect(after.e['v/dex']?.v).toBe(12);
    expect(Object.keys(after.outbox).sort()).toEqual(['v/dex', 'v/str']);
    expect(after.rev).toBe(3);
    // Der verdrängte Wert verliert beim Dienst und kommt als lost zum Spielleiter; das ack leert den Ausgang.
    const sent = after.outbox['v/str'] as Entry;
    const r = acceptPush({ id: c.id, owner: c.owner, rev: 3, e: m.e }, { t: 'push', char: c.id, e: { 'v/str': sent } }, { role: 'player', id: 'spieler01' }, 100);
    expect(r.lost?.lost.map((l) => [l.path, l.v])).toEqual([['v/str', 14]]);
    expect(r.write).toBe(false);
    expect(hasOutbox(withAck({ ...after, outbox: { 'v/str': sent } }, r.ack as AckMessage))).toBe(false);
  });

  it('ack ändert den Stand nicht (Gewonnenes anderer kommt erst mit char)', () => {
    const c: LocalChar = { ...fresh({ name: en('X', 1) }), rev: 2, known: true };
    const after = withAck(c, { t: 'ack', char: c.id, rev: 7, acked: { name: st(1) } });
    expect(after.rev).toBe(2);
  });

  it("'missing' schickt alles neu mit create, andere Ablehnungen bleiben auf dem Gerät", () => {
    const c: LocalChar = { id: 'char0001', owner: 'spieler01', rev: 4, e: { name: en('X', 1), 'v/str': en(10, 2) }, outbox: { 'v/str': en(10, 2) }, known: true };
    const again = withRefused(c, { t: 'refused', char: c.id, paths: ['v/str'], reason: 'missing' });
    expect(again.known).toBe(false);
    expect(Object.keys(again.outbox).sort()).toEqual(['name', 'v/str']);
    expect(reupload(c)).toEqual(again);
    const big = withRefused(c, { t: 'refused', char: c.id, paths: ['v/str'], reason: 'size' });
    expect(big.outbox).toEqual({});
    expect(big.e['v/str']?.v).toBe(10);
  });

  it('abgelehnt „level“: die Stufe verlässt auch den Stand, gm/* bleibt, rev 0 holt den ganzen Stand neu', () => {
    const c: LocalChar = { id: 'char0001', owner: 'spieler01', rev: 7, known: true, e: { 'lvl/3': en({ cls: 'k', hp: 5 }, 1), 'lvl/4': en({ cls: 'k', hp: null }, 20), 'gm/lvl': en(3, 2, 'sl'), 'v/str': en(10, 20) }, outbox: { 'lvl/4': en({ cls: 'k', hp: null }, 20), 'v/str': en(10, 20) } };
    const r = withRefused(c, { t: 'refused', char: c.id, paths: ['gm/lvl', 'lvl/4'], reason: 'level' });
    expect(r.e['lvl/4']).toBeUndefined();
    expect(r.e['lvl/3']?.v).toEqual({ cls: 'k', hp: 5 });
    expect(r.e['gm/lvl']?.v).toBe(3);
    expect(Object.keys(r.outbox)).toEqual(['v/str']);
    expect(r.rev).toBe(0);
  });

  it('teilt große Ausgänge in Bündel unter der Grenze', () => {
    const e: CharEntries = {};
    for (let i = 0; i < 40; i++) e[`notes${i}`] = en('x'.repeat(100), i);
    const parts = splitEntries(e, 1200);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.flatMap((p) => Object.keys(p)).length).toBe(40);
    for (const p of parts) expect(JSON.stringify(p).length).toBeLessThan(1200);
  });

  it('Notfallkopie fließt idempotent ein und legt fehlende Figuren an', () => {
    const c: LocalChar = { ...fresh({ name: en('X', 1) }), known: true, outbox: {} };
    const item = { owner: 'spieler01', outbox: { 'v/str': en(9, 5) } };
    const once = withRescued(c, c.id, item);
    expect(withRescued(once, c.id, item)).toEqual(once);
    const made = withRescued(undefined, 'char0002', item);
    expect(made).toMatchObject({ id: 'char0002', rev: 0, known: false });
    expect(made.outbox).toEqual(item.outbox);
  });

  it('zwei Reiter: keiner überschreibt die offene Änderung des anderen, Bestätigtes fällt überall weg', () => {
    const base: LocalChar = { ...fresh({ name: en('X', 1) }), rev: 3, known: true, outbox: {} };
    const a = withLocal(base, { 'v/wis': en(17, 10) });
    const b = withLocal(base, { 'v/cha': en(16, 11) });
    const saved = mergeSaved(mergeSaved(base, base, a), base, b);
    expect(Object.keys(saved.outbox).sort()).toEqual(['v/cha', 'v/wis']);
    expect(saved.e['v/wis']?.v).toBe(17);
    // Reiter b bekommt seine Bestätigung: nur sein Eintrag geht.
    const acked = mergeSaved(saved, b, withAck(b, { t: 'ack', char: b.id, rev: 4, acked: { 'v/cha': st(11) } }));
    expect(Object.keys(acked.outbox)).toEqual(['v/wis']);
    // Inzwischen neu Geändertes bleibt trotz älterer Bestätigung offen.
    const newer = withLocal(saved, { 'v/cha': en(18, 20) });
    expect(mergeSaved(newer, b, { ...b, outbox: {} }).outbox['v/cha']?.v).toBe(18);
  });

  it('rev 0 und die abgelehnte Stufe gelten auch für den gemeinsamen Stand', () => {
    const c: LocalChar = { ...fresh(), rev: 7, known: true, e: { 'lvl/4': en('k', 20) }, outbox: { 'lvl/4': en('k', 20) } };
    const r = withRefused(c, { t: 'refused', char: c.id, paths: ['lvl/4'], reason: 'level' });
    expect(mergeSaved(c, c, r)).toMatchObject({ rev: 0, e: {}, outbox: {} });
  });

  it('fremd geworden: keine eigene mehr, die Kopie samt Ausgang bleibt', () => {
    const c: LocalChar = { ...fresh({ name: en('X', 1) }), known: true };
    const r = withRefused(c, { t: 'refused', char: c.id, paths: [], reason: 'owner' });
    expect(r.owner).toBe('');
    expect(r.e).toEqual(c.e);
    expect(hasOutbox(r)).toBe(true);
    expect(mergeSaved(c, c, r).owner).toBe('');
  });

  it('leere Änderung fragt beim Dienst nur nach: missing, owner oder nichts', () => {
    const c: LocalChar = { ...fresh({ name: en('X', 1) }), known: true, outbox: {} };
    const who = { role: 'player', id: 'spieler01' } as const;
    expect(acceptPush(null, probeOf(c), who, 100).refused?.reason).toBe('missing');
    expect(acceptPush({ id: c.id, owner: 'anderer1', rev: 2, e: c.e }, probeOf(c), who, 100).refused?.reason).toBe('owner');
    expect(acceptPush({ id: c.id, owner: 'spieler01', rev: 2, e: c.e }, probeOf(c), who, 100)).toMatchObject({ write: false });
  });

  it('zu groß: gemerkt als „nur auf diesem Gerät“, bis der Text geändert wird oder ankommt', () => {
    const big = en('x'.repeat(70_000), 5);
    const c: LocalChar = { ...fresh({ notes: big }), known: true };
    expect(oversizePaths(c)).toEqual(['notes']);
    const r = withRefused(c, { t: 'refused', char: c.id, paths: ['notes'], reason: 'size' });
    expect(stuckPaths(r)).toEqual(['notes']);
    expect(retryStuck(r)).toBe(r);
    expect(stuckPaths(withLocal(r, { notes: en('kurz', 6) }))).toEqual([]);
    // Klein genug (die ganze Figur war zu groß): geht noch einmal hinaus und ist nach der Bestätigung erledigt.
    const small = withRefused({ ...fresh({ notes: en('kurz', 5) }), known: true }, { t: 'refused', char: c.id, paths: ['notes'], reason: 'size' });
    const again = retryStuck(small);
    expect(Object.keys(again.outbox)).toEqual(['notes']);
    const done = withAck(again, { t: 'ack', char: c.id, rev: 2, acked: { notes: st(5) } });
    expect(stuckPaths(done)).toEqual([]);
    expect(stuckPaths(mergeSaved(again, again, done))).toEqual([]);
  });

  it('zu viele Figuren: die ganze Figur wartet auf diesem Gerät und kommt später ganz an', () => {
    const c = fresh({ name: en('Heldin', 1), notes: en('Vorgeschichte', 2) });
    const push = pushesOf(c)[0];
    if (!push) throw new Error('kein push');
    const refused = acceptPush(null, push, { role: 'player', id: 'spieler01' }, 100, 4).refused;
    if (!refused) throw new Error('nicht abgelehnt');
    const held = withRefused(c, refused);
    expect(held).toMatchObject({ held: true, known: false });
    expect(awaitsAck(held)).toBe(false);
    expect(mergeSaved(c, c, held).held).toBe(true);
    const later = withLocal(held, { 'st/enemies': en('Ein Drache', 3) });
    expect(Object.keys(pushesOf(later)[0]?.e ?? {}).sort()).toEqual(['name', 'notes', 'st/enemies']);
    const done = withAck(later, { t: 'ack', char: c.id, rev: 1, acked: { name: st(1), notes: st(2), 'st/enemies': st(3) } });
    expect(done.held).toBeUndefined();
    expect(done.known).toBe(true);
    expect(mergeSaved(later, later, done).held).toBeUndefined();
  });

  it('eine beim Dienst unbekannte Figur mit geleertem Ausgang wird wieder vollständig, zu lange Texte bleiben draußen', () => {
    const c: LocalChar = { ...fresh({ name: en('Heldin', 1), notes: en('x'.repeat(70_000), 2), 'v/str': en(9, 3) }), outbox: { 'v/str': en(9, 3) } };
    expect(Object.keys(completeUnknown(c).outbox).sort()).toEqual(['name', 'v/str']);
    const known = { ...c, known: true };
    expect(completeUnknown(known)).toBe(known);
  });

  it('spätester Stempel über alle Figuren', () => {
    const a = fresh({ name: en('A', 5) });
    const b = fresh({ name: en('B', 9, 'dev2') });
    expect(latestStamp([a, b])).toEqual(st(9, 'dev2'));
    expect(latestStamp([])).toBeNull();
  });
});

describe('Die Gruppe im Ausgang', () => {
  const s = { at: 5, n: 0, by: 'a' };
  it('kennt kein create, kein „fremd“ und kein „fehlt“; zu groß bleibt auf dem Gerät', () => {
    const g = withLocal(emptyLocalGroup(), { 'note/n/text': { v: 'x', s } });
    expect(pushesOf(g)).toEqual([{ t: 'push', char: g.id, e: g.outbox }]);
    for (const reason of ['owner', 'missing', 'limit'] as const) expect(withRefused(g, { t: 'refused', char: g.id, paths: [], reason })).toBe(g);
    expect(stuckPaths(withRefused(g, { t: 'refused', char: g.id, paths: ['note/n/text'], reason: 'size' }))).toEqual(['note/n/text']);
  });
  it('entsteht aus der Notfallkopie wieder als Gruppe', () => {
    const outbox = { 'note/n/text': { v: 'x', s } };
    expect(withRescued(undefined, emptyLocalGroup().id, { owner: 'egal', outbox })).toEqual({ ...emptyLocalGroup(), e: outbox, outbox });
  });
  it('lackingAt: was der andere Tisch nicht hat', () => {
    expect(lackingAt({ a: { v: 1, s }, b: { v: 2, s } }, { a: { v: 1, s } })).toEqual({ b: { v: 2, s } });
  });
});
