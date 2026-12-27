// @vitest-environment jsdom
// Einlesewege für ganze Kapitel: Strg+A sauber, Abschnitte, gestaffelte Seltenheit, Listen-Hinweis, Sammelkorb.
// Alle Texte, Namen und Seiten sind erfunden (eigene Welt); nur der Aufbau folgt einer Regel-Webseite.
import { msLimit } from './testLimit';
import { describe, expect, it } from 'vitest';
import { basketAdd, basketNextIndex, bulkDefaultChoices, bulkEntries, pasteDefaultChoices, type BulkFile } from './pasteBulk';
import { isNameListOnly, joinWithPrevious, pasteEntries } from './pasteEntries';
import { htmlClipContent, htmlMainContent, htmlPlainText, htmlTreeFromDom } from './pasteHtml';
import { buildPasteContext, entriesToPages } from './pastePages';
import { clipContent, looksStructured, pasteParse, pasteParseClip } from './pasteParse';
import { inferRules, itemLine, itemLineDe } from './pasteRules';
import { joinInList, pasteTwins } from './pasteView';
import type { PasteEntry, PasteHtmlNode } from './pasteTypes';
import { newPage } from './pages';
import type { Page } from './types';

const tree = (html: string): PasteHtmlNode => htmlTreeFromDom(new DOMParser().parseFromString(html, 'text/html').body);
const counter = () => {
  let i = 0;
  return () => `n${++i}`;
};
const fromClip = (html: string, text = ''): PasteEntry[] => pasteEntries(pasteParseClip(tree(html), text));
const fromHtml = (html: string): PasteEntry[] => pasteEntries(pasteParse(tree(html), ''));
const all = (e: PasteEntry): string => JSON.stringify(e.blocks);

const spell = (name: string, level: number) =>
  `<h3>${name}</h3><p><em>Level ${level} Evocation (Wizard)</em></p><p><strong>Casting Time:</strong> Action</p>`
  + `<p><strong>Range:</strong> 60 feet</p><p><strong>Components:</strong> V, S</p><p><strong>Duration:</strong> Instantaneous</p>`
  + `<p>A made-up spark of ${name.toLowerCase()} light hits one creature you can see.</p>`;
const item = (name: string, line = 'Wondrous Item, uncommon') => `<h3>${name}</h3><p><em>${line}</em></p><p>This invented trinket of ${name.toLowerCase()} hums softly while you carry it.</p>`;

/** Eine ganze Seite, mit Strg+A markiert und kopiert: Kopfmenü, Brotkrumen, Inhalt mit Randkasten, Blättern, Fußzeile. */
const FRAMED = `<div class="page">
  <header class="site-masthead"><a>Weltwerk-Probe</a><span>Anmelden</span><span>Marktplatz</span></header>
  <div class="site-menu"><ul><li><a>Bücher</a></li><li><a>Werkzeuge</a></li></ul></div>
  <nav class="crumbs"><a>Start</a> › <a>Quellen</a> › <a>Probebuch</a></nav>
  <main>
    <h1>Kapitel 7: Probezauber</h1>
    <p>Dieses erfundene Kapitel sammelt Probezauber einer ausgedachten Welt.</p>
    ${spell('Glimmerpfeil', 2)}
    <aside class="text--rules-sidebar"><p>Randkasten: ein erfundener Hinweis zum Glimmern.</p></aside>
    ${spell('Nebelfunke', 1)}
    <div class="chapter-footer-links"><a>« Previous: Kapitel 6</a> <a>Next: Kapitel 8 »</a></div>
  </main>
  <footer><p>Impressum, Rechtliches und Kekse</p></footer>
</div>`;

