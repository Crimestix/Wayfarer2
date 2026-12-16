import { describe, expect, it } from 'vitest';
import { parseClientMessage, parseServerMessage, reviveRulesRelease, RULES_BLOB_MAX, RULES_BLOBS_MAX, RULES_MIME, RULES_TABLE_MAX, type RulesRelease } from './playerProtocol';
import {
  acceptRelease,
  helloMessage,
  isGzip,
  mayReadRulesBlob,
  mayStoreRulesBlob,
  RULES_FRESH_MS,
  rulesBlobsToDrop,
  rulesUploadError,
  type RulesBlobRow,
} from './playerTable';
import { RULES_BLOB_COUNT, RULES_BLOB_LIMIT, RULES_BLOB_TYPE } from './rulesPackage';

const h = (c: string): string => c.repeat(64);
const NOW = 10 * RULES_FRESH_MS;
const release: RulesRelease = { index: h('a'), at: 5, pages: 3, bytes: 300, blobs: [h('a'), h('b')] };
const gz = (n: number): Uint8Array => {
  const d = new Uint8Array(n);
  d[0] = 0x1f;
  d[1] = 0x8b;
  return d;
};
const row = (c: string, at: number, bytes = 100): RulesBlobRow => ({ hash: h(c), bytes, at });

describe('Regelwerk: Grenzen', () => {
  it('Dienst und Regelpaket nennen dieselben Zahlen', () => {
    expect(RULES_BLOB_MAX).toBe(RULES_BLOB_LIMIT);
    expect(RULES_BLOBS_MAX).toBe(RULES_BLOB_COUNT);
    expect(RULES_MIME).toBe(RULES_BLOB_TYPE);
    expect(RULES_TABLE_MAX).toBeGreaterThan(RULES_BLOB_MAX * 4);
  });
});

describe('Regelwerk: Freigabe lesen', () => {
  it('nimmt eine gültige Freigabe, Verzeichnis zuerst, ohne Doppel', () => {
    expect(reviveRulesRelease(release)).toEqual(release);
    expect(reviveRulesRelease({ ...release, blobs: [h('b'), h('b')] })).toEqual({ ...release, blobs: [h('a'), h('b')] });
    expect(reviveRulesRelease({ ...release, at: 5.7 })?.at).toBe(5);
  });

  it('weist Kaputtes ab', () => {
    expect(reviveRulesRelease(null)).toBeNull();
    expect(reviveRulesRelease({ ...release, index: 'abc' })).toBeNull();
    expect(reviveRulesRelease({ ...release, index: h('A') })).toBeNull();
    expect(reviveRulesRelease({ ...release, blobs: [h('a'), '../x'] })).toBeNull();
    expect(reviveRulesRelease({ ...release, pages: -1 })).toBeNull();
    expect(reviveRulesRelease({ ...release, bytes: 'viel' })).toBeNull();
    const many = Array.from({ length: RULES_BLOBS_MAX }, (_, i) => i.toString(16).padStart(64, '0'));
    expect(reviveRulesRelease({ ...release, blobs: many })).toBeNull();
    expect(reviveRulesRelease({ ...release, blobs: many.slice(0, RULES_BLOBS_MAX - 1) })?.blobs).toHaveLength(RULES_BLOBS_MAX);
  });

  it('Nachrichten rules in beide Richtungen und hello', () => {
    expect(parseClientMessage(JSON.stringify({ t: 'rules', rules: release }))).toEqual({ t: 'rules', rules: release });
    expect(parseClientMessage('{"t":"rules","rules":null}')).toEqual({ t: 'rules', rules: null });
    expect(parseClientMessage('{"t":"rules","rules":{"index":"x"}}')).toBeNull();
    expect(parseClientMessage('{"t":"rules"}')).toBeNull();
    expect(parseServerMessage(JSON.stringify({ t: 'rules', rules: release }))).toEqual({ t: 'rules', rules: release });
    expect(parseServerMessage('{"t":"rules","rules":null}')).toEqual({ t: 'rules', rules: null });
    expect(parseServerMessage('{"t":"rules","rules":5}')).toBeNull();
    const hello = parseServerMessage(JSON.stringify({ t: 'hello', name: 'X', shown: null, history: [], rules: release }));
    expect(hello?.t === 'hello' && hello.rules).toEqual(release);
    const broken = parseServerMessage(JSON.stringify({ t: 'hello', name: 'X', shown: null, history: [], rules: { index: 1 } }));
    // Kaputt = keine Angabe (das Gemerkte gilt weiter), nicht „zurückgezogen“.
    expect(broken !== null && 'rules' in broken).toBe(false);
    const old = parseServerMessage('{"t":"hello","name":"X","shown":null,"history":[]}');
    expect(old !== null && 'rules' in old).toBe(false);
  });

  it('hello trägt die Freigabe', () => {
    const base = { name: 'X', shown: null, history: [], now: 1, player: null, docs: [], who: { role: 'sl' } as const, fieldSet: null };
    expect(helloMessage(base).rules).toBeNull();
    expect(helloMessage({ ...base, rules: release }).rules).toEqual(release);
  });
});

