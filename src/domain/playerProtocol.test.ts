import { describe, expect, it } from 'vitest';
import { parseClientMessage, parseServerMessage, reviveCharacterFieldSet } from './playerProtocol';

const s = { at: 1, n: 0, by: 'g1' };

describe('Nachrichten des Dienstes', () => {
  it('alte Nachrichten bleiben gültig', () => {
    expect(parseServerMessage('{"t":"hello","name":"Ilka","shown":null,"history":[]}')).toEqual({ t: 'hello', name: 'Ilka', shown: null, history: [] });
    expect(parseServerMessage('{"t":"players","players":[]}')).toEqual({ t: 'players', players: [] });
    expect(parseServerMessage('{"t":"bye","code":4003}')).toEqual({ t: 'bye', code: 4003 });
  });

  it('hello: kaputte Freigabe heißt „keine Angabe“, nur null heißt „zurückgezogen“', () => {
    const broken = parseServerMessage('{"t":"hello","name":"Ilka","shown":null,"history":[],"rules":{"index":42}}');
    expect(broken && 'rules' in broken).toBe(false);
    const none = parseServerMessage('{"t":"hello","name":"Ilka","shown":null,"history":[],"rules":null}');
    expect(none).toMatchObject({ rules: null });
  });

  it('liest hello mit Dienstzeit, Spieler, Figuren und Bogen; Kaputtes fällt einzeln weg', () => {
    const h = parseServerMessage(
      JSON.stringify({
        t: 'hello',
        name: 'Ilka',
        shown: null,
        history: [],
        serverTime: 5,
        player: { id: 'spieler1', name: 'Ilka' },
        chars: [{ id: 'figur1', owner: 'spieler1', rev: 2 }, { id: 3 }],
        fieldSet: { title: 'Spielerfigur', fields: [{ id: 'f1', name: 'TP', type: 'pool' }, { id: '', name: 'x', type: 'number' }], layout: null },
      }),
    );
    expect(h).toEqual({
      t: 'hello',
      name: 'Ilka',
      shown: null,
      history: [],
      serverTime: 5,
      player: { id: 'spieler1', name: 'Ilka' },
      chars: [{ id: 'figur1', owner: 'spieler1', rev: 2 }],
      fieldSet: { title: 'Spielerfigur', fields: [{ id: 'f1', name: 'TP', type: 'pool' }], layout: null },
    });
    const broken = parseServerMessage('{"t":"hello","name":"x","shown":null,"history":[],"serverTime":"bald","player":5,"chars":7}');
    expect(broken).toEqual({ t: 'hello', name: 'x', shown: null, history: [], player: null });
  });

  it('liest char, ack und refused', () => {
    const e = { name: { v: 'Rabe', s }, '../x': { v: 1, s } };
    expect(parseServerMessage(JSON.stringify({ t: 'char', char: 'figur1', owner: 'spieler1', rev: 2, e, full: true }))).toEqual({
      t: 'char',
      char: 'figur1',
      owner: 'spieler1',
      rev: 2,
      e: { name: { v: 'Rabe', s } },
      full: true,
    });
    expect(parseServerMessage(JSON.stringify({ t: 'ack', char: 'figur1', rev: 2, acked: { name: s, notes: 'x' } }))).toEqual({ t: 'ack', char: 'figur1', rev: 2, acked: { name: s } });
    expect(parseServerMessage(JSON.stringify({ t: 'refused', char: 'figur1', paths: ['name', 3], reason: 'owner' }))).toEqual({ t: 'refused', char: 'figur1', paths: ['name'], reason: 'owner' });
    expect(parseServerMessage(JSON.stringify({ t: 'refused', char: 'figur1', paths: [], reason: 'boese' }))).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: 'char', char: 'figur1', rev: 2, e }))).toBeNull();
  });

  it('weist Unbekanntes und Kaputtes ab', () => {
    expect(parseServerMessage('{"t":"boese"}')).toBeNull();
    expect(parseServerMessage('[1]')).toBeNull();
    expect(parseServerMessage('kaputt')).toBeNull();
  });
});

describe('Nachrichten der Geräte', () => {
  it('liest sync, push, stored und fieldSet', () => {
    expect(parseClientMessage('{"t":"sync","known":{"figur1":3,"x":1,"figur2":-1}}')).toEqual({ t: 'sync', known: { figur1: 3 } });
    expect(parseClientMessage(JSON.stringify({ t: 'push', char: 'figur1', e: { name: { v: 'Rabe', s } }, create: true }))).toEqual({
      t: 'push',
      char: 'figur1',
      e: { name: { v: 'Rabe', s } },
      create: true,
    });
    expect(parseClientMessage(JSON.stringify({ t: 'push', char: '../x', e: {} }))).toBeNull();
    expect(parseClientMessage('{"t":"stored","revs":{"figur1":4}}')).toEqual({ t: 'stored', revs: { figur1: 4 } });
    expect(parseClientMessage('{"t":"stored","revs":{},"keys":["spieler1","../x",3]}')).toEqual({ t: 'stored', revs: {}, keys: ['spieler1'] });
    expect(parseClientMessage('{"t":"fieldSet","fieldSet":null}')).toEqual({ t: 'fieldSet', fieldSet: null });
    expect(parseClientMessage('{"t":"hello"}')).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: 'lost', char: 'figur1', lost: [{ path: 'v/str', v: 12, s: { at: 1, n: 0, by: 'g' }, replacedAt: 2 }, { x: 1 }] }))).toEqual({
      t: 'lost',
      char: 'figur1',
      lost: [{ path: 'v/str', v: 12, s: { at: 1, n: 0, by: 'g' }, replacedAt: 2 }],
    });
    expect(parseClientMessage('ping')).toBeNull();
  });

  it('Bogen: nur Felder mit Kennung, Name und Art', () => {
    expect(reviveCharacterFieldSet({ fields: [{ id: 'a', name: 'Stä', type: 'number' }, { id: 'b', name: 'x', type: 'boese' }] })).toEqual({
      title: '',
      fields: [{ id: 'a', name: 'Stä', type: 'number' }],
      layout: null,
    });
    expect(reviveCharacterFieldSet('x')).toBeNull();
  });
});