describe('Strg+A: Rahmen fällt weg', () => {
  it('nur der Inhalt von <main>: keine Müllseite, kein verschmutzter Eintrag, Randkasten bleibt', () => {
    const list = fromClip(FRAMED, 'Weltwerk-Probe Anmelden Marktplatz Bücher Werkzeuge Start Quellen');
    const titles = list.map((e) => e.title);
    expect(titles).toEqual(['Kapitel 7: Probezauber', 'Glimmerpfeil', 'Nebelfunke']);
    const text = JSON.stringify(list);
    for (const noise of ['Anmelden', 'Marktplatz', 'Bücher', 'Quellen', 'Previous', 'Next', 'Impressum']) expect(text).not.toContain(noise);
    expect(all(list[1]!)).toContain('Randkasten');
    expect(list[2]!.kind).toBe('spell');
  });

  it('ohne Bereinigung wäre das Menü ein loser Eintrag vorn (so war es vorher)', () => {
    const list = fromHtml(FRAMED);
    expect(JSON.stringify(list)).toContain('Anmelden');
  });

  it('echte Teilauswahl (ohne <main>): kein Absteigen, nur die Blätterleiste fällt weg', () => {
    const html = `<p>Vorwort einer erfundenen Auswahl.</p>${spell('Glimmerpfeil', 2)}<aside><p>Randkasten bleibt.</p></aside><div><a>Next »</a></div>`;
    const c = htmlPlainText(htmlClipContent(tree(html)));
    expect(c).toContain('Vorwort');
    expect(c).toContain('Randkasten bleibt');
    expect(c).not.toContain('Next');
  });

  it('nichts zu bereinigen: der Klartext bleibt, wie er ist', () => {
    const t = tree('<p>Nur ein Satz.</p>');
    expect(clipContent(t, 'Nur ein Satz.\n').text).toBe('Nur ein Satz.\n');
    expect(clipContent(null, 'roh').text).toBe('roh');
  });

  it('Großimport: Randkasten in <main> bleibt, Blätterleiste fällt weg', () => {
    const c = htmlPlainText(htmlMainContent(tree(FRAMED)));
    expect(c).toContain('Randkasten');
    expect(c).not.toContain('Previous');
    expect(c).not.toContain('Anmelden');
  });

  it('Hinweis beim Einfügen in eine Seite schaut auch nur auf den Inhalt', () => {
    const big = FRAMED.replace('</main>', `${spell('Dritter Funke', 3)}${spell('Vierter Funke', 1)}</main>`);
    expect(looksStructured(tree(big), '')).toBe(true);
  });
});

