import { describe, expect, it } from 'vitest';
import { FUTURE_LIMIT_MS, type CharDoc, type Entry, type Json } from './charDoc';
import { CHAR_LIMIT, CHARS_PER_PLAYER, GROUP_DOC, GROUP_LIMIT, PLAYER_LIMIT, PUSH_LIMIT, type PushMessage } from './playerProtocol';
import {
  acceptPush,
  alarmDecision,
  charName,
  dissolveBlock,
  groupReply,
  hearsGroup,
  cleanPlayerName,
  countWrite,
  DAY_WRITE_LIMIT,
  helloMessage,
  KEEP_UNSECURED_MS,
  mayAddPlayer,
  mayCreateChar,
  mayDissolve,
  mayRemovePlayer,
  mayStoreImage,
  pendingKeyLive,
  PENDING_KEY_MS,
  personalDeviceName,
  PLAYER_LOOSE_IMAGES,
  playerAccounts,
  playerCredentials,
  PUSH_RATE,
  recordStored,
  RETRY_MS,
  syncReply,
  takeToken,
  levelGuard,
  GM_PATHS,
  RELEASE_PATH,
} from './playerTable';
import { B, GM_PREFIX } from './build';

const en = (v: Json, at: number, by = 'g1', n = 0): Entry => ({ v, s: { at, n, by } });
const push = (char: string, e: Record<string, Entry>, extra: Partial<PushMessage> = {}): PushMessage => ({ t: 'push', char, e, ...extra });
const doc = (over: Partial<CharDoc> = {}): CharDoc => ({ id: 'figur1', owner: 'spieler1', rev: 1, e: { name: en('Rabe', 1) }, ...over });
const me = { role: 'player', id: 'spieler1' } as const;
const NOW = 1_000_000;

