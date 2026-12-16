// @vitest-environment jsdom
// Zusammenführung des Einfüge-Imports (docs/einfuege-import.md §8, F1–F2): die ganze Kette von der Zwischenablage bis
// zum Plan. jsdom nur, um HTML wie im UI (DOMParser) in den schlichten Baum zu bringen. Alle Texte erfunden.
import { describe, expect, it } from 'vitest';
import * as S from './__fixtures__/pasteSamples';
import { newPage } from './pages';
import { pasteEntries } from './pasteEntries';
import { htmlTreeFromDom } from './pasteHtml';
import { buildPasteContext, entryToPages } from './pastePages';
import { detectLanguage, pasteParse } from './pasteParse';
import { healPdfLines, isItemTypeLine, isSpellLevelLine } from './pastePlain';
import { planPasteImport } from './pastePlan';
import { castingTimeDe, spellLevelLine } from './pasteRules';
import type { PasteDraftSet, PasteEntry, PasteKind } from './pasteTypes';
import { reviveRuleBlock } from './ruleBlocks';
import { canonical } from './srdImport';
import type { DocNode, Page, ShelfArea } from './types';

interface Sample {
  name: string;
  html: boolean;
  src: string;
  kinds: PasteKind[];
}

const SAMPLES: Sample[] = [
  { name: 'EN_HTML_SUBCLASS', html: true, src: S.EN_HTML_SUBCLASS, kinds: ['subclass'] },
  { name: 'DE_HTML_SUBCLASS', html: true, src: S.DE_HTML_SUBCLASS, kinds: ['subclass'] },
  { name: 'EN_HTML_SPELLS', html: true, src: S.EN_HTML_SPELLS, kinds: ['spell', 'spell'] },
  { name: 'DE_PDF_SPELL', html: false, src: S.DE_PDF_SPELL, kinds: ['spell'] },
  { name: 'EN_PDF_CLASS', html: false, src: S.EN_PDF_CLASS, kinds: ['class'] },
  { name: 'DE_HTML_FEAT', html: true, src: S.DE_HTML_FEAT, kinds: ['feat'] },
  { name: 'EN_HTML_FEAT_GENERAL', html: true, src: S.EN_HTML_FEAT_GENERAL, kinds: ['feat'] },
  { name: 'EN_HTML_BACKGROUND', html: true, src: S.EN_HTML_BACKGROUND, kinds: ['background'] },
  { name: 'DE_HTML_SPECIES', html: true, src: S.DE_HTML_SPECIES, kinds: ['species'] },
  { name: 'EN_HTML_ITEM', html: true, src: S.EN_HTML_ITEM, kinds: ['item'] },
  { name: 'DE_PDF_ITEM', html: false, src: S.DE_PDF_ITEM, kinds: ['item'] },
  { name: 'DE_PLAIN_LORE', html: false, src: S.DE_PLAIN_LORE, kinds: ['page'] },
  { name: 'EN_HTML_LOOSE_THEN_SPELL', html: true, src: S.EN_HTML_LOOSE_THEN_SPELL, kinds: ['page', 'spell'] },
];

const bodyOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body;
const entriesOf = (s: Sample): PasteEntry[] =>
  pasteEntries(s.html ? pasteParse(htmlTreeFromDom(bodyOf(s.src)), bodyOf(s.src).textContent ?? '') : pasteParse(null, s.src));

const page = (id: string, title: string, area: ShelfArea | null, extra: Partial<Page> = {}): Page => ({
  ...newPage({ id, parentId: null, order: 0, now: 1, title, area, ...(extra.isTemplate ? { isTemplate: true } : {}) }),
  ...extra,
});

