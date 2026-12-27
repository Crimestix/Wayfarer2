// @vitest-environment jsdom
import { msLimit } from './testLimit';
import { describe, expect, it } from 'vitest';
import { bulkDefaultChoices, bulkEntries, bulkFormatOf, bulkSummary, bulkSummaryText, bulkWanted, titleFromFileName, type BulkFile } from './pasteBulk';
import { htmlMainContent, htmlToBlocks, htmlTreeFromDom } from './pasteHtml';
import { newPage } from './pages';
import { buildPasteContext, entriesToPages } from './pastePages';
import { planPasteImport, undoPasteImport } from './pastePlan';
import type { PasteHtmlNode } from './pasteTypes';
import type { Page, ShelfArea } from './types';

const tree = (html: string): PasteHtmlNode => htmlTreeFromDom(new DOMParser().parseFromString(html, 'text/html').body);
const page = (id: string, title: string, area: ShelfArea | null, extra: Partial<Page> = {}): Page => ({
  ...newPage({ id, parentId: null, order: 0, now: 1, title, area }),
  ...extra,
});
const counter = () => {
  let i = 0;
  return () => `n${++i}`;
};

const spellHtml = (name: string, level: number) =>
  `<h3>${name}</h3><p><em>Level ${level} Evocation (Wizard)</em></p><p><strong>Casting Time:</strong> Action</p>`
  + `<p><strong>Range:</strong> 60 feet</p><p><strong>Components:</strong> V, S</p><p><strong>Duration:</strong> Instantaneous</p>`
  + `<p>A made-up bolt of ${name.toLowerCase()} light hits one creature.</p>`;

const SAVED_PAGE = `<html><body>
  <header class="site-header"><a>Logo</a><span>Anmelden</span></header>
  <nav><ul><li>Bücher</li><li>Zauber</li><li>Gegenstände</li></ul></nav>
  <div class="cookie-banner"><p>Wir nutzen Kekse.</p></div>
  <main><h2>Spell Descriptions</h2>${spellHtml('Glimmerpfeil', 2)}${spellHtml('Nebelfunke', 1)}</main>
  <aside><p>Ähnliche Seiten</p></aside>
  <footer><p>Impressum und Rechtliches</p></footer>
</body></html>`;

describe('Dateien wählen', () => {
  it('Format nach Endung, Filter für Ordner', () => {
    expect([bulkFormatOf('a.HTML'), bulkFormatOf('b.md'), bulkFormatOf('c.txt'), bulkFormatOf('d.png'), bulkFormatOf('e.pdf')]).toEqual(['html', 'markdown', 'text', null, null]);
    expect(bulkWanted('Vault/Zauber/Glimmerpfeil.md')).toBe(true);
    expect(bulkWanted('Vault/.obsidian/workspace.md')).toBe(false);
    expect(bulkWanted('Vault/.trash/alt.md')).toBe(false);
    expect(bulkWanted('Seiten/Kapitel_files/style.html')).toBe(false);
    // Wie auf der Rust-Seite: Begleitordner deutscher Browser („Seite-Dateien“) nicht, ein Ordner „Dateien“ schon.
    expect(bulkWanted('Seiten/Feuerball-Dateien/x.html')).toBe(false);
    expect(bulkWanted('Regeln/Dateien/Feuerball.md')).toBe(true);
    expect(bulkWanted('Vault/Bilder/karte.png')).toBe(false);
    expect(titleFromFileName('Vault/Zauber/Funken_regen.md')).toBe('Funken regen');
  });
});

describe('htmlMainContent', () => {
  it('nimmt aus einer ganzen gespeicherten Seite nur <main>', () => {
    const { blocks } = htmlToBlocks(htmlMainContent(tree(SAVED_PAGE)));
    const all = JSON.stringify(blocks);
    expect(all).toContain('Glimmerpfeil');
    expect(all).toContain('Nebelfunke');
    for (const noise of ['Logo', 'Bücher', 'Kekse', 'Ähnliche', 'Impressum']) expect(all).not.toContain(noise);
  });

  it('ohne <main>: die Stelle mit fast allem Inhaltstext, Rahmen-Klassen fallen weg', () => {
    const html = `<div class="site-nav-wrapper"><ul><li>Start</li><li>Suche</li></ul></div>
      <div class="layout"><div class="share-buttons"><p>Teilen</p></div><article>${spellHtml('Glimmerpfeil', 2)}<p>${'Langer Text. '.repeat(30)}</p></article></div>`;
    const { blocks } = htmlToBlocks(htmlMainContent(tree(html)));
    const all = JSON.stringify(blocks);
    expect(all).toContain('Glimmerpfeil');
    expect(all).not.toContain('Start');
    expect(all).not.toContain('Teilen');
  });

  it('behält eine D&D-Beyond-Kopfgruppe (Klasse „…-header“ an hgroup)', () => {
    const html = '<main><hgroup class="subitems-list-details-header"><h2>Path of the Probe</h2><p>Barbarian Subclass</p></hgroup><p>Text.</p></main>';
    expect(JSON.stringify(htmlToBlocks(htmlMainContent(tree(html))).blocks)).toContain('Barbarian Subclass');
  });
});