describe('Abschnitte eines Kapitels', () => {
  const CHAPTER = `<h1>Kapitel 9: Probegegenstände</h1><p>Einleitung des erfundenen Kapitels.</p>
    ${item('Summstein')}${item('Glimmerring', 'Ring, rare')}
    <h2>Fühlende Dinge</h2><p>Manche erfundenen Dinge haben einen eigenen Willen. Dieser Abschnitt erklärt das.</p>
    <h3>Eigener Wille</h3><p>Ein erfundener Unterabschnitt des Abschnitts.</p>
    ${item('Plauderhelm', 'Wondrous Item, very rare (requires attunement)')}
    <h2>Artefakte</h2><p>Erfundene Artefakte sind einzigartig.</p>
    ${item('Krone der Probe', 'Wondrous Item, artifact (requires attunement)')}
    <h2>B</h2>
    ${item('Becher der Stille')}`;

  it('eine Überschrift über der Eintragsebene beginnt einen eigenen losen Eintrag', () => {
    const list = fromHtml(CHAPTER);
    expect(list.map((e) => `${e.kind}:${e.title}`)).toEqual([
      'page:Kapitel 9: Probegegenstände',
      'item:Summstein',
      'item:Glimmerring',
      'page:Fühlende Dinge',
      'item:Plauderhelm',
      'page:Artefakte',
      'item:Krone der Probe',
      'page:B',
      'item:Becher der Stille',
    ]);
    const ring = list.find((e) => e.title === 'Glimmerring')!;
    expect(all(ring)).not.toContain('eigenen Willen');
    const section = list.find((e) => e.title === 'Fühlende Dinge')!;
    expect(section.hints.map((h) => h.code)).toContain('section');
    expect(all(section)).toContain('Eigener Wille');
  });

  it('Großimport wählt die Abschnitte ab, das Einfügen nur leere (z. B. „B“)', () => {
    const files: BulkFile[] = [{ name: 'Kapitel.html', format: 'html', html: tree(`<main>${CHAPTER}</main>`), text: '' }];
    const { entries } = bulkEntries(files);
    const sets = entriesToPages(entries, buildPasteContext([], counter(), 1));
    const off = bulkDefaultChoices(entries, sets, []);
    const offTitles = entries.filter((e) => off[e.key]?.include === false).map((e) => e.title);
    expect(offTitles).toEqual(expect.arrayContaining(['Fühlende Dinge', 'Artefakte', 'B']));
    const list = fromHtml(CHAPTER);
    const pasted = pasteDefaultChoices(list.map((e) => e.key), list, [], {}, [], false);
    expect(list.filter((e) => pasted[e.key]?.include === false).map((e) => e.title)).toEqual(['B']);
  });

  it('gehört der Abschnitt doch zum Eintrag davor: zusammenlegen stellt es wieder her', () => {
    const list = fromHtml(CHAPTER);
    const at = list.findIndex((e) => e.title === 'Fühlende Dinge');
    const joined = joinWithPrevious(list, at);
    expect(joined[at - 1]!.title).toBe('Glimmerring');
    expect(all(joined[at - 1]!)).toContain('eigenen Willen');
  });

  it('nicht in den Merkmalen einer Unterklasse', () => {
    const html = `<h1>Probeband</h1><p>Erfundene Einleitung.</p>
      <h3>Pfad der Probe</h3><p>Probeklasse Subclass</p>
      <h4>Level 3: Erstes Merkmal</h4><p>Du erhältst ein erfundenes Merkmal.</p>
      <h2>Randnotiz im Merkmal</h2><p>Gehört noch zum Merkmal.</p>
      <h4>Level 6: Zweites Merkmal</h4><p>Noch ein erfundenes Merkmal.</p>`;
    const list = fromHtml(html);
    expect(list.map((e) => e.title)).toEqual(['Probeband', 'Pfad der Probe']);
    expect(all(list[1]!)).toContain('Randnotiz');
  });

  it('Zauberkapitel mit Zwischenüberschriften: kein Abschnitt landet im Zauber davor', () => {
    const html = `<h1>Kapitel 7</h1>${spell('Glimmerpfeil', 2)}<h2>Zauber mit N</h2><p>Erfundene Zwischenbemerkung.</p>${spell('Nebelfunke', 1)}`;
    const list = fromHtml(html);
    const first = list.find((e) => e.title === 'Glimmerpfeil')!;
    expect(all(first)).not.toContain('Zwischenbemerkung');
    expect(list.map((e) => e.kind)).toEqual(['page', 'spell', 'page', 'spell']);
  });

  it('Kapitel mit 400 Einträgen und Abschnitten unter 1 s', () => {
    let html = '<h1>Großes Probekapitel</h1>';
    for (let i = 0; i < 400; i++) {
      if (i % 20 === 0) html += `<h2>Teil ${i / 20}</h2><p>Erfundene Einleitung zu Teil ${i / 20}.</p>`;
      html += i % 2 ? spell(`Probezauber ${i}`, 1 + (i % 9)) : item(`Probeding ${i}`, 'Weapon (any), uncommon (+1), rare (+2), or very rare (+3)');
    }
    const t = tree(html);
    const t0 = performance.now();
    const list = pasteEntries(pasteParseClip(t, ''));
    const ms = performance.now() - t0;
    expect(list.filter((e) => e.kind === 'spell' || e.kind === 'item')).toHaveLength(400);
    expect(list.filter((e) => e.hints.some((h) => h.code === 'section'))).toHaveLength(19);
    expect(ms).toBeLessThan(msLimit(1000));
  });
});

