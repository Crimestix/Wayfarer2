import { describe, expect, it } from 'vitest';
import {
  chooseInvite,
  chooseOpenedInvite,
  chooseStartInvite,
  codeFallbackOf,
  deviceLabel,
  finalCloseText,
  inviteImageUrl,
  invitePath,
  inviteSocketUrl,
  JOIN_ATTEMPT_MS,
  joinBody,
  joinUrl,
  parseInvite,
  parseInviteLink,
  parseJoinReply,
  playerImageUrl,
  readInvite,
  readInviteLink,
  reconnectDelay,
  resendDelay,
  reviveInvite,
  reviveJoinAttempt,
  rulesRetryDelay,
  sessionOf,
  playerSocketUrl,
  socketUrl,
  wantsHomeHint,
  type Invite,
} from './playerSession';

describe('Einladungslink', () => {
  it('liest Tisch und Code', () => {
    expect(parseInvite('/t/tisch123', '#code456', null)).toEqual({ table: 'tisch123', code: 'code456' });
  });

  it('nimmt den gemerkten Code, wenn der Link keinen mehr hat', () => {
    const r = { table: 'tisch123', code: 'code456' };
    expect(parseInvite('/t/tisch123', '', r)).toEqual(r);
    expect(parseInvite('/t/anderer9', '', r)).toBeNull();
    expect(parseInvite('/', '', r)).toEqual(r);
  });

  it('weist Unsinn ab', () => {
    expect(parseInvite('/t/../x', '#code456', null)).toBeNull();
    expect(parseInvite('/t/tisch123', '#a', null)).toBeNull();
  });
});

describe('Adressen', () => {
  const s = { table: 'tisch123', code: 'code456' };
  it('baut die Live-Verbindung', () => {
    expect(socketUrl('https://spiel.example.org', s, 'geraet01', 'Anna Lena')).toBe(
      'wss://spiel.example.org/api/t/tisch123/ws?rolle=spieler&k=code456&geraet=geraet01&name=Anna+Lena',
    );
  });
  it('baut Bildadressen', () => {
    expect(playerImageUrl(s, 'ab')).toBe('/api/t/tisch123/bild/ab?k=code456');
  });
  it('wartet immer länger, aber nie ewig', () => {
    expect([0, 1, 2, 10].map(reconnectDelay)).toEqual([1000, 2000, 4000, 20000]);
  });
});

describe('Eingefügter Link und Abschiede', () => {
  it('liest einen ganzen Einladungslink', () => {
    expect(parseInviteLink(' https://spiel.example.org/t/tisch123#code456 ')).toEqual({ table: 'tisch123', code: 'code456' });
    expect(parseInviteLink('https://spiel.example.org/t/tisch123')).toBeNull();
    expect(parseInviteLink('Hallo')).toBeNull();
  });
  it('kennt die endgültigen Schließgründe', () => {
    expect(finalCloseText(4003)).toContain('getrennt');
    expect(finalCloseText(4004)).toContain('nicht mehr');
    expect(finalCloseText(1006)).toBeNull();
  });
});