describe('push annehmen', () => {
  it('legt die eigene Figur an und verteilt sie', () => {
    const r = acceptPush(null, push('figur1', { name: en('Rabe', 10) }, { create: true }), me, NOW);
    expect(r.write).toBe(true);
    expect(r.stored).toEqual({ id: 'figur1', owner: 'spieler1', rev: 1, e: { name: en('Rabe', 10) } });
    expect(r.ack).toEqual({ t: 'ack', char: 'figur1', rev: 1, acked: { name: { at: 10, n: 0, by: 'g1' } } });
    expect(r.broadcast).toMatchObject({ t: 'char', char: 'figur1', owner: 'spieler1', rev: 1, full: false });
  });

  it('meldet dem Spielleiter, was aus dem push eines Spielers verdrängt wurde', () => {
    const stored = doc({ e: { name: en('Rabe', 1), 'v/str': en(16, 50, 'sl') } });
    const r = acceptPush(stored, push('figur1', { 'v/str': en(12, 40), 'v/dex': en(14, 40) }), me, NOW);
    expect(r.lost).toEqual({ t: 'lost', char: 'figur1', lost: [{ path: 'v/str', v: 12, s: { at: 40, n: 0, by: 'g1' }, replacedAt: 50 }] });
    expect(r.broadcast?.e).toEqual({ 'v/dex': en(14, 40) });
    // Verdrängt der push etwas, bekommt der Spielleiter das mit char (kein lost).
    expect(acceptPush(stored, push('figur1', { 'v/str': en(12, 60) }), me, NOW).lost).toBeUndefined();
    // Der Spielleiter selbst bekommt nie lost für eigene Werte.
    expect(acceptPush(stored, push('figur1', { 'v/str': en(10, 40, 'sl') }), { role: 'sl' }, NOW).lost).toBeUndefined();
  });

  it('ohne create gibt es keine neue Figur', () => {
    expect(acceptPush(null, push('figur1', { name: en('Rabe', 10) }), me, NOW).refused?.reason).toBe('missing');
  });

  it('ein fremder Spieler schreibt nie in eine fremde Figur', () => {
    const stored = doc();
    const r = acceptPush(stored, push('figur1', { name: en('Krähe', 99) }), { role: 'player', id: 'spieler2' }, NOW);
    expect(r.stored).toBe(stored);
    expect(r.write).toBe(false);
    expect(r.refused).toEqual({ t: 'refused', char: 'figur1', paths: ['name'], reason: 'owner' });
    expect(r.ack).toBeUndefined();
  });

  it('der Spielleiter schreibt in jede Figur, anlegen nur für einen Spieler', () => {
    const r = acceptPush(doc(), push('figur1', { 'v/hp': en({ cur: 3, max: 9 }, 5, 'sl') }), { role: 'sl' }, NOW);
    expect(r.stored?.rev).toBe(2);
    expect(r.broadcast?.e).toEqual({ 'v/hp': en({ cur: 3, max: 9 }, 5, 'sl') });
    expect(acceptPush(null, push('figur9', {}, { create: true }), { role: 'sl' }, NOW).refused?.reason).toBe('owner');
    expect(acceptPush(null, push('figur9', {}, { create: true, owner: 'spieler3' }), { role: 'sl' }, NOW).stored?.owner).toBe('spieler3');
  });

  it('ein doppelter push erhöht rev nicht', () => {
    const p = push('figur1', { notes: en('Narbe am Kinn', 20) });
    const first = acceptPush(doc(), p, me, NOW);
    const second = acceptPush(first.stored, p, me, NOW);
    expect(first.stored?.rev).toBe(2);
    expect(second.stored?.rev).toBe(2);
    expect(second.write).toBe(false);
    expect(second.broadcast).toBeUndefined();
    expect(second.ack?.rev).toBe(2);
  });

  it('ein älterer Wert verliert, das ack leert trotzdem den Ausgang', () => {
    const stored = doc({ e: { name: en('Rabe', 50, 'sl') } });
    const r = acceptPush(stored, push('figur1', { name: en('Krähe', 10) }), me, NOW);
    expect(r.write).toBe(false);
    expect(r.stored?.e['name']?.v).toBe('Rabe');
    expect(r.ack?.acked['name']).toEqual({ at: 50, n: 0, by: 'sl' });
  });

  it('kürzt Stempel aus der Zukunft, bestätigt aber den gesendeten', () => {
    const far = NOW + 3_600_000;
    const r = acceptPush(doc(), push('figur1', { notes: en('x', far) }), me, NOW);
    expect(r.stored?.e['notes']?.s.at).toBe(NOW + FUTURE_LIMIT_MS);
    expect(r.ack?.acked['notes']?.at).toBe(far);
  });

  it('hält die Größengrenzen ein', () => {
    const big = 'x'.repeat(PUSH_LIMIT);
    expect(acceptPush(doc(), push('figur1', { notes: en(big, 5) }), me, NOW).refused?.reason).toBe('size');
    // Viele kleine pushes bis über CHAR_LIMIT: der letzte wird abgewiesen, der Stand bleibt.
    let stored: CharDoc | null = doc();
    let refused = false;
    for (let i = 0; i < Math.ceil(CHAR_LIMIT / (PUSH_LIMIT / 2)) + 2 && !refused; i++) {
      const r = acceptPush(stored, push('figur1', { [`st/k${i}`]: en('y'.repeat(PUSH_LIMIT / 2), 10 + i) }), me, NOW);
      if (r.refused) {
        refused = true;
        expect(r.refused.reason).toBe('size');
        expect(r.stored).toBe(stored);
      } else stored = r.stored;
    }
    expect(refused).toBe(true);
  });

  it('höchstens CHARS_PER_PLAYER Figuren je Spieler', () => {
    expect(acceptPush(null, push('figur7', {}, { create: true }), me, NOW, CHARS_PER_PLAYER).refused?.reason).toBe('limit');
    expect(mayCreateChar(CHARS_PER_PLAYER - 1)).toBe(true);
    expect(mayCreateChar(CHARS_PER_PLAYER)).toBe(false);
  });
});