describe('Gestaffelte Seltenheit', () => {
  it('+1/+2/+3 mit Klammerzusatz, englisch und deutsch', () => {
    const en = itemLine('Weapon (any), uncommon (+1), rare (+2), or very rare (+3)');
    expect(en).toEqual({ category: 'Weapon (any)', rarity: 'uncommon (+1), rare (+2), or very rare (+3)', attunement: 'Nein' });
    expect(itemLineDe(en!)).toMatchObject({ category: 'Waffe (beliebig)', rarity: 'Ungewöhnlich (+1), selten (+2) oder sehr selten (+3)' });
    const att = itemLine('Armor (any light), rare (+1), very rare (+2), or legendary (+3) (requires attunement)');
    expect(att?.rarity).toBe('rare (+1), very rare (+2), or legendary (+3)');
    expect(itemLineDe(att!)).toMatchObject({ category: 'Rüstung (beliebige leichte)', attunement: 'Ja' });
    const sword = itemLine('Weapon (any sword), uncommon (+1), rare (+2), or very rare (+3)');
    expect(itemLineDe(sword!).category).toBe('Waffe (beliebiges Schwert)');
    expect(itemLineDe(itemLine('Armor (medium or heavy, except hide), rare')!).category).toBe('Rüstung (mittelschwere oder schwere, außer Fellrüstung)');
    expect(itemLineDe(itemLine('Weapon (longsword or scimitar), rare')!).category).toBe('Waffe (Langschwert oder Krummsäbel)');
    const de = itemLine('Waffe (beliebig), ungewöhnlich (+1), selten (+2) oder sehr selten (+3)');
    expect(de?.rarity).toBe('ungewöhnlich (+1), selten (+2) oder sehr selten (+3)');
  });

  it('„rarity varies“ → „Seltenheit variiert“', () => {
    expect(itemLineDe(itemLine('Wondrous Item, rarity varies (requires attunement by a wizard)')!)).toEqual({
      category: 'Wundersamer Gegenstand', rarity: 'Seltenheit variiert', attunement: 'Ja (requires attunement by a wizard)',
    });
    expect(itemLineDe(itemLine('Wundersamer Gegenstand, variiert')!).rarity).toBe('Seltenheit variiert');
    expect(itemLineDe(itemLine('Wondrous Item, Rare (Requires Attunement)')!)).toMatchObject({ rarity: 'Selten', attunement: 'Ja' });
  });

  it('ein eingefügter +1/+2/+3-Gegenstand bekommt Art und Seltenheit', () => {
    const [e] = fromHtml(item('Probeklinge', 'Weapon (any sword), uncommon (+1), rare (+2), or very rare (+3)'));
    const inf = inferRules(e!);
    expect(inf.values.find((v) => v.key === 'rarity')?.value).toBe('Ungewöhnlich (+1), selten (+2) oder sehr selten (+3)');
    expect(inf.hints.some((h) => h.text.includes('Art und Seltenheit nicht gefunden'))).toBe(false);
  });
});

describe('Nur eine Liste', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => `<tr><td>Probezauber ${i}</td><td>${i % 9}</td><td>Evocation</td></tr>`).join('');
  it('eine Namenstabelle mit Zauberköpfen: Hinweis, keine erfundenen Seiten', () => {
    const list = fromHtml(`<h1>Erfundene Zauberliste</h1><table><thead><tr><th>Spell</th><th>Level</th><th>School</th></tr></thead><tbody>${rows(8)}</tbody></table>`);
    expect(list).toHaveLength(1);
    expect(list[0]!.hints.find((h) => h.code === 'list-only')?.text).toBe('Nur eine Liste – für ganze Einträge das Buchkapitel oder die Einzelseiten einfügen.');
  });

  it('kein Hinweis bei einem Merkmal mit kleiner Zaubertabelle und viel Text', () => {
    const blocks = pasteParse(tree(`<p>${'Ein langer erfundener Regeltext. '.repeat(40)}</p><table><tr><th>Name</th><th>Level</th></tr>${rows(5)}</table>`), '').blocks;
    expect(isNameListOnly(blocks)).toBe(false);
  });
});

