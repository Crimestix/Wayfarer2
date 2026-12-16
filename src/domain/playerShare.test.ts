import { describe, expect, it } from 'vitest';
import { newPage } from './pages';
import { HISTORY_LIMIT, isImageHash, isToken, parseServerMessage, pushHistory, type ShownItem } from './playerProtocol';
import { fitWithin, inviteLink, normalizeServiceUrl, personalLink, reviveShownFor, revivePlayerLink, shareImageLabels, shareImages } from './playerShare';
import type { DocNode, Page } from './types';

const img = (file: string): DocNode => ({ type: 'image', attrs: { file, alt: '' } });
const para = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });

function page(over: Partial<Page>): Page {
  return { ...newPage({ id: 'p', parentId: null, order: 0, now: 1, title: 'Händlerin' }), ...over };
}

describe('Bilder zum Zeigen', () => {
  it('bietet Seitenleiste, Banner und Text an, in dieser Reihenfolge und jedes nur einmal', () => {
    const p = page({
      blocks: [{ id: 'b', kind: 'image', file: 'portrait.png', caption: 'Porträt' }, { id: 'c', kind: 'image', file: null, caption: '' }],
      banner: { file: 'banner.jpg', offsetY: 50 },
      content: { type: 'doc', content: [para(img('text.png')), img('portrait.png')] },
    });
    expect(shareImages(p).map((i) => [i.file, i.source])).toEqual([
      ['portrait.png', 'side'],
      ['banner.jpg', 'banner'],
      ['text.png', 'text'],
    ]);
  });

  it('bietet nie ein Bild aus einem Geheimnis an', () => {
    const p = page({ content: { type: 'doc', content: [{ type: 'secret', content: [img('geheim.png')] }, img('offen.png')] } });
    expect(shareImages(p).map((i) => i.file)).toEqual(['offen.png']);
  });

  it('liest Textreiter, aber keine Karten', () => {
    const p = page({
      tabs: [
        { id: 't', name: 'Mehr', content: { type: 'doc', content: [img('reiter.png')] } },
        { id: 'm', name: 'Karte', content: { type: 'doc', content: [img('karte.png')] }, map: { file: 'k.png', width: 1, height: 1, pins: [] } as never },
      ],
    });
    expect(shareImages(p).map((i) => i.file)).toEqual(['reiter.png']);
  });
});

describe('Beschriftung der Bilder', () => {
  it('nummeriert je Herkunft und nimmt sonst die Bildunterschrift', () => {
    const labels = shareImageLabels([
      { file: 'a', source: 'side', caption: '' },
      { file: 'b', source: 'banner', caption: '' },
      { file: 'c', source: 'text', caption: '' },
      { file: 'd', source: 'text', caption: 'Karte des Hafens' },
      { file: 'e', source: 'text', caption: '' },
    ]);
    expect(labels).toEqual(['Bild der Seitenleiste', 'Banner', 'Bild im Text 1', 'Karte des Hafens', 'Bild im Text 3']);
  });
});

describe('Verbindung zum Tisch', () => {
  it('nimmt nur vollständige Angaben an', () => {
    expect(revivePlayerLink({ url: 'https://spiel.example.org/', table: 'abc', key: 'k', code: 'c' })).toEqual({ url: 'https://spiel.example.org', table: 'abc', key: 'k', code: 'c' });
    expect(revivePlayerLink({ url: 'ftp://x', table: 'a', key: 'k', code: 'c' })).toBeNull();
    expect(revivePlayerLink({ url: 'https://x.org', table: '', key: 'k', code: 'c' })).toBeNull();
    expect(revivePlayerLink(null)).toBeNull();
  });

  it('baut den Einladungslink mit dem Code hinter „#“', () => {
    expect(inviteLink({ url: 'http://localhost:8787', table: 'tisch1', key: 'k', code: 'abc123' })).toBe('http://localhost:8787/t/tisch1#abc123');
  });

  it('baut den persönlichen Link eines Spielers', () => {
    const key = 'K'.repeat(40);
    expect(personalLink({ url: 'https://spiel.example.org', table: 'tisch1' }, 'spieler1', key)).toBe(`https://spiel.example.org/t/tisch1#p.spieler1.${key}`);
  });

  it('räumt die Adresse des Dienstes auf', () => {
    expect(normalizeServiceUrl(' https://spiel.example.org/pfad/ ')).toBe('https://spiel.example.org');
    expect(normalizeServiceUrl('kein Link')).toBeNull();
  });

  it('erlaubt unverschlüsselt nur diesen Rechner', () => {
    expect(normalizeServiceUrl('http://spiel.example.org')).toBeNull();
    expect(normalizeServiceUrl('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    expect(normalizeServiceUrl('http://localhost:8787/')).toBe('http://localhost:8787');
  });

  it('merkt sich, was gezeigt wurde', () => {
    expect(reviveShownFor({ page: 'p', id: 'x' })).toEqual({ page: 'p', id: 'x' });
    expect(reviveShownFor({ page: 'p' })).toBeNull();
  });
});

describe('Sprache des Dienstes', () => {
  it('prüft Kennungen und Prüfsummen', () => {
    expect(isToken('abcDEF12')).toBe(true);
    expect(isToken('ab')).toBe(false);
    expect(isToken('ab/../cd')).toBe(false);
    expect(isImageHash('a'.repeat(64))).toBe(true);
    expect(isImageHash('A'.repeat(64))).toBe(false);
  });

  it('liest nur bekannte Nachrichten', () => {
    expect(parseServerMessage('{"t":"shown","shown":null,"history":[]}')).toEqual({ t: 'shown', shown: null, history: [] });
    expect(parseServerMessage('{"t":"boese"}')).toBeNull();
    expect(parseServerMessage('kaputt')).toBeNull();
  });

  it('„Bisher gezeigt“: Neues vorn, kein Doppel, begrenzt', () => {
    const item = (id: string, title: string): ShownItem => ({ id, title, image: null, at: 0 });
    const h = pushHistory([item('1', 'A'), item('2', 'B')], item('3', 'A'));
    expect(h.map((x) => x.id)).toEqual(['3', '2']);
    let long: ShownItem[] = [];
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) long = pushHistory(long, item(String(i), `T${i}`));
    expect(long).toHaveLength(HISTORY_LIMIT);
  });

  it('verkleinert nur, nie größer', () => {
    expect(fitWithin(3200, 1600)).toEqual({ width: 1600, height: 800 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