describe('sync und hello', () => {
  const docs = [doc({ id: 'figur1', rev: 3 }), doc({ id: 'figur2', owner: 'spieler2', rev: 1 })];

  it('schickt nur Neueres und nur Sichtbares, ganz', () => {
    expect(syncReply({ figur1: 3 }, docs, me)).toEqual([]);
    expect(syncReply({ figur1: 2 }, docs, me).map((m) => [m.char, m.full])).toEqual([['figur1', true]]);
    expect(syncReply({}, docs, { role: 'sl' }).map((m) => m.char)).toEqual(['figur1', 'figur2']);
  });

  it('hello nennt Dienstzeit, Spieler, Figuren und Bogen', () => {
    const h = helloMessage({ name: 'Ilka', shown: null, history: [], now: NOW, player: { id: 'spieler1', name: 'Ilka' }, docs, who: me, fieldSet: null });
    expect(h).toEqual({ t: 'hello', name: 'Ilka', shown: null, history: [], serverTime: NOW, player: { id: 'spieler1', name: 'Ilka' }, chars: [{ id: 'figur1', owner: 'spieler1', rev: 3 }], fieldSet: null, rules: null });
  });
});

describe('Auflösen nur nach Sicherung', () => {
  const chars = [
    { id: 'figur1', rev: 3 },
    { id: 'figur2', rev: 1 },
  ];
  it('mayDissolve verlangt jede Figur im jetzigen Stand', () => {
    expect(mayDissolve({}, [])).toBe(true);
    expect(mayDissolve({ figur1: 3, figur2: 1 }, chars)).toBe(true);
    expect(mayDissolve({ figur1: 2, figur2: 1 }, chars)).toBe(false);
    expect(mayDissolve({ figur1: 3 }, chars)).toBe(false);
  });

  it('der Alarm verschiebt sich um 30 Tage, solange etwas ungesichert ist', () => {
    expect(alarmDecision({ figur1: 3, figur2: 1 }, chars, NOW, NOW)).toEqual({ dissolve: true });
    expect(alarmDecision({}, chars, NOW, NOW)).toEqual({ dissolve: false, retryAt: NOW + RETRY_MS });
  });

  it('… aber nicht für immer: ohne Spielleiter seit 180 Tagen löscht sich der Tisch trotzdem', () => {
    // Zuletzt verbunden vor 170 Tagen: noch einmal warten, höchstens bis zum 180. Tag.
    const seen = NOW - 170 * 86_400_000;
    expect(alarmDecision({}, chars, NOW, seen)).toEqual({ dissolve: false, retryAt: seen + KEEP_UNSECURED_MS });
    expect(alarmDecision({}, chars, NOW, NOW - KEEP_UNSECURED_MS)).toEqual({ dissolve: true });
    // Ein Tisch, zu dem nie ein Weltwerk kam, verschiebt sich also nicht endlos.
    let at = NOW;
    let rounds = 0;
    for (;;) {
      const d = alarmDecision({}, chars, at, NOW);
      if (d.dissolve) break;
      at = d.retryAt;
      rounds++;
    }
    expect(rounds).toBeLessThanOrEqual(6);
  });

  it('ein Spieler kommt nur vom Tisch, wenn alle seine Figuren gesichert sind', () => {
    const own = [
      { id: 'figur1', rev: 3, owner: 'spieler1' },
      { id: 'figur2', rev: 4, owner: 'spieler2' },
    ];
    expect(mayRemovePlayer({ figur1: 3 }, own, 'spieler1')).toBe(true);
    expect(mayRemovePlayer({ figur1: 2 }, own, 'spieler1')).toBe(false);
    // Fremde, ungesicherte Figuren hindern nicht.
    expect(mayRemovePlayer({}, own, 'spieler3')).toBe(true);
  });

  it('Bestätigungen zählen nie über den wirklichen Stand', () => {
    const acked = recordStored({ figur1: 1 }, { figur1: 99, figur2: 0, fremd: 5 }, chars);
    expect(acked).toEqual({ figur1: 3, figur2: 0 });
    expect(recordStored({ figur1: 3 }, { figur1: 1 }, chars)).toEqual({ figur1: 3 });
  });
});