/** Erfundene Mini-Kampagne mit den Gruppen, die der SRD-Import anlegt. */
function campaign(): Page[] {
  return [
    page('srd521-template-spell', 'Zauber', null, { isTemplate: true }),
    page('srd521-template-subclass', 'Unterklasse', null, { isTemplate: true }),
    page('srd521-group-classes', 'Klassen', 'rules', { order: 3 }),
    page('srd521-group-species', 'Spezies', 'rules', { order: 4 }),
    page('srd521-group-feats', 'Talente', 'rules', { order: 5 }),
    page('srd521-group-backgrounds', 'Hintergründe', 'rules', { order: 6 }),
    page('cls-barbar', 'Barbar', 'rules', { parentId: 'srd521-group-classes', aliases: ['Barbarian'], order: 0 }),
    page('sub-old', 'Pfad des Sturms', 'rules', { parentId: 'cls-barbar', order: 2 }),
    page('srd521-group-spells-0', 'Zaubertricks', 'spells', { order: 0 }),
    page('srd521-group-spells-2', '2. Grad', 'spells', { order: 2 }),
    page('sp-thistle', 'Thistle Spark', 'spells', { parentId: 'srd521-group-spells-0' }),
    page('it-group', 'Wundersame Gegenstände', 'items', { order: 0 }),
    page('w-top', 'Hafenstadt', null, { order: 7 }),
  ];
}

function setsOf(entries: readonly PasteEntry[], pages: readonly Page[], prefix: string): PasteDraftSet[] {
  let n = 0;
  const ctx = buildPasteContext(pages, () => `${prefix}${++n}`, 100);
  return entries.map((e) => entryToPages(e, ctx));
}

/** Alle Zeichenketten in einem Wert (Text, Werte, Felder, Regelbausteine). */
function strings(x: unknown, out: string[] = []): string[] {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const v of x) strings(v, out);
  else if (x && typeof x === 'object') for (const v of Object.values(x)) strings(v, out);
  return out;
}
/** Füllwörter, die beim Übertragen in Werte wegfallen dürfen („Aktion oder Ritual“ → Aktion, Ritual). */
const FILLER = new Set(['or', 'oder', 'and', 'und']);
const words = (t: string): string[] =>
  t
    .toLowerCase()
    .replace(/[^a-zäöüß0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 3 && !FILLER.has(w));

/**
 * Zeilen des Texts, so wie sie in einer Seite stehen müssen. Etiketten („Casting Time:“, „Kreaturtyp:“) werden Feldnamen
 * und die Grad-Zeile eines Zaubers wird zu Werten – von ihnen muss nur der Inhalt (Werte, Klassen) erhalten bleiben.
 */
function sourceLines(s: Sample): string[] {
  const lines: string[] = [];
  if (s.html) {
    for (const el of bodyOf(s.src).querySelectorAll('h1,h2,h3,h4,p,li,th,td,caption')) {
      const first = el.firstElementChild;
      const label = first && el.firstChild === first && first.tagName === 'STRONG' && /:\s*$/.test(first.textContent ?? '') ? first.textContent ?? '' : '';
      // Einfache Angaben wie „Action“ werden als Wert übersetzt („Aktion“).
      const value = (el.textContent ?? '').slice(label.length);
      const ritual = /\s+or Ritual\s*$/i.test(value);
      lines.push(ritual ? `${castingTimeDe(value.replace(/\s+or Ritual\s*$/i, ''))} Ritual` : castingTimeDe(value));
    }
  } else {
    for (const line of healPdfLines(s.src, detectLanguage(s.src).lang).lines) {
      const cells = line.split(/\s{2,}/);
      lines.push(cells.length === 2 ? (cells[1] ?? '') : line.replace(/^[^:.]{1,40}:\s+(?=\S)/, ''));
    }
  }
  // Die Art-Zeile eines Gegenstands wird in deutsche Werte übersetzt („Wondrous Item, Rare“ → Wundersamer Gegenstand,
  // Selten) – sie steht als Zitat im Hinweis der Werte, nicht wörtlich in der Seite.
  return lines.map((l) => (isSpellLevelLine(l.trim()) ? (/\(([^)]*)\)/.exec(l)?.[1] ?? '') : isItemTypeLine(l.trim()) ? '' : l));
}

function ruleBlocks(n: DocNode, out: unknown[] = []): unknown[] {
  const data = n.attrs?.['data'];
  if (n.type === 'wwBlock' && data && typeof data === 'object' && (data as { kind?: unknown }).kind === 'rule') {
    out.push((data as { rule: unknown }).rule);
  }
  for (const c of n.content ?? []) ruleBlocks(c, out);
  return out;
}

