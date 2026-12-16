import { describe, expect, it } from 'vitest';
import { DE_PDF_SPELL, DE_PLAIN_LORE, EN_PDF_CLASS } from './__fixtures__/pasteSamples';
import { detectLanguage, looksStructured, pasteParse } from './pasteParse';
import type { PasteHtmlNode } from './pasteTypes';

// Läuft in der Umgebung `node`: der Kern braucht kein DOM. HTML-Bäume hier von Hand; alle Texte erfunden.

const t = (text: string): PasteHtmlNode => ({ t: 'text', text });
const el = (tag: string, ...children: (PasteHtmlNode | string)[]): PasteHtmlNode => ({
  t: 'el', tag, attrs: {}, children: children.map((c) => (typeof c === 'string' ? t(c) : c)),
});

describe('detectLanguage (A12)', () => {
  it('englische Proben → en/sicher', () => {
    for (const s of [
      'You gain proficiency in the Intimidation skill, and you learn to speak Primordial.',
      'Casting Time: Action. Range: 60 feet. Duration: Instantaneous.',
      'As a Bonus Action, you can flare the coal once per Long Rest.',
    ]) expect(detectLanguage(s), s).toEqual({ lang: 'en', sure: 'sure' });
  });

  it('deutsche Proben → de/sicher (Umlaute zählen doppelt)', () => {
    for (const s of [
      'Du erhältst Übung in der Fertigkeit Naturkunde.',
      'Zeitaufwand: Aktion. Reichweite: 18 Meter. Wirkungsdauer: Konzentration.',
      'Größe: Klein, Bewegungsrate 9 Meter',
    ]) expect(detectLanguage(s), s).toEqual({ lang: 'de', sure: 'sure' });
  });

  it('zu wenig Text oder Gleichstand → unsicher', () => {
    expect(detectLanguage('Level 3').sure).toBe('unsure');
    expect(detectLanguage('')).toEqual({ lang: 'de', sure: 'unsure' });
    expect(detectLanguage('the you der die')).toEqual({ lang: 'de', sure: 'unsure' });
  });
});

describe('pasteParse', () => {
  it('A13: Klartext-Weg mit Titel und einem Absatz', () => {
    expect(pasteParse(null, DE_PLAIN_LORE)).toEqual({
      source: 'text',
      lang: 'de',
      langSure: 'sure',
      blocks: [
        { type: 'h', level: 1, c: [{ text: 'Die Brückenwächter von Varn' }] },
        { type: 'p', c: [{ text: 'Seit dem dritten Winter nach dem Bruch bewachen die Brückenwächter die alte Steinbrücke. Niemand weiß, wer sie bezahlt.' }] },
      ],
      hints: [],
    });
  });

  it('A14: HTML hat Vorrang vor dem Klartext', () => {
    const html = el('body', el('h2', 'Grauwasser'), el('p', el('strong', 'Größe:'), ' Klein'));
    const doc = pasteParse(html, 'ganz anderer Klartext');
    expect(doc.source).toBe('html');
    expect(doc.blocks).toEqual([
      { type: 'h', level: 2, c: [{ text: 'Grauwasser' }] },
      { type: 'p', c: [{ text: 'Größe:', b: true }, { text: ' Klein' }] },
    ]);
  });

  it('A14: HTML nur aus Leerraum → Klartext-Weg', () => {
    const html = el('body', el('p', ' \n '), el('div'));
    const doc = pasteParse(html, DE_PLAIN_LORE);
    expect(doc.source).toBe('text');
    expect(doc.blocks).toHaveLength(2);
  });

  it('PDF-Hinweise landen im Dokument', () => {
    const doc = pasteParse(null, EN_PDF_CLASS);
    expect(doc.lang).toBe('en');
    expect(doc.hints.map((h) => h.code)).toEqual(['pdf-cleaned', 'heading-unsure', 'table-unsure', 'table-unsure']);
  });

  it('unsichere Sprache → Hinweis lang-unsure', () => {
    const doc = pasteParse(null, 'Grauwasser\n\nVarn 3');
    expect(doc.langSure).toBe('unsure');
    expect(doc.hints).toContainEqual({ code: 'lang-unsure', text: 'Sprache nicht eindeutig – Deutsch angenommen.' });
  });

  it('nichts Lesbares → leeres Dokument ohne Hinweise', () => {
    expect(pasteParse(null, '  \n ')).toEqual({ source: 'text', lang: 'de', langSure: 'unsure', blocks: [], hints: [] });
    expect(pasteParse(el('body'), '').blocks).toEqual([]);
  });

  it('rein: gleiche Eingabe, gleiches Ergebnis', () => {
    expect(pasteParse(null, DE_PDF_SPELL)).toEqual(pasteParse(null, DE_PDF_SPELL));
  });
});

describe('looksStructured', () => {
  const filler = (n: number): string => 'Der Nebel liegt still über dem Wasser von Grauwasser. '.repeat(n);

  it('kurzer Text: nie', () => {
    expect(looksStructured(null, DE_PDF_SPELL)).toBe(false);
  });

  it('lang mit zwei Stufen-Überschriften', () => {
    const text = `Lanternkeeper\n\nLevel 1: Wick Sense\n${filler(6)}\n\nLevel 2: Shade Step\n${filler(6)}`;
    expect(looksStructured(null, text)).toBe(true);
  });

  it('lang mit Zauber-Grad-Zeile und Kopfzeilen', () => {
    expect(looksStructured(null, `${DE_PDF_SPELL}\n${filler(10)}`)).toBe(true);
  });

  it('HTML: Titel und drei Überschriften', () => {
    const html = el('body', el('h1', 'Varn'), el('h2', 'Hafen'), el('p', filler(4)), el('h2', 'Brücke'), el('p', filler(4)), el('h2', 'Markt'), el('p', filler(4)));
    expect(looksStructured(html, '')).toBe(true);
  });

  it('langer Fließtext ohne Gliederung: nein', () => {
    expect(looksStructured(null, filler(20))).toBe(false);
    expect(looksStructured(null, `Varn\n\n${filler(20)}`)).toBe(false);
  });
});

describe('Klartext im HTML', () => {
  it('<pre> und ein HTML-Absatz ohne Struktur nehmen den Klartext-Weg (Zeilen und Spalten bleiben)', () => {
    const pre = { t: 'el' as const, tag: 'body', attrs: {}, children: [{ t: 'el' as const, tag: 'pre', attrs: {}, children: [{ t: 'text' as const, text: 'Funkenrad\nLevel    Bonus\n1    +2\n2    +3\n\nDas Rad dreht sich.' }] }] };
    const doc = pasteParse(pre, '');
    expect(doc.source).toBe('text');
    expect(doc.blocks.map((b) => b.type)).toEqual(['h', 'table', 'p']);
    const flat = { t: 'el' as const, tag: 'body', attrs: {}, children: [{ t: 'text' as const, text: 'Funkenrad Level Bonus 1 +2' }] };
    expect(pasteParse(flat, 'Funkenrad\nLevel    Bonus\n1    +2\n2    +3').blocks.map((b) => b.type)).toEqual(['h', 'table']);
  });
});