describe('Spieler', () => {
  it('räumt Namen auf', () => {
    expect(cleanPlayerName('  Ilka   von  Brem ')).toBe('Ilka von Brem');
    expect(cleanPlayerName('   ')).toBeNull();
    expect(cleanPlayerName(5)).toBeNull();
    expect(cleanPlayerName('x'.repeat(100))).toHaveLength(40);
  });

  it('begrenzt die Zahl der Spieler', () => {
    expect(mayAddPlayer(PLAYER_LIMIT - 1)).toBe(true);
    expect(mayAddPlayer(PLAYER_LIMIT)).toBe(false);
  });

  it('liest die Anmeldung aus der Adresse', () => {
    const q = (o: Record<string, string>) => (k: string) => o[k] ?? null;
    expect(playerCredentials(q({ p: 'spieler1', s: 'k'.repeat(40) }))).toEqual({ player: 'spieler1', key: 'k'.repeat(40) });
    expect(playerCredentials(q({ p: 'spieler1', s: 'kurz' }))).toBeNull();
    expect(playerCredentials(q({ s: 'k'.repeat(40) }))).toBeNull();
  });

  it('gibt den Schlüssel aus dem Beitritt nur weiter, solange Weltwerk ihn nicht gespeichert hat', () => {
    const accounts = playerAccounts(
      [
        { id: 'spieler1', name: 'Ilka', createdAt: 1, lastSeen: 5, blocked: false, pendingKey: 'k'.repeat(40) },
        { id: 'spieler2', name: 'Bo', createdAt: 2, lastSeen: 0, blocked: false, pendingKey: null },
      ],
      [],
      [],
      new Set(),
    );
    expect(accounts.find((a) => a.id === 'spieler1')?.key).toBe('k'.repeat(40));
    expect(accounts.find((a) => a.id === 'spieler2')).not.toHaveProperty('key');
  });

  it('zeigt Spieler mit Geräten und Figuren', () => {
    const accounts = playerAccounts(
      [
        { id: 'spieler1', name: 'Ilka', createdAt: 1, lastSeen: 5, blocked: false },
        { id: 'spieler2', name: 'Bo', createdAt: 2, lastSeen: 0, blocked: true },
      ],
      [
        { id: 'geraet1', name: 'Ilka', lastSeen: 9, player: 'spieler1' },
        { id: 'geraet2', name: 'Gast', lastSeen: 3, player: null },
      ],
      [{ id: 'figur1', owner: 'spieler1', name: 'Rabe' }],
      new Set(['geraet1']),
    );
    expect(accounts.map((a) => [a.id, a.online, a.lastSeen, a.devices.map((d) => d.device), a.chars])).toEqual([
      ['spieler1', true, 9, ['geraet1'], [{ id: 'figur1', name: 'Rabe' }]],
      ['spieler2', false, 0, [], []],
    ]);
    expect(accounts[1]?.blocked).toBe(true);
    expect(charName({ name: en('Rabe', 1) })).toBe('Rabe');
    expect(charName({})).toBe('');
  });
});