const FILES: BulkFile[] = [
  { name: 'Kapitel.html', format: 'html', html: tree(SAVED_PAGE), text: '' },
  {
    name: 'Talente/Probe Talent.md',
    format: 'markdown',
    html: null,
    text: '---\naliases: [Probe Feat]\n---\n*General Feat (Prerequisite: Level 4+)*\n\nYou gain the following benefits.\n\n**_Ability Score Increase._** Increase one ability score by 1.',
  },
  { name: 'Notizen/Sitzung 3.md', format: 'markdown', html: null, text: '# Sitzung 3\nDie Gruppe trifft die Fähre.' },
  { name: 'pdf.txt', format: 'text', html: null, text: 'Glimmerpfeil\nLevel 2 Evocation (Wizard)\nCasting Time: Action\nRange: 60 feet\nComponents: V, S\nDuration: Instantaneous\nA made-up bolt hits.' },
];

describe('bulkEntries', () => {
  it('liest alle Dateien mit eindeutigen Schlüsseln und Herkunft, deterministisch', () => {
    const r = bulkEntries(FILES);
    expect(r.entries.map((e) => [e.key, e.kind, e.title])).toEqual([
      ['f0e0', 'page', 'Spell Descriptions'],
      ['f0e1', 'spell', 'Glimmerpfeil'],
      ['f0e2', 'spell', 'Nebelfunke'],
      ['f1e0', 'feat', 'Probe Talent'],
      ['f2e0', 'page', 'Sitzung 3'],
      ['f3e0', 'spell', 'Glimmerpfeil'],
    ]);
    expect(r.entries[3]?.aliases).toEqual(['Probe Feat']);
    expect(r.fileOf['f3e0']).toBe('pdf.txt');
    expect(r.files.map((f) => f.entries)).toEqual([3, 1, 1, 1]);
    expect(bulkEntries(FILES)).toEqual(r);
  });

  it('Vorbelegung: lose Seiten und das zweite Glimmerpfeil abgewählt; Doppel mit der Kampagne über den Zweitnamen', () => {
    const pages = [page('srd-nebel', 'Nebelfunke (dt.)', 'spells', { aliases: ['Nebelfunke'] }), page('feat-x', 'Probefähigkeit', 'rules', { aliases: ['Probe Feat'] })];
    const { entries } = bulkEntries(FILES);
    const sets = entriesToPages(entries, buildPasteContext(pages, counter(), 5));
    const choices = bulkDefaultChoices(entries, sets, pages);
    expect(choices).toEqual({ f0e0: { include: false }, f2e0: { include: false }, f3e0: { include: false } });
    const s = bulkSummary(sets, choices, pages);
    expect([s.create, s.duplicates, s.off]).toEqual([1, 2, 3]);
    expect(bulkSummaryText(s)).toMatch(/^1 wird angelegt · 2 gibt es schon \(übersprungen\)/);
    // Umbenannt ist es kein Doppel mehr.
    const renamed = bulkSummary(sets, { ...choices, f0e2: { title: 'Nebelfunke, eigene Fassung' } }, pages);
    expect([renamed.create, renamed.duplicates]).toEqual([2, 1]);
    const plan = planPasteImport(sets, choices, pages, 9);
    expect(plan.counts.spell).toBe(1);
    expect(plan.counts.feat).toBe(0);
  });
});

describe('Großimport: Hunderte Einträge', () => {
  const md = (i: number) => `# Probezauber ${i}\n*Level ${(i % 9) + 1} Evocation (Wizard)*\n\n**Casting Time:** Action\n**Range:** 60 feet\n**Components:** V, S\n**Duration:** Instantaneous\n\nA made-up spark number ${i} hits a creature.`;

  it('300 Zauber werden genau 300 neue Seiten, nichts Vorhandenes ändert sich, Zurücknehmen legt alle in den Papierkorb', () => {
    const pages = Array.from({ length: 50 }, (_, i) => page(`p${i}`, `Vorhanden ${i}`, i % 2 ? 'spells' : 'rules'));
    const before = JSON.stringify(pages);
    const files: BulkFile[] = Array.from({ length: 300 }, (_, i) => ({ name: `z${i}.md`, format: 'markdown', html: null, text: md(i) }));
    const { entries } = bulkEntries(files);
    const sets = entriesToPages(entries, buildPasteContext(pages, counter(), 5));
    const plan = planPasteImport(sets, bulkDefaultChoices(entries, sets, pages), pages, 9);
    expect(plan.counts.spell).toBe(300);
    expect(plan.pages.length).toBe(300);
    expect(plan.pages.every((p) => !pages.some((q) => q.id === p.id))).toBe(true);
    expect(JSON.stringify(pages)).toBe(before);
    const byId = new Map(plan.pages.map((p) => [p.id, p]));
    const undone = undoPasteImport(plan.created, (id) => byId.get(id), 20);
    expect(undone.length).toBe(300);
    expect(undone.every((p) => p.deletedAt === 20)).toBe(true);
  });

  it('500 Einträge gegen 3000 Seiten in vertretbarer Zeit', () => {
    const pages = Array.from({ length: 3000 }, (_, i) => page(`p${i}`, `Vorhanden ${i}`, (['spells', 'rules', 'items'] as const)[i % 3]!, { aliases: [`Alias ${i}`] }));
    const files: BulkFile[] = Array.from({ length: 500 }, (_, i) => ({ name: `z${i}.md`, format: 'markdown', html: null, text: md(i) }));
    const t0 = performance.now();
    const { entries } = bulkEntries(files);
    const sets = entriesToPages(entries, buildPasteContext(pages, counter(), 5));
    const choices = bulkDefaultChoices(entries, sets, pages);
    bulkSummary(sets, choices, pages);
    planPasteImport(sets, choices, pages, 9);
    const ms = performance.now() - t0;
    expect(sets.length).toBe(500);
    expect(ms).toBeLessThan(msLimit(2000));
  });
});
