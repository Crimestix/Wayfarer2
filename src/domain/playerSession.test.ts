import { describe, expect, it } from 'vitest';
import { finalCloseText, parseInvite, parseInviteLink, playerImageUrl, reconnectDelay, socketUrl } from './playerSession';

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
