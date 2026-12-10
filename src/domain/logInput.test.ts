import { describe, expect, it } from 'vitest';
import { insertMention, matchesPlaceCommand, mentionAt, pagesAtPlace, pagesNamed, parsePlaceCommand, parseSlash, slashQuery } from './logInput';
import { newPage } from './pages';
import { buildTree } from './tree';

describe('„@“ nennt eine Seite', () => {
  it('beginnt nur am Wortanfang', () => {
    expect(mentionAt('@wir', 4)).toEqual({ from: 0, query: 'wir' });
    expect(mentionAt('Die Gruppe trifft @', 19)).toEqual({ from: 18, query: '' });
    expect(mentionAt('(@ort', 5)).toEqual({ from: 1, query: 'ort' });
    expect(mentionAt('post@ort', 8)).toBeNull();
    expect(mentionAt('ohne Zeichen', 5)).toBeNull();
  });

  it('reicht bis zur Schreibmarke und endet mit Leerzeichen, Umbruch oder nach vier Wörtern', () => {
    expect(mentionAt('@alte mühle steht', 11)).toEqual({ from: 0, query: 'alte mühle' });
    expect(mentionAt('@alte ', 6)).toBeNull();
    expect(mentionAt('@alte\nmühle', 11)).toBeNull();
    expect(mentionAt('@eins zwei drei vier fünf', 25)).toBeNull();
    expect(mentionAt(`@${'x'.repeat(41)}`, 42)).toBeNull();
    expect(mentionAt('@a @b', 5)).toEqual({ from: 3, query: 'b' });
  });

  it('ersetzt das Getippte durch den bloßen Namen', () => {
    expect(insertMention('Sie treffen @wir', 12, 16, 'Wirt')).toEqual({ text: 'Sie treffen Wirt ', caret: 17 });
    expect(insertMention('Sie treffen @wir.', 12, 16, 'Wirt')).toEqual({ text: 'Sie treffen Wirt.', caret: 16 });
    expect(insertMention('@wir am Tor', 0, 4, 'Wirt')).toEqual({ text: 'Wirt am Tor', caret: 4 });
  });
});

describe('„/“ am Zeilenanfang', () => {
  it('sucht die Art, solange kein Leerzeichen folgt', () => {
    expect(slashQuery('/')).toBe('');
    expect(slashQuery('/ger')).toBe('ger');
    expect(slashQuery('/ger ')).toBeNull();
    expect(slashQuery('Text /ger')).toBeNull();
    expect(slashQuery('')).toBeNull();
  });

  it('der schnelle Weg nimmt ein eindeutiges Kürzel samt Text', () => {
    expect(parseSlash('/gerücht In der Mühle spukt es')).toEqual({ mark: 'rumor', text: 'In der Mühle spukt es' });
    expect(parseSlash('/kampf  drei Wölfe ')).toEqual({ mark: 'fight', text: 'drei Wölfe' });
    expect(parseSlash('/e etwas')).toBeNull();
    expect(parseSlash('/xyz etwas')).toBeNull();
    expect(parseSlash('/kampf')).toBeNull();
    expect(parseSlash('kein Kürzel')).toBeNull();
  });
});

describe('Hier am Ort', () => {
  const page = (id: string, parentId: string | null, order: number) => newPage({ id, parentId, order, now: 0, title: `Ort ${id}` });
  const tree = buildTree([page('a', null, 1), page('b', 'a', 1), page('c', 'a', 2), page('d', null, 2)]);

  it('nennt den Ort und die Seiten darunter', () => {
    expect(pagesAtPlace(tree, 'a').map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(pagesAtPlace(tree, 'a', 2).map((p) => p.id)).toEqual(['a', 'b']);
    expect(pagesAtPlace(tree, 'd').map((p) => p.id)).toEqual(['d']);
  });

  it('ohne Ort oder ohne Seite nichts', () => {
    expect(pagesAtPlace(tree, null)).toEqual([]);
    expect(pagesAtPlace(tree, 'fehlt')).toEqual([]);
  });
});

describe('„/ort Name“ wechselt den Ort der Gruppe', () => {
  it('erkennt das Kürzel und gibt den Namen zurück', () => {
    expect(parsePlaceCommand('/ort Alte Mühle')).toBe('Alte Mühle');
    expect(parsePlaceCommand('/Ort   Alte   Mühle ')).toBe('Alte Mühle');
    expect(parsePlaceCommand('/reise Furt')).toBe('Furt');
    expect(parsePlaceCommand('/weiter Furt')).toBe('Furt');
    expect(parsePlaceCommand('/gehen Furt')).toBe('Furt');
    expect(parsePlaceCommand('/ort')).toBe('');
    expect(parsePlaceCommand('/ort ')).toBe('');
    // Kein Ortswechsel: andere Kürzel, gewöhnlicher Text, „/“ mitten in der Zeile.
    expect(parsePlaceCommand('/orte Furt')).toBeNull();
    expect(parsePlaceCommand('/kampf Furt')).toBeNull();
    expect(parsePlaceCommand('Am Ort ist es still')).toBeNull();
    expect(parsePlaceCommand(' /ort Furt')).toBeNull();
    // Das Kürzel wird nie als Art gelesen – sonst stünde „/ort …“ als Notiz im Buch.
    expect(parseSlash('/ort Furt')).toBeNull();
  });

  it('steht in der Auswahl, sobald das Getippte dazu passt', () => {
    expect(matchesPlaceCommand('o')).toBe(true);
    expect(matchesPlaceCommand('ORT')).toBe(true);
    expect(matchesPlaceCommand('rei')).toBe(true);
    expect(matchesPlaceCommand('')).toBe(false);
    expect(matchesPlaceCommand('orte')).toBe(false);
    expect(matchesPlaceCommand('kampf')).toBe(false);
  });

  it('findet die Seite nur beim genauen Namen oder Zweitnamen', () => {
    const named = (id: string, title: string) => newPage({ id, parentId: null, order: 0, now: 0, title });
    const mill = { ...named('m', 'Alte Mühle'), aliases: ['Mühlhof'] };
    const ford = named('f', 'Furt');
    const gone = { ...named('g', 'Furt'), deletedAt: 5 };
    const template = { ...named('t', 'Furt'), isTemplate: true };
    const pages = [mill, ford, gone, template];
    expect(pagesNamed(pages, 'alte mühle').map((p) => p.id)).toEqual(['m']);
    expect(pagesNamed(pages, ' Mühlhof ').map((p) => p.id)).toEqual(['m']);
    expect(pagesNamed(pages, 'Furt').map((p) => p.id)).toEqual(['f']);
    expect(pagesNamed(pages, 'Mühle')).toEqual([]);
    expect(pagesNamed(pages, '')).toEqual([]);
    expect(pagesNamed([...pages, named('f2', 'furt')], 'Furt').map((p) => p.id)).toEqual(['f', 'f2']);
  });
});