describe('Sammelkorb', () => {
  const page = (id: string, title: string): Page => ({ ...newPage({ id, parentId: null, order: 0, now: 1, title, area: 'spells' }) });

  it('hängt an, mit eindeutigen Schlüsseln je Einfügung; Wahlen bleiben', () => {
    const first = fromHtml(`${spell('Glimmerpfeil', 2)}${spell('Nebelfunke', 1)}`);
    const choices = { [first[1]!.key]: { include: false, title: 'Eigener Titel' } };
    const r1 = basketAdd(first, {}, fromHtml(spell('Dämmerfunke', 3)));
    expect(r1.entries.map((e) => e.key)).toEqual(['e0', 'e1', 'f1e0']);
    expect(r1.originOf).toEqual({ e0: 'Einfügung 1', e1: 'Einfügung 1', f1e0: 'Einfügung 2' });
    const r2 = basketAdd(r1.entries, r1.originOf, fromHtml(`${spell('Glimmerpfeil', 2)}${spell('Stillfunke', 1)}`));
    expect(r2.added).toEqual(['f2e0', 'f2e1']);
    expect(r2.originOf.f2e1).toBe('Einfügung 3');
    expect(new Set(r2.entries.map((e) => e.key)).size).toBe(r2.entries.length);
    const sets = entriesToPages(r2.entries, buildPasteContext([], counter(), 1));
    const next = pasteDefaultChoices(r2.added, r2.entries, sets, choices, [], true);
    // Eigene Wahl bleibt; der doppelte Glimmerpfeil der dritten Einfügung ist abgewählt (nur vorbelegt).
    expect(next[first[1]!.key]).toEqual({ include: false, title: 'Eigener Titel' });
    expect(next.f2e0).toEqual({ include: false });
    expect(next.f2e1).toBeUndefined();
    expect(pasteTwins(sets, {}, []).f2e0).toBe('Glimmerpfeil');
  });

  it('nach einem Großimport geht es hinter den Dateien weiter; Zusammenlegungen bleiben', () => {
    const files: BulkFile[] = [0, 1].map((i) => ({ name: `z${i}.html`, format: 'html' as const, html: tree(spell(`Datei-Zauber ${i}`, 1)), text: '' }));
    const bulk = bulkEntries(files);
    expect(basketNextIndex(bulk.entries)).toBe(2);
    // Nach dem Zusammenlegen ist f1e0 weg – sein Schlüssel wird trotzdem nicht neu vergeben (Herkunft „z1.html“).
    const joined = joinInList(bulk.entries, {}, 1).entries;
    const r = basketAdd(joined, {}, fromHtml(spell('Nachzügler', 2)), bulk.fileOf);
    expect(r.entries.map((e) => e.key)).toEqual(['f0e0', 'f2e0']);
    expect(r.originOf).toEqual({ f2e0: 'Einfügung 1' });
  });

  it('Doppel mit vorhandenen Seiten (auch aus dem SRD) bleiben beim Anlegen übersprungen', () => {
    const pages = [page('s1', 'Glimmerpfeil')];
    const r = basketAdd(fromHtml(spell('Nebelfunke', 1)), {}, fromHtml(spell('Glimmerpfeil', 2)));
    const sets = entriesToPages(r.entries, buildPasteContext(pages, counter(), 1));
    const dup = sets.find((s) => s.entryKey === 'f1e0')!;
    expect(dup.hints.some((h) => h.code === 'duplicate')).toBe(true);
  });
});