describe('Persönlicher Link', () => {
  const key = 'K'.repeat(40);
  const mine: Invite = { kind: 'player', table: 'tisch123', player: 'spieler1', key };
  const code: Invite = { kind: 'code', table: 'tisch123', code: 'code456' };

  it('liest beide Formen', () => {
    expect(readInvite('/t/tisch123', '#code456', null)).toEqual(code);
    expect(readInvite('/t/tisch123', `#p.spieler1.${key}`, null)).toEqual(mine);
    expect(readInviteLink(`https://spiel.example.org/t/tisch123#p.spieler1.${key}`)).toEqual(mine);
  });

  it('verwirft kaputte Links', () => {
    expect(readInvite('/t/tisch123', '#p.spieler1', null)).toBeNull();
    expect(readInvite('/t/tisch123', '#p.spieler1.kurz', null)).toBeNull();
    expect(readInvite('/t/tisch123', `#p.spieler1.${key}.mehr`, null)).toBeNull();
    expect(readInvite('/t/tisch123', `#p.sp/ieler.${key}`, null)).toBeNull();
    expect(readInvite('/t/../x', '#code456', null)).toBeNull();
    expect(readInviteLink('kein Link')).toBeNull();
  });

  it('nimmt den gemerkten Zugang, wenn der Link keinen hat', () => {
    expect(readInvite('/t/tisch123', '', mine)).toEqual(mine);
    expect(readInvite('/t/anderer9', '', mine)).toBeNull();
    expect(readInvite('/', '', mine)).toEqual(mine);
  });

  it('ein reiner Einladungslink legt auf einem bekannten Gerät keinen zweiten Spieler an', () => {
    expect(chooseInvite(code, mine)).toBe(mine);
    expect(chooseInvite(code, { ...mine, table: 'anderer9' })).toBe(code);
    expect(chooseInvite(null, mine)).toBe(mine);
    const other: Invite = { ...mine, player: 'spieler2' };
    expect(chooseInvite(other, mine)).toBe(other);
  });

  it('ein Symbol mit altem Schlüssel öffnet den zuletzt benutzten Zugang – der andere ist der Ersatz', () => {
    const fresh: Invite = { ...mine, key: 'n'.repeat(40) };
    // Startbildschirm: Adresse mit altem Schlüssel, gemerkt ist der neue.
    expect(chooseStartInvite(mine, fresh)).toEqual({ invite: fresh, fallback: mine });
    // Safari mit dem neuen Link, gemerkt ist noch der alte: erst der gemerkte, gilt er nicht, der neue.
    expect(chooseStartInvite(fresh, mine)).toEqual({ invite: mine, fallback: fresh });
    // Gleich: kein Ersatz nötig.
    expect(chooseStartInvite(mine, mine)).toEqual({ invite: mine, fallback: null });
    // Ein anderer Spieler im Link geht vor, ohne Ersatz.
    const other: Invite = { ...mine, player: 'spieler2' };
    expect(chooseStartInvite(other, mine)).toEqual({ invite: other, fallback: null });
    // Reiner Einladungslink auf bekanntem Gerät: wie bisher der bekannte Spieler.
    expect(chooseStartInvite(code, mine)).toEqual({ invite: mine, fallback: null });
    expect(chooseStartInvite(null, null)).toEqual({ invite: null, fallback: null });
  });

  it('der Hinweis „Zum Home-Bildschirm“ kommt bei jedem neuen persönlichen Link – nicht vom Startbildschirm', () => {
    expect(wantsHomeHint(mine, null, false)).toBe(true);
    expect(wantsHomeHint(mine, { ...mine, key: 'n'.repeat(40) }, false)).toBe(true);
    expect(wantsHomeHint(mine, mine, false)).toBe(false);
    expect(wantsHomeHint(mine, null, true)).toBe(false);
    expect(wantsHomeHint(code, null, false)).toBe(false);
  });

  it('benennt Geräte so, dass der Spielleiter sie unterscheiden kann', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';
    expect(deviceLabel(iphone, { touchMac: false, standalone: true })).toBe('iPhone · Startbildschirm');
    expect(deviceLabel(iphone, { touchMac: false, standalone: false })).toBe('iPhone · Browser');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', { touchMac: true, standalone: false })).toBe('iPad · Browser');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 15)', { touchMac: false, standalone: false })).toBe('Android · Browser');
    expect(playerSocketUrl('https://spiel.example.org', mine, 'geraet01', 'iPhone · Browser')).toContain('&name=iPhone+%C2%B7+Browser');
  });

  it('schreibt die Adresse für den Startbildschirm', () => {
    expect(invitePath(mine)).toBe(`/t/tisch123#p.spieler1.${key}`);
    expect(invitePath(code)).toBe('/t/tisch123#code456');
    expect(readInvite('/t/tisch123', invitePath(mine).split('#')[1] ?? '', null)).toEqual(mine);
  });

  it('liest gemerkte Zugänge, auch das alte Format', () => {
    expect(reviveInvite({ table: 'tisch123', code: 'code456' })).toEqual(code);
    expect(reviveInvite(mine)).toEqual(mine);
    expect(reviveInvite({ kind: 'player', table: 'tisch123', player: 'spieler1', key: 'x' })).toBeNull();
    expect(reviveInvite(null)).toBeNull();
    expect(sessionOf(code)).toEqual({ table: 'tisch123', code: 'code456' });
    expect(sessionOf(mine)).toBeNull();
  });

  it('baut die Adressen für Beitreten, Verbindung und Bilder', () => {
    expect(joinUrl('https://spiel.example.org', 'tisch123')).toBe('https://spiel.example.org/api/t/tisch123/beitreten');
    expect(JSON.parse(joinBody('code456', 'Ilka'))).toEqual({ code: 'code456', name: 'Ilka' });
    expect(parseJoinReply({ player: 'spieler1', key, name: 'Ilka' })).toEqual({ player: 'spieler1', key, name: 'Ilka' });
    expect(parseJoinReply({ player: 'spieler1' })).toBeNull();
    expect(inviteSocketUrl('https://spiel.example.org', mine, 'geraet01', 'egal')).toBe(
      `wss://spiel.example.org/api/t/tisch123/ws?rolle=spieler&p=spieler1&s=${key}&geraet=geraet01`,
    );
    expect(inviteSocketUrl('https://spiel.example.org', code, 'geraet01', 'Ilka')).toBe(socketUrl('https://spiel.example.org', { table: 'tisch123', code: 'code456' }, 'geraet01', 'Ilka'));
    expect(inviteImageUrl(mine, 'ab')).toBe(`/api/t/tisch123/bild/ab?p=spieler1&s=${key}`);
    expect(inviteImageUrl(code, 'ab')).toBe('/api/t/tisch123/bild/ab?k=code456');
  });
});