describe('F1: ganze Kette je Beispiel', () => {
  for (const s of SAMPLES) {
    it(s.name, () => {
      const entries = entriesOf(s);
      expect(entries.map((e) => e.kind)).toEqual(s.kinds);
      const sets = setsOf(entries, campaign(), 'n');
      expect(sets).toHaveLength(entries.length);
      // Jeder Baustein übersteht reviveRuleBlock unverändert.
      for (const set of sets)
        for (const d of set.drafts)
          for (const r of ruleBlocks(d.content)) expect(reviveRuleBlock(JSON.parse(JSON.stringify(r)))).toEqual(r);
      // Nichts geht verloren: jedes Wort des (geheilten) Texts steht in einer Seite.
      const source = sourceLines(s).join('\n');
      const have = new Set(words(strings(sets.map((x) => x.drafts)).join(' ')));
      const missing = [...new Set(words(source))].filter((w) => !have.has(w));
      expect(missing).toEqual([]);
    });
  }
});

describe('F2: Plan mit allen Beispielen', () => {
  it('ändert keine vorhandene Seite und legt nur neue an', () => {
    const before = campaign();
    const snapshot = canonical(before);
    const entries = SAMPLES.flatMap((s) => entriesOf(s).map((e) => ({ ...e, key: `${s.name}-${e.key}` })));
    const sets = setsOf(entries, before, 'x');
    const choices = Object.fromEntries(sets.map((x) => [x.entryKey, { onDuplicate: 'new' as const }]));
    const plan = planPasteImport(sets, choices, before, 200);
    expect(canonical(before)).toBe(snapshot);
    const old = new Set(before.map((p) => p.id));
    expect(plan.pages.every((p) => !old.has(p.id))).toBe(true);
    expect(new Set(plan.pages.map((p) => p.id)).size).toBe(plan.pages.length);
    expect(plan.created.sort()).toEqual(plan.pages.map((p) => p.id).sort());
    expect(plan.skipped).toEqual([]);
    expect(plan.touchesRelease).toBe(true);
    // Eltern stehen entweder im Plan oder in der Kampagne (lebend).
    const ids = new Set([...old, ...plan.pages.map((p) => p.id)]);
    expect(plan.pages.every((p) => p.parentId === null || ids.has(p.parentId))).toBe(true);
    // Die Unterklassen hängen an „Barbar“.
    const subs = plan.pages.filter((p) => p.title === 'Path of the Ember Heart' || p.title === 'Pfad des Glutherzens');
    expect(subs.map((p) => p.parentId)).toEqual(['cls-barbar', 'cls-barbar']);
    // Ohne Wahl wird das Doppel „Thistle Spark“ übersprungen.
    const plain = planPasteImport(sets, {}, before, 200);
    expect(plain.skipped.length).toBeGreaterThan(0);
    expect(plain.pages.some((p) => p.title === 'Thistle Spark')).toBe(false);
  });
});

describe('Mehrere Abschnitte in einer Kopie', () => {
  it('Unterklasse (h1), Zauber, Talent, Hintergrund, Spezies und Gegenstand (h2) werden eigene Einträge', () => {
    const html = [S.EN_HTML_SUBCLASS, S.EN_HTML_SPELLS, S.EN_HTML_FEAT_GENERAL, S.EN_HTML_BACKGROUND, S.DE_HTML_SPECIES, S.EN_HTML_ITEM].join('\n');
    const list = pasteEntries(pasteParse(htmlTreeFromDom(bodyOf(html)), ''));
    expect(list.map((e) => [e.kind, e.title])).toEqual([
      ['subclass', 'Path of the Ember Heart'],
      ['spell', 'Lantern of Quiet Paths'],
      ['spell', 'Thistle Spark'],
      ['feat', 'Moss Walker'],
      ['background', 'Lamplighter'],
      ['species', 'Moosling'],
      ['item', 'Lantern of the Drowned Choir'],
    ]);
    // Die Unterklasse behält ihre fünf Merkmale und die Zaubertabelle.
    expect(list[0]?.parts.map((p) => p.level)).toEqual([3, 3, 6, 10, 14]);
  });
});