describe('Regelwerk: Hochladen', () => {
  const up = (data: Uint8Array, type = 'application/gzip', hash = h('c')) => mayStoreRulesBlob([row('a', NOW)], { hash, type, data });

  it('nimmt gepackte Stücke bis zur Grenze', () => {
    expect(isGzip(gz(18))).toBe(true);
    expect(isGzip(new TextEncoder().encode('{"format":1,"texts":{}}'))).toBe(false);
    expect(up(gz(100))).toEqual({ ok: true, exists: false });
    expect(up(gz(100), 'application/gzip; charset=binary')).toEqual({ ok: true, exists: false });
    expect(up(gz(RULES_BLOB_MAX))).toEqual({ ok: true, exists: false });
    expect(up(gz(100), 'application/gzip', h('a'))).toEqual({ ok: true, exists: true });
  });

  it('weist falsche Art, Größe und Ungepacktes ab', () => {
    expect(up(gz(100), 'application/json')).toEqual({ ok: false, reason: 'type' });
    expect(up(gz(RULES_BLOB_MAX + 1))).toEqual({ ok: false, reason: 'size' });
    expect(up(new Uint8Array(0))).toEqual({ ok: false, reason: 'size' });
    expect(up(new Uint8Array(100))).toEqual({ ok: false, reason: 'gzip' });
  });

  it('begrenzt Anzahl und Gesamtgröße je Tisch', () => {
    const full = Array.from({ length: RULES_BLOBS_MAX * 2 }, (_, i): RulesBlobRow => ({ hash: i.toString(16).padStart(64, '0'), bytes: 10, at: NOW }));
    expect(mayStoreRulesBlob(full, { hash: h('f'), type: RULES_MIME, data: gz(100) })).toEqual({ ok: false, reason: 'count' });
    expect(mayStoreRulesBlob(full, { hash: full[0]!.hash, type: RULES_MIME, data: gz(100) })).toEqual({ ok: true, exists: true });
    const big = [row('a', NOW, RULES_TABLE_MAX - 50)];
    expect(mayStoreRulesBlob(big, { hash: h('f'), type: RULES_MIME, data: gz(100) })).toEqual({ ok: false, reason: 'total' });
    expect(mayStoreRulesBlob(big, { hash: h('f'), type: RULES_MIME, data: gz(50) })).toEqual({ ok: true, exists: false });
  });

  it('deutsche Fehlermeldungen mit passendem Status', () => {
    expect(rulesUploadError('size').status).toBe(413);
    expect(rulesUploadError('type').status).toBe(415);
    expect(rulesUploadError('total').text).toMatch(/zu groß/);
  });
});

describe('Regelwerk: Aufräumen und Freigeben', () => {
  const old = NOW - RULES_FRESH_MS - 1;
  const rows = [row('a', old), row('b', old), row('c', old), row('d', NOW - 1000)];

  it('räumt nur Ungenanntes nach der Frist weg', () => {
    expect(rulesBlobsToDrop(rows, release, NOW)).toEqual([h('c')]);
    expect(rulesBlobsToDrop(rows, null, NOW)).toEqual([h('a'), h('b'), h('c')]);
    expect(rulesBlobsToDrop(rows, null, NOW, [h('a')])).toEqual([h('b'), h('c')]);
  });

  it('nimmt eine Freigabe nur an, wenn alle Stücke liegen', () => {
    expect(acceptRelease(release, rows, NOW)).toEqual({ ok: true, release, drop: [h('c')] });
    const next: RulesRelease = { ...release, index: h('d'), blobs: [h('d'), h('b')] };
    expect(acceptRelease(next, rows, NOW)).toEqual({ ok: true, release: next, drop: [h('a'), h('c')] });
    expect(acceptRelease({ ...release, blobs: [h('a'), h('e')] }, rows, NOW)).toEqual({ ok: false, missing: [h('e')] });
  });

  it('Zurückziehen geht immer und räumt alles Alte weg', () => {
    expect(acceptRelease(null, rows, NOW)).toEqual({ ok: true, release: null, drop: [h('a'), h('b'), h('c')] });
    expect(acceptRelease(null, [], NOW)).toEqual({ ok: true, release: null, drop: [] });
  });
});

describe('Regelwerk: Lesen', () => {
  it('Spielleiter alles, Spieler nur die Freigabe, Gäste nie', () => {
    expect(mayReadRulesBlob({ role: 'sl' }, null, h('c'))).toBe(true);
    expect(mayReadRulesBlob({ role: 'player', id: 'spieler1' }, release, h('b'))).toBe(true);
    expect(mayReadRulesBlob({ role: 'player', id: 'spieler1' }, release, h('c'))).toBe(false);
    expect(mayReadRulesBlob({ role: 'player', id: 'spieler1' }, null, h('a'))).toBe(false);
    expect(mayReadRulesBlob(null, release, h('a'))).toBe(false);
  });
});