describe('Bremsen', () => {
  it('push je Verbindung: erst ein Vorrat, dann höchstens so viele je Sekunde', () => {
    const rate = PUSH_RATE.player;
    let b: Parameters<typeof takeToken>[0];
    let ok = 0;
    for (let i = 0; i < 100; i++) {
      const r = takeToken(b, NOW, rate);
      b = r.bucket;
      if (r.ok) ok++;
    }
    expect(ok).toBe(rate.burst);
    // Nach 5 Sekunden wieder 5 (bei 1 je Sekunde).
    let later = 0;
    for (let i = 0; i < 20; i++) {
      const r = takeToken(b, NOW + 5000, rate);
      b = r.bucket;
      if (r.ok) later++;
    }
    expect(later).toBe(5 * rate.perSecond);
  });

  it('ein normaler Spieler (Bündelung 1,5 s) stößt nie an', () => {
    let b: Parameters<typeof takeToken>[0];
    for (let i = 0; i < 2000; i++) {
      const r = takeToken(b, NOW + i * 1500, PUSH_RATE.player);
      expect(r.ok).toBe(true);
      b = r.bucket;
    }
  });

  it('zählt Schreibvorgänge je Tag und beginnt am nächsten Tag neu', () => {
    let c = countWrite(null, NOW).count;
    expect(c.n).toBe(1);
    c = { ...c, n: DAY_WRITE_LIMIT };
    expect(countWrite(c, NOW).ok).toBe(false);
    expect(countWrite(c, NOW + 86_400_000)).toEqual({ ok: true, count: { day: c.day + 1, n: 1 } });
  });

  it('Bilder: der Spielleiter hat seine Grenze für sich, Spieler nur wenige lose', () => {
    expect(mayStoreImage({ role: 'sl' }, { slImages: 59, playerLoose: 50 }, 60)).toBe(true);
    expect(mayStoreImage({ role: 'sl' }, { slImages: 60, playerLoose: 0 }, 60)).toBe(false);
    expect(mayStoreImage({ role: 'player', id: 'spieler1' }, { slImages: 60, playerLoose: PLAYER_LOOSE_IMAGES - 1 }, 60)).toBe(true);
    expect(mayStoreImage({ role: 'player', id: 'spieler1' }, { slImages: 0, playerLoose: PLAYER_LOOSE_IMAGES }, 60)).toBe(false);
  });

  it('der Schlüssel aus dem Beitritt liegt höchstens 14 Tage im Klartext', () => {
    expect(pendingKeyLive(NOW, NOW + PENDING_KEY_MS - 1)).toBe(true);
    expect(pendingKeyLive(NOW, NOW + PENDING_KEY_MS)).toBe(false);
  });

  it('persönliche Geräte tragen ihren eigenen Namen, sonst den des Spielers', () => {
    expect(personalDeviceName('  iPhone ·  Startbildschirm ', 'Ilka')).toBe('iPhone · Startbildschirm');
    expect(personalDeviceName('', 'Ilka')).toBe('Ilka');
    expect(personalDeviceName(null, 'Ilka')).toBe('Ilka');
  });
});

