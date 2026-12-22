import { describe, expect, it } from 'vitest';
import type { Entry, Json } from './charDoc';
import { mergeSaved, withAck, withLocal, withRefused, withServer, type LocalChar } from './charOutbox';
import { GROUP_DOC } from './playerProtocol';
import { appendText, byOwnFirst, displacedTexts, joinConflicts, joinedTexts, joinTexts, stillMissing, textLabel, textRoom, unseenTexts, withoutContinued } from './charTexts';
import type { CharMessage } from './playerProtocol';

const en = (v: Json, at: number, by = 'dev1'): Entry => ({ v, s: { at, n: 0, by } });
const base: LocalChar = { id: 'char0001', owner: 'spieler01', rev: 1, e: {}, outbox: {}, known: true };
const msg = (e: CharMessage['e']): CharMessage => ({ t: 'char', char: 'char0001', owner: 'spieler01', rev: 2, e, full: true });

describe('charTexts', () => {
  it('meldet einen offenen eigenen Text, den ein späterer verdrängt – genau einmal', () => {
    const c = withLocal(base, { notes: en('Kapitel 1', 10), 'v/str': en(12, 10) });
    const m = msg({ notes: en('Von B', 20, 'dev2'), 'v/str': en(14, 20, 'dev2') });
    expect(displacedTexts(c, m)).toEqual([{ char: 'char0001', path: 'notes', mine: 'Kapitel 1' }]);
    expect(displacedTexts(withServer(c, m), m)).toEqual([]);
  });

  it('meldet nichts, wenn der eigene einen bekannten ersetzt, schon bestätigt ist oder im neuen steht', () => {
    const c = withLocal(base, { notes: en('Kapitel 1', 10) });
    expect(displacedTexts(withLocal(withServer(base, msg({ notes: en('alt', 5, 'dev2') })), { notes: en('Kapitel 1', 10) }), msg({ notes: en('alt', 5, 'dev2') }))).toEqual([]);
    expect(displacedTexts({ ...c, outbox: {} }, msg({ notes: en('neu', 20, 'dev2') }))).toEqual([]);
    expect(displacedTexts(c, msg({ notes: en('Kapitel 1\nmehr', 20, 'dev2') }))).toEqual([]);
  });

  it('meldet auch einen zu langen Text, der nur auf diesem Gerät liegt', () => {
    const long = `Langer Bericht\n${'x'.repeat(70_000)}`;
    const c = withRefused(withLocal(base, { notes: en(long, 10) }), { t: 'refused', char: base.id, paths: ['notes'], reason: 'size' });
    expect(c.outbox).toEqual({});
    const m = msg({ notes: en('B kurz', 20, 'dev2') });
    expect(displacedTexts(c, m)).toEqual([{ char: 'char0001', path: 'notes', mine: long }]);
    expect(displacedTexts(withServer(c, m), m)).toEqual([]);
  });

  it('meldet einen Text von anderer Stelle, den der eigene spätere ersetzt, ohne ihn gekannt zu haben – genau einmal', () => {
    const start = withServer(base, msg({ notes: en('Stand 1', 5, 'dev2') }));
    const c = withLocal(withLocal(start, { notes: en('Stand 1\nA:', 28) }), { notes: en('Stand 1\nA: kurze Zeile', 30) });
    const m = msg({ notes: en('Stand 1\nB: langer Bericht', 20, 'dev2') });
    expect(displacedTexts(c, m)).toEqual([{ char: 'char0001', path: 'notes', mine: 'Stand 1\nB: langer Bericht', other: true }]);
    expect(displacedTexts(withServer(c, m), m)).toEqual([]);
    // Auch nach dem Umweg über den gemeinsamen Speicher zweier Reiter.
    expect(displacedTexts(mergeSaved(start, start, c), m)).toHaveLength(1);
  });

  it('gewolltes Kürzen meldet nichts: der alte Text war beim Schreiben bekannt', () => {
    const start = withServer(base, msg({ notes: en('Stand 1\nalt', 5, 'dev2') }));
    const c = withLocal(start, { notes: en('Stand 1', 30) });
    expect(displacedTexts(c, msg({ notes: en('Stand 1\nalt', 5, 'dev2') }))).toEqual([]);
    // Das eigene Echo ebenso wenig.
    expect(displacedTexts(withLocal(c, { notes: en('Stand', 40) }), msg({ notes: en('Stand 1', 30) }))).toEqual([]);
    expect(withAck(c, { t: 'ack', char: base.id, rev: 3, acked: { notes: { at: 30, n: 0, by: 'dev1' } } }).base).toBeUndefined();
  });

  it('hängt nur Fehlendes an', () => {
    expect(appendText('a\nb', 'a\nc')).toBe('a\nb\n\nc');
    expect(appendText('', 'c')).toBe('c');
    expect(appendText('a\nb', 'b')).toBe('a\nb');
  });

  it('Texte der Gruppe: Notiz und Quest mit Titel, Zahlen und Buchungen nie', () => {
    const e = { 'note/n1/title': { v: 'Der Wirt', s: { at: 1, n: 0, by: 'a' } }, 'note/n1/text': { v: 'alt', s: { at: 1, n: 0, by: 'a' } } };
    expect(textLabel('note/n1/text', e)).toBe('Gruppennotiz: Der Wirt');
    expect(textLabel('note/n2/text', e)).toBe('Gruppennotiz');
    expect(textLabel('quest/q1/text', { 'quest/q1/title': { v: 'Der Turm', s: { at: 1, n: 0, by: 'a' } } })).toBe('Quest: Der Turm');
    expect(textLabel('mv/a/b', e)).toBeNull();
    expect(textLabel('note/n1/title', e)).toBeNull();
    // Ohne Netz geschrieben, ein anderer war später: der eigene Text wird angeboten.
    const group: LocalChar = { id: GROUP_DOC, owner: GROUP_DOC, rev: 1, e, outbox: {}, known: true };
    const mine = withLocal(group, { 'note/n1/text': { v: 'meins', s: { at: 5, n: 0, by: 'a' } } });
    const theirs = { t: 'char' as const, char: GROUP_DOC, owner: GROUP_DOC, rev: 2, full: false, e: { 'note/n1/text': { v: 'ihrs', s: { at: 6, n: 0, by: 'b' } } } };
    expect(displacedTexts(mine, theirs)).toEqual([{ char: GROUP_DOC, path: 'note/n1/text', mine: 'meins' }]);
  });

  it('nennt die Felder wie der Bogen', () => {
    expect(textLabel('notes', {})).toBe('Notizen');
    expect(textLabel('st/note-allies', {})).toBe('Verbündete');
    expect(textLabel('st/backstory', {})).toBe('Vorgeschichte');
    expect(textLabel('inv/i1/note', { 'inv/i1/name': en('Seil', 1) })).toBe('Notiz zu Seil');
    expect(textLabel('own/a1/text', { 'own/a1/name': en('Finte', 1) })).toBe('Text zu Finte');
    expect(textLabel('own/a1/text', {})).toBe('Text zu eigener Aktion');
    expect(textLabel('v/str', {})).toBeNull();
  });

  it('meldet einen verlorenen eigenen Text vor einem ersetzten fremden', () => {
    const list = [{ char: 'k', path: 'notes', mine: 'fremd', other: true as const }, { char: 'k', path: 'notes', mine: 'eigen' }];
    expect(byOwnFirst(list).map((c) => c.mine)).toEqual(['eigen', 'fremd']);
  });

  it('warnt vor und ab der Grenze des Tisches', () => {
    expect(textRoom('x'.repeat(20_000))).toBe('ok');
    expect(textRoom('x'.repeat(55_000))).toBe('near');
    expect(textRoom('x'.repeat(69_000))).toBe('over');
  });

  it('beide mit Netz: ein beim Tippen angekommener Text wird angeboten, wenn das Speichern Zeilen davon ersetzt', () => {
    const c = withServer(base, msg({ notes: en('Stand 1\nB: Bericht', 25, 'dev2'), 'v/str': en('12', 25, 'dev2') }));
    const other = { char: 'char0001', path: 'notes', mine: 'Stand 1\nB: Bericht', other: true };
    expect(unseenTexts(c, { notes: 'Stand 1 A' }, 'Stand 1\nB: Bericht')).toEqual([other]);
    expect(unseenTexts(c, { notes: null }, 'Stand 1\nB: Bericht')).toEqual([other]);
    // Alles noch da, ein anderes Feld oder kein Textfeld: nichts melden.
    expect(unseenTexts(c, { notes: 'Stand 1\nB: Bericht\nA' }, 'Stand 1\nB: Bericht')).toEqual([]);
    expect(unseenTexts(c, { 'st/note-enemies': 'x' }, 'Stand 1\nB: Bericht')).toEqual([]);
    expect(unseenTexts(c, { 'v/str': '13' }, '12')).toEqual([]);
  });

  it('Weitergeschriebenes: der spätere Stand ersetzt die angefangene Meldung, Verschiedenes bleibt nebeneinander', () => {
    const at = (mine: string, other = true) => ({ char: 'char0001', path: 'notes', mine, ...(other ? { other: true as const } : {}) });
    expect(joinConflicts([at('Stand 1\nB: lan')], [at('Stand 1\nB: langer Bericht')])).toEqual([at('Stand 1\nB: langer Bericht')]);
    expect(joinConflicts([at('B: eins')], [at('C: zwei')])).toHaveLength(2);
    expect(joinConflicts([at('B', false)], [at('B: eins')])).toHaveLength(2);
    const list = [at('Wir ge', false), at('B: eins')];
    expect(withoutContinued(list, 'char0001', { notes: 'Wir gehen' })).toEqual([at('B: eins')]);
    expect(withoutContinued(list, 'char0001', { notes: 'Ganz anders' })).toEqual(list);
    expect(withoutContinued(list, 'char0002', { notes: 'Wir gehen' })).toEqual(list);
    // Schrieb der andere selbst weiter und gilt sein Text jetzt, fehlt nichts mehr; ein eigener wird immer angeboten.
    expect(stillMissing(at('B: ei'), 'A\nB: eins')).toBe(false);
    expect(stillMissing(at('B: ei'), 'A')).toBe(true);
    expect(stillMissing(at('Wir ge', false), 'Wir gehen')).toBe(true);
  });

  it('zwei Texte zu einem: angefangene Zeilen gehen in der fertigen auf, nichts steht doppelt', () => {
    expect(joinTexts('Ben: im Keller', 'Anna: am Brunnen')).toBe('Ben: im Keller\n\nAnna: am Brunnen');
    expect(joinTexts('Ben: im Keller\n\nAnna: am', 'Anna: am Brunnen\nBen: im')).toBe('Ben: im Keller\n\nAnna: am Brunnen');
    expect(joinTexts('', 'Hallo')).toBe('Hallo');
    const c = (mine: string) => ({ char: GROUP_DOC, path: 'note/a/text', mine });
    expect(joinedTexts([c('eins'), c('zwei')], () => 'null')).toEqual({ changes: { 'note/a/text': 'null\n\neins\n\nzwei' }, rest: [] });
    expect(joinedTexts([c('null')], () => 'null')).toEqual({ changes: {}, rest: [] });
    // Zu lang für die Leitung: dann entscheidet der Spieler.
    expect(joinedTexts([c('x'.repeat(40_000))], () => 'y'.repeat(40_000)).rest).toHaveLength(1);
  });
});