describe('Funde der Prüfung (ganze Kette)', () => {
  const run = (html: string | null, text: string): PasteEntry[] =>
    pasteEntries(pasteParse(html === null ? null : htmlTreeFromDom(new DOMParser().parseFromString(html, 'text/html').body), text));

  it('zwei Zauber als Klartext mit gleichen Kopfzeilen: zwei Einträge, alle Werte da, kein Text weg', () => {
    const text = [
      'Funkenregen', '1. Grad, Hervorrufung', 'Zeitaufwand: Aktion', 'Reichweite: 18 Meter', 'Komponenten: V, G', 'Wirkungsdauer: Unmittelbar', 'Funken fallen.',
      '', 'Nebelsiegel', '1. Grad, Hervorrufung', 'Zeitaufwand: Aktion', 'Reichweite: 18 Meter', 'Komponenten: V', 'Wirkungsdauer: Unmittelbar', 'Nebel siegelt.',
    ].join('\n');
    const entries = run(null, text);
    expect(entries.map((e) => [e.kind, e.title])).toEqual([['spell', 'Funkenregen'], ['spell', 'Nebelsiegel']]);
    const ctx = buildPasteContext([], () => 'x', 1);
    for (const e of entries) {
      const keys = entryToPages(e, ctx).inference.values.map((v) => v.key);
      expect(keys).toEqual(expect.arrayContaining(['spell-level', 'school', 'casting-time', 'range', 'components', 'duration']));
    }
  });

  it('zwei Spezies als Klartext mit gleichen Kopfzeilen: zwei Einträge', () => {
    const one = (name: string, trait: string) => [name, 'Kreaturtyp: Humanoide', 'Größe: Klein', 'Bewegungsrate: 9 Meter', `${trait}. Du hast ein Gespür für Moos.`];
    const entries = run(null, [...one('Moosling', 'Moosgespür'), '', ...one('Rindling', 'Rindengespür')].join('\n'));
    expect(entries.map((e) => [e.kind, e.title])).toEqual([['species', 'Moosling'], ['species', 'Rindling']]);
  });

  it('Zauber in einem HTML-Absatz mit <br>: Kopfzeilen erkannt, nichts fällt aus dem Text', () => {
    const html = '<h2>Thistle Spark</h2><p><em>Evocation Cantrip (Druid)</em><br><strong>Casting Time:</strong> Action<br><strong>Range:</strong> 60 feet<br>'
      + '<strong>Components:</strong> V, S<br><strong>Duration:</strong> Instantaneous</p><p>Green sparks.</p>';
    const [e] = run(html, '');
    expect(e?.kind).toBe('spell');
    const set = entryToPages(e!, buildPasteContext([], () => 'x', 1));
    expect(set.inference.values.map((v) => v.key)).toEqual(expect.arrayContaining(['casting-time', 'range', 'components', 'duration']));
    expect(set.hints.filter((h) => h.code === 'field-missing').map((h) => h.at)).toEqual([]);
  });
});

describe('Grad-Zeilen in anderen Schreibweisen', () => {
  it('erkennt „Hervorrufung, Grad 1“ und „Bannmagie, Zaubertrick“ und trennt zwei Zauber', () => {
    const text = [
      'Funkenregen',
      'Hervorrufung, Grad 1 (Magier, Zauberer)',
      'Zeitaufwand: Aktion',
      'Reichweite: 18 Meter',
      'Ein Schauer kleiner Funken fällt auf einen Punkt deiner Wahl.',
      '',
      'Glimmspur',
      'Bannmagie, Zaubertrick (Druide)',
      'Zeitaufwand: Bonusaktion',
      'Reichweite: Selbst',
      'Deine Schritte hinterlassen eine leuchtende Spur.',
    ].join('\n');
    const entries = pasteEntries(pasteParse(null, text));
    expect(entries.map((e) => [e.title, e.kind])).toEqual([['Funkenregen', 'spell'], ['Glimmspur', 'spell']]);
    expect(spellLevelLine('Hervorrufung, Grad 1 (Magier, Zauberer)')).toMatchObject({ level: 1, classes: ['Magier', 'Zauberer'], whole: true });
    expect(spellLevelLine('Bannmagie, Zaubertrick (Druide)')).toMatchObject({ level: 0, school: 'Bannmagie', whole: true });
    expect(spellLevelLine('Hervorrufungsmagie 3. Grades (Magier)')).toMatchObject({ level: 3 });
    expect(isSpellLevelLine('Die Bannmagie des Ordens hält seit Jahren, und niemand weiß, warum sie im 3. Grad wirkt.')).toBe(false);
  });
});