describe('Stufen frei, gm/* nur Spielleiter (levelGuard)', () => {
  const lvl = (cls: string) => ({ cls, hp: 5 });
  const stored = (release?: number): CharDoc => doc({ e: { name: en('Rabe', 1), 'lvl/1': en(lvl('k'), 1), 'lvl/2': en(lvl('k'), 1), ...(release ? { 'gm/lvl': en(release, 1, 'sl') } : {}) } });

  it('Pfade stimmen mit build überein', () => {
    expect(RELEASE_PATH).toBe(B.release);
    expect(GM_PATHS).toBe(GM_PREFIX);
  });

  it('Spieler: jede Stufe bis 20 angenommen, auch über einer alten Freigabe; gm/* fällt heraus', () => {
    const g = levelGuard({ 'lvl/3': en(lvl('k'), 9), 'lvl/4': en(lvl('k'), 9), 'lvl/12': en(lvl('k'), 9) });
    expect(Object.keys(g.keep).sort()).toEqual(['lvl/12', 'lvl/3', 'lvl/4']);
    expect(g.refused).toEqual([]);
    expect(levelGuard({ 'lvl/4': en(null, 9) }).refused).toEqual([]);
    expect(levelGuard({ 'gm/lvl': en(20, 9), 'gm/lvl-x': en(null, 9) }).refused).toEqual(['gm/lvl', 'gm/lvl-x']);
  });

  it('acceptPush: Sprung 2 → 12 ohne Freigabe angenommen; nur gm/* → refused „level“', () => {
    const jump: Record<string, ReturnType<typeof en>> = {};
    for (let n = 3; n <= 12; n++) jump[`lvl/${n}`] = en(lvl('k'), 50);
    const r = acceptPush(stored(), push('figur1', { ...jump, 'v/str': en(14, 50) }), me, NOW);
    expect(r.write).toBe(true);
    expect(r.refused).toBeUndefined();
    expect(r.stored?.e['lvl/12']?.v).toEqual(lvl('k'));
    // gespeicherte alte Freigabe bleibt gespeichert, begrenzt aber nichts mehr
    const old = acceptPush(stored(3), push('figur1', { 'lvl/3': en(lvl('k'), 50), 'lvl/4': en(lvl('k'), 50) }), me, NOW);
    expect(old.refused).toBeUndefined();
    expect(old.stored?.e['gm/lvl']?.v).toBe(3);
    expect(old.stored?.e['lvl/4']?.v).toEqual(lvl('k'));
    const only = acceptPush(stored(2), push('figur1', { 'gm/lvl': en(9, 50) }), me, NOW);
    expect(only.ack).toBeUndefined();
    expect(only.write).toBe(false);
    expect(only.refused?.reason).toBe('level');
    const mixed = acceptPush(stored(2), push('figur1', { 'lvl/3': en(lvl('k'), 50), 'gm/lvl': en(9, 50) }), me, NOW);
    expect(Object.keys(mixed.ack?.acked ?? {})).toEqual(['lvl/3']);
    expect(mixed.refused).toEqual({ t: 'refused', char: 'figur1', paths: ['gm/lvl'], reason: 'level' });
  });

  it('Neuanlegen (auch Wiederhochladen nach „missing“): alle Stufen bleiben, gm/* fällt heraus', () => {
    const e = { name: en('Rabe', 9), 'lvl/1': en(lvl('k'), 9), 'lvl/2': en(lvl('k'), 9), 'lvl/3': en(lvl('k'), 9), 'gm/lvl': en(3, 2, 'sl') };
    const r = acceptPush(null, { ...push('figur1', e), create: true }, me, NOW);
    expect(r.stored?.e['lvl/3']?.v).toEqual(lvl('k'));
    expect(r.stored?.e['gm/lvl']).toBeUndefined();
    expect(r.refused).toEqual({ t: 'refused', char: 'figur1', paths: ['gm/lvl'], reason: 'level' });
  });

  it('der Spielleiter wird nie gefiltert', () => {
    const r = acceptPush(stored(), push('figur1', { 'lvl/3': en(lvl('k'), 50), 'gm/lvl': en(5, 50, 'sl') }), { role: 'sl' }, NOW);
    expect(r.refused).toBeUndefined();
    expect(r.stored?.e['gm/lvl']?.v).toBe(5);
    expect(r.stored?.e['lvl/3']?.v).toEqual(lvl('k'));
  });
});