describe('codeFallbackOf', () => {
  const code = { kind: 'code', table: 't1', code: 'c1' } as const;
  const player = { kind: 'player', table: 't1', player: 'p1', key: 'k1' } as const;
  it('gibt den Einladungslink zurück, wenn statt seiner der gemerkte Spieler desselben Tisches genommen wurde', () => {
    expect(chooseInvite(code, player)).toBe(player);
    expect(codeFallbackOf(code, player)).toBe(code);
  });
  it('sonst nichts', () => {
    expect(codeFallbackOf(player, player)).toBeNull();
    expect(codeFallbackOf(code, code)).toBeNull();
    expect(codeFallbackOf(code, { ...player, table: 't2' })).toBeNull();
    expect(codeFallbackOf(null, player)).toBeNull();
  });
});

describe('Link in der offenen App, Wiederholen', () => {
  const old: Invite = { kind: 'player', table: 'tisch123', player: 'spieler1', key: 'a'.repeat(40) };
  const fresh: Invite = { ...old, key: 'b'.repeat(40) };
  const code: Invite = { kind: 'code', table: 'tisch123', code: 'code4567' };

  it('ein neuer persönlicher Link gilt sofort, der alte bleibt Rückfall', () => {
    expect(chooseOpenedInvite(fresh, old)).toEqual({ invite: fresh, fallback: old, codeFallback: null });
    expect(chooseOpenedInvite({ ...fresh, player: 'spieler2' }, old).fallback).toBeNull();
  });

  it('ein neuer Einladungslink ersetzt den alten, ein bekannter Spieler geht vor', () => {
    expect(chooseOpenedInvite(code, { ...code, code: 'alt45678' }).invite).toEqual(code);
    expect(chooseOpenedInvite(code, old)).toEqual({ invite: old, fallback: null, codeFallback: code });
  });

  it('Kennung des Beitritts: im Rumpf, je Tisch, eine Stunde lang dieselbe', () => {
    const id = 'c'.repeat(48);
    expect(JSON.parse(joinBody('code4567', 'Test', id))).toEqual({ code: 'code4567', name: 'Test', versuch: id });
    expect(JSON.parse(joinBody('code4567', 'Test'))).toEqual({ code: 'code4567', name: 'Test' });
    expect(reviveJoinAttempt({ table: 'tisch123', id, at: 1000 }, 'tisch123', 2000)).toBe(id);
    expect(reviveJoinAttempt({ table: 'tisch123', id, at: 1000 }, 'anderer1', 2000)).toBeNull();
    expect(reviveJoinAttempt({ table: 'tisch123', id, at: 1000 }, 'tisch123', 1000 + JOIN_ATTEMPT_MS)).toBeNull();
    expect(reviveJoinAttempt({ table: 'tisch123', id: 'kurz', at: 1000 }, 'tisch123', 2000)).toBeNull();
  });

  it('Pausen wachsen bis zur Grenze', () => {
    expect([0, 1, 2, 3, 9].map(resendDelay)).toEqual([5000, 10_000, 20_000, 30_000, 30_000]);
    expect(rulesRetryDelay(0)).toBe(4000);
    expect(rulesRetryDelay(20)).toBe(120_000);
  });
});