describe('Die Gruppe', () => {
  const group = (over: Partial<CharDoc> = {}): CharDoc => ({ id: GROUP_DOC, owner: GROUP_DOC, rev: 3, e: { 'note/n1/text': en('Hallo', 1) }, ...over });
  const other = { role: 'player', id: 'spieler2' } as const;

  it('jeder Spieler und der Spielleiter schreiben, auch als Erste und ohne create', () => {
    const p = push(GROUP_DOC, { 'coin/b1': en({ gp: 5 }, 10) });
    for (const who of [me, other, { role: 'sl' } as const]) {
      const r = acceptPush(null, p, who, NOW, CHARS_PER_PLAYER);
      expect(r.stored).toMatchObject({ id: GROUP_DOC, owner: GROUP_DOC, rev: 1 });
      expect(r.broadcast).toMatchObject({ char: GROUP_DOC, owner: GROUP_DOC });
      expect(acceptPush(group(), p, who, NOW).stored?.rev).toBe(4);
    }
  });

  it('eine leere Änderung legt nichts an; gm/* bleibt dem Spielleiter', () => {
    expect(acceptPush(null, push(GROUP_DOC, {}), me, NOW)).toMatchObject({ write: false });
    expect(acceptPush(null, push(GROUP_DOC, { 'gm/x': en(1, 1) }), me, NOW)).toMatchObject({ write: false, refused: { reason: 'level' } });
  });

  it('eigene Größengrenze', () => {
    const big = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`note/n${i}/text`, en('x'.repeat(50_000), 1)]));
    expect(500_000).toBeGreaterThan(CHAR_LIMIT);
    expect(acceptPush(group({ e: big }), push(GROUP_DOC, { 'note/a/text': en('y', 2) }), me, NOW).write).toBe(true);
    const full = { ...big, ...Object.fromEntries(Object.entries(big).map(([k, v]) => [`${k}`.replace('/n', '/m'), v])) };
    expect(GROUP_LIMIT).toBe(1_000_000);
    expect(acceptPush(group({ e: full }), push(GROUP_DOC, { 'note/a/text': en('y', 2) }), me, NOW).refused?.reason).toBe('size');
  });

  it('steht nie unter den Figuren, auch nicht für den Spielleiter', () => {
    const docs = [doc(), group()];
    for (const who of [me, { role: 'sl' } as const]) {
      expect(syncReply({}, docs, who).map((m) => m.char)).toEqual(['figur1']);
      const h = helloMessage({ name: '', shown: null, history: [], now: 1, player: null, docs, who, fieldSet: null, group: { rev: 3 } });
      expect(h.chars?.map((c) => c.id)).toEqual(['figur1']);
      expect(h.group).toEqual({ rev: 3 });
    }
    expect('group' in helloMessage({ name: '', shown: null, history: [], now: 1, player: null, docs, who: me, fieldSet: null })).toBe(false);
  });

  it('antwortet auf sync ganz, sobald der Stand ein anderer ist (auch ein höherer von einem früheren Tisch)', () => {
    expect(groupReply(0, group())).toMatchObject({ char: GROUP_DOC, rev: 3, full: true });
    expect(groupReply(9, group())).not.toBeNull();
    expect(groupReply(3, group())).toBeNull();
    expect(groupReply(0, null)).toBeNull();
    expect(groupReply(0, doc())).toBeNull();
  });

  it('hört nur, wer gefragt hat und angemeldet ist', () => {
    expect(hearsGroup({ role: 'sl', group: true })).toBe(true);
    expect(hearsGroup({ role: 'spieler', player: 'p', group: true })).toBe(true);
    expect(hearsGroup({ role: 'sl' })).toBe(false);
    expect(hearsGroup({ role: 'spieler', player: 'p' })).toBe(false);
    expect(hearsGroup({ role: 'spieler', player: null, group: true })).toBe(false);
  });

  it('zählt fürs Auflösen, aber nicht für das Entfernen eines Spielers; die Antwort nennt sie', () => {
    expect(mayDissolve({ figur1: 1 }, [{ id: 'figur1', rev: 1 }, { id: GROUP_DOC, rev: 3 }])).toBe(false);
    expect(recordStored({ figur1: 1 }, { [GROUP_DOC]: 3 }, [{ id: 'figur1', rev: 1 }, { id: GROUP_DOC, rev: 3 }])).toEqual({ figur1: 1, [GROUP_DOC]: 3 });
    expect(mayRemovePlayer({}, [{ id: GROUP_DOC, rev: 3, owner: GROUP_DOC }], 'spieler1')).toBe(true);
    expect(dissolveBlock([GROUP_DOC])).toContain('Gruppe');
    expect(dissolveBlock(['figur1', GROUP_DOC])).toContain('Figuren');
  });
});
