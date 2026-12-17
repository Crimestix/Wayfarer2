// @vitest-environment jsdom
// Zusammenführung des Einfüge-Imports (docs/einfuege-import.md §8, F1–F2): die ganze Kette von der Zwischenablage bis
// zum Plan. jsdom nur, um HTML wie im UI (DOMParser) in den schlichten Baum zu bringen. Alle Texte erfunden.
import { describe, expect, it } from 'vitest';
import * as S from './__fixtures__/pasteSamples';
import { newPage } from './pages';
import { pasteEntries } from './pasteEntries';
import { htmlTreeFromDom } from './pasteHtml';
import { buildPasteContext, entriesToPages, entryToPages } from './pastePages';
import { detectLanguage, pasteParse } from './pasteParse';
import { healPdfLines, isItemTypeLine, isSpellLevelLine } from './pastePlain';
import { planPasteImport } from './pastePlan';
import { subclassCount, targetForAllSubclasses } from './pasteView';
import { castingTimeDe, spellLevelLine } from './pasteRules';
import type { PasteDraftSet, PasteEntry, PasteKind } from './pasteTypes';
import { highestSlotLevel } from './character';
import type { Levels } from './levels';
import { casterShareOf, classCasting, multiclassSlots } from './multiclass';
import { reviveRuleBlock, type RuleBlock } from './ruleBlocks';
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

// ---------------------------------------------------------------- D&D-Beyond-Gerüst (Befund 16. 12.: Kämpfer-Unterklassen)

describe('D&D-Beyond-Gerüst', () => {
  /** Mini-Kampagne wie nach dem SRD-Import: Klasse „Kämpfer“ (Zweitname „Fighter“) mit Sammelseite der Unterklassen. */
  const ddbCampaign = (): Page[] => [
    ...campaign(),
    page('cls-kaempfer', 'Kämpfer', 'rules', { parentId: 'srd521-group-classes', aliases: ['Fighter'], order: 1 }),
    page('cls-kaempfer-sub', 'Kämpfer-Unterklasse', 'rules', { parentId: 'cls-kaempfer', aliases: ['Fighter Subclass'], order: 50 }),
    page('cls-schurke', 'Schurke', 'rules', { parentId: 'srd521-group-classes', aliases: ['Rogue'], order: 3 }),
    page('cls-schurke-sub', 'Schurken-Unterklasse', 'rules', { parentId: 'cls-schurke', aliases: ['Rogue Subclass'], order: 50 }),
    page('cls-magier', 'Magier', 'rules', { parentId: 'srd521-group-classes', aliases: ['Wizard'], order: 4 }),
  ];
  const parse = (html: string): PasteEntry[] => pasteEntries(pasteParse(htmlTreeFromDom(bodyOf(html)), bodyOf(html).textContent ?? ''));
  const setsFor = (entries: readonly PasteEntry[], pages: readonly Page[]): PasteDraftSet[] => {
    let n = 0;
    return entriesToPages(entries, buildPasteContext(pages, () => `d${++n}`, 100));
  };
  const levelsOf = (d: { content: DocNode }): { level: number; cells: Record<string, unknown> }[] | null => {
    for (const n of d.content.content ?? []) {
      const data = n.attrs?.['data'] as { kind?: string; levels?: { rows: { level: number; cells: Record<string, unknown> }[] } } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'levels' && data.levels) return data.levels.rows;
    }
    return null;
  };
  const textOf = (sets: readonly PasteDraftSet[]): string => strings(sets.map((s) => s.drafts)).join(' ');

  it('(a) Ausschnitt ab „Fighter Subclasses“: drei Unterklassen ohne Schlüsselwort, alle unter „Kämpfer-Unterklasse“', () => {
    const entries = parse(S.EN_DDB_FIGHTER_SUBCLASSES);
    expect(entries.map((e) => [e.kind, e.title])).toEqual([
      ['page', 'Fighter Subclasses'],
      ['subclass', 'Lantern Warden'],
      ['subclass', 'Rune Squire'],
      ['subclass', 'Gale Marshal'],
    ]);
    const subs = entries.filter((e) => e.kind === 'subclass');
    expect(subs.map((e) => e.parentName)).toEqual(['Fighter', 'Fighter', 'Fighter']);
    // Der H3-Kasten mitten in der Unterklasse ist kein neuer Eintrag und kein eigenes Merkmal.
    const warden = subs[0]!;
    expect(warden.parts.map((p) => [p.name, p.level])).toEqual([['Steady Glow', 3], ['Ward Light', 7], ['Long Shadow', 10]]);
    expect(warden.parts[1]!.blocks.some((b) => b.type === 'h' && b.c.some((x) => x.text === 'Tending the Wick'))).toBe(true);
    const sets = setsFor(entries, ddbCampaign());
    expect(sets.filter((s) => s.kind === 'subclass').map((s) => s.target.parentId)).toEqual(['cls-kaempfer-sub', 'cls-kaempfer-sub', 'cls-kaempfer-sub']);
    // Stufen-Block wie beim SRD: Verweise auf die Merkmal-Unterseiten je Stufe.
    const ws = sets[1]!;
    const rows = levelsOf(ws.drafts[0]!);
    expect(rows?.map((r) => r.level)).toEqual([3, 7, 10]);
    expect(rows?.[0]?.cells).toEqual({ 'paste-c-merkmale': [{ id: ws.drafts[1]!.id, label: 'Steady Glow' }] });
    // Die Quellenzeile geht nicht verloren.
    expect(textOf([ws])).toContain('Player’s Handbook');
  });

  it('(b2) Drittel-Zauberer: Zaubertabelle in den Stufen-Block, Plätze zählen, Wahl der Zaubertricks und Zauber', () => {
    const entries = parse(S.EN_DDB_THIRD_CASTER);
    const sub = entries.find((e) => e.kind === 'subclass');
    expect(sub?.title).toBe('Ink Pilferer');
    expect(sub?.parentName).toBe('Rogue');
    const sets = setsFor(entries, ddbCampaign());
    const set = sets.find((s) => s.kind === 'subclass')!;
    expect(set.target.parentId).toBe('cls-schurke-sub');
    const top = set.drafts[0]!;
    let lv: Levels | null = null;
    for (const n of top.content.content ?? []) {
      const data = n.attrs?.['data'] as { kind?: string; levels?: Levels } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'levels' && data.levels) lv = data.levels;
    }
    expect(lv).not.toBeNull();
    const levels = lv!;
    expect(levels.columns.map((c) => c.name)).toEqual(['Merkmale', 'Zaubertricks', 'Vorbereitete Zauber', 'Zauberplätze 1. Grad', 'Zauberplätze 2. Grad', 'Zauberplätze 3. Grad']);
    expect(levels.rows.map((r) => r.level)).toEqual([3, 4, 7, 9, 13]);
    // Die Zahlen der Spalte „Prepared Spells“ sind keine immer vorbereiteten Zauber.
    const head = (top.content.content ?? []).map((n) => (n.attrs?.['data'] as { kind?: string; rule?: RuleBlock } | undefined)).find((d) => d?.kind === 'rule')?.rule;
    expect(head?.effects ?? []).toEqual([]);
    // Drittel-Zauberer: Plätze nach der eigenen Tabelle, in der Klassenkombination ein Drittel der Stufen.
    expect(casterShareOf(levels)).toBe('third');
    const cast = classCasting({ page: 'cls-schurke', level: 7 }, null, levels);
    expect(multiclassSlots([cast]).slots).toEqual([{ grade: 1, max: 4 }, { grade: 2, max: 2 }]);
    expect(highestSlotLevel(levels, 7)).toBe(2);
    // Die Tabelle steht nicht doppelt im Merkmal; das Merkmal bringt die Wahlen nach den Spalten.
    const cast3 = set.drafts.find((d) => d.title === 'Spellcasting')!;
    expect((cast3.content.content ?? []).some((n) => n.type === 'table')).toBe(false);
    const rule = (cast3.content.content ?? []).map((n) => (n.attrs?.['data'] as { kind?: string; rule?: RuleBlock } | undefined)).find((d) => d?.kind === 'rule')?.rule;
    expect(rule?.variant).toBe('feature');
    const cantripCol = levels.columns.find((c) => c.name === 'Zaubertricks')!.id;
    const preparedCol = levels.columns.find((c) => c.name === 'Vorbereitete Zauber')!.id;
    expect(rule?.choices).toEqual([
      { id: 'cantrips', label: 'Zaubertricks', count: { column: cantripCol }, from: { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known', classPage: 'cls-magier', ability: 'int' } },
      { id: 'spells', label: 'Vorbereitete Zauber', count: { column: preparedCol }, from: { from: 'spells', minLevel: 1, maxLevel: 3, mode: 'prepared', classPage: 'cls-magier', ability: 'int' } },
    ]);
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(rule)))).toEqual(rule);
  });

  it('(b3) Drittel-Zauberer ohne Spalte „Cantrips“: Zaubertricks aus dem Text, Höchstgrad aus der Tabelle', () => {
    const entries = parse(S.EN_DDB_THIRD_CASTER_TEXT_CANTRIPS);
    const set = setsFor(entries, ddbCampaign()).find((s) => s.kind === 'subclass')!;
    const top = set.drafts[0]!;
    let lv: Levels | null = null;
    for (const n of top.content.content ?? []) {
      const data = n.attrs?.['data'] as { kind?: string; levels?: Levels } | undefined;
      if (n.type === 'wwBlock' && data?.kind === 'levels' && data.levels) lv = data.levels;
    }
    expect(casterShareOf(lv!)).toBe('third');
    expect(highestSlotLevel(lv!, 20)).toBe(4);
    const cast = set.drafts.find((d) => d.title === 'Spellcasting')!;
    const rule = (cast.content.content ?? []).map((n) => (n.attrs?.['data'] as { kind?: string; rule?: RuleBlock } | undefined)).find((d) => d?.kind === 'rule')?.rule;
    const preparedCol = lv!.columns.find((c) => c.name === 'Vorbereitete Zauber')!.id;
    const base = { from: 'spells', minLevel: 0, maxLevel: 0, mode: 'known', classPage: 'cls-magier', ability: 'int' };
    expect(rule?.choices).toEqual([
      { id: 'cantrips', label: 'Zaubertricks', count: 2, at: [3], from: base },
      { id: 'cantrips-more', label: 'Weitere Zaubertricks', count: 1, at: [10], from: base },
      { id: 'spells', label: 'Vorbereitete Zauber', count: { column: preparedCol }, from: { ...base, minLevel: 1, maxLevel: 4, mode: 'prepared' } },
    ]);
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(rule)))).toEqual(rule);
  });

  it('(b4) Auswahl aus einem Teil mit Unterüberschriften und Würfelvorrat (Aufbau wie ein Kampfmeister)', () => {
    const entries = parse(S.EN_DDB_DRILL_SERGEANT);
    const set = setsFor(entries, ddbCampaign()).find((s) => s.kind === 'subclass')!;
    const ruleOf = (title: string): RuleBlock | undefined => (set.drafts.find((d) => d.title === title)!.content.content ?? []).map((n) => (n.attrs?.['data'] as { kind?: string; rule?: RuleBlock } | undefined)).find((d) => d?.kind === 'rule')?.rule;
    const cmd = ruleOf('Drill Command')!;
    expect(cmd.choices.map((c) => [c.id, c.count, c.at])).toEqual([['drills', 3, [3]], ['drills-more', 2, [7, 10, 15]]]);
    const options = cmd.choices[0]!.from.from === 'list' ? cmd.choices[0]!.from.options : [];
    expect(options.map((o) => [o.id, o.label, o.text ?? null])).toEqual([
      ['brace-call', 'Brace Call', null],
      ['double-time', 'Double Time', null],
      ['hold-the-line', 'Hold the Line', 'Prerequisite: Level 7+ Fighter'],
      ['rally-cry', 'Rally Cry', null],
    ]);
    expect(cmd.effects.filter((e) => e.t === 'uses').map((e) => (e.t === 'uses' ? [e.id, e.count, e.rest, e.label, e.level ?? 3] : null))).toEqual([
      ['drill-dice', 4, 'short', 'Drill Dice (d8)', 3],
      ['drill-dice', 5, 'short', 'Drill Dice (d8)', 7],
      ['drill-dice', 5, 'short', 'Drill Dice (d10)', 10],
      ['drill-dice', 6, 'short', 'Drill Dice (d10)', 15],
      ['drill-dice', 6, 'short', 'Drill Dice (d12)', 18],
    ]);
    // Die Auswahl steht nicht noch einmal am Teil der Möglichkeiten.
    expect(ruleOf('Drill Options')?.choices ?? []).toEqual([]);
    expect(reviveRuleBlock(JSON.parse(JSON.stringify(cmd)))).toEqual(cmd);
  });

  it('(b) einzelne Unterklasse ohne Überschrift „Subclasses“: Klasse aus dem Text geschlossen', () => {
    const [e, ...rest] = parse(S.EN_DDB_SINGLE_SUBCLASS);
    expect(rest).toEqual([]);
    expect([e?.kind, e?.title, e?.parentName]).toEqual(['subclass', 'Hollow Blade', 'Fighter']);
    expect(e?.hints.some((h) => h.text.includes('Klasse aus dem Text geschlossen'))).toBe(true);
    const [set] = setsFor([e!], ddbCampaign());
    expect(set?.target.parentId).toBe('cls-kaempfer-sub');
  });

  it('(c) ganze erfundene Klasse: Klasse mit Kopf aus „Core … Traits“, Unterklassen einzeln unter der neuen Klasse', () => {
    const entries = parse(S.EN_DDB_TINKERER_CLASS);
    expect(entries.map((e) => [e.kind, e.title])).toEqual([
      ['class', 'Tinkerer'],
      ['subclass', 'Clockwork Choir'],
      ['subclass', 'Rustwright'],
    ]);
    const cls = entries[0]!;
    // „Level 3: Tinkerer Subclass“ bleibt ein Merkmal der Klasse; die Unterklassen-Merkmale gehören nicht dazu.
    expect(cls.parts.map((p) => [p.name, p.level])).toEqual([['Cog Sense', 1], ['Spare Parts', 2], ['Tinkerer Subclass', 3]]);
    expect(entries.slice(1).map((e) => e.parentName)).toEqual(['Tinkerer', 'Tinkerer']);
    const sets = setsFor(entries, ddbCampaign());
    const head = sets[0]!.inference.head?.rule;
    expect(head?.variant === 'class' ? head.hitDie : null).toBe(6);
    // Die Tabelle „Core Tinkerer Traits“ ist Kopf der Klasse, kein Text mehr.
    const top = JSON.stringify(sets[0]!.drafts[0]!.content);
    expect(top).not.toContain('"text":"Core Tinkerer Traits"');
    expect(top).not.toContain('D6 per Tinkerer level');
    expect(strings(sets[0]!.drafts[0]!.blocks)).toContain('D6 per Tinkerer level');
    expect(top).toContain('Zauberplätze 2. Grad');
    expect(levelsOf(sets[0]!.drafts[0]!)?.map((r) => r.level)).toEqual([1, 2, 3, 5]);
    // Unterklassen kommen unter die neue Sammelseite „Tinkerer Subclass“ der neuen Klasse aus demselben Einfügen.
    const collection = sets[0]!.drafts.find((d) => d.title === 'Tinkerer Subclass')!.id;
    expect(sets.slice(1).map((s) => s.target.parentId)).toEqual([collection, collection]);
    expect(sets[1]!.target.label).toBe('Regelwerk › Klassen › Tinkerer › Tinkerer Subclass');
    const plan = planPasteImport(sets, {}, ddbCampaign(), 5);
    expect(plan.pages.filter((p) => p.title === 'Clockwork Choir' || p.title === 'Rustwright').map((p) => p.parentId)).toEqual([collection, collection]);
    // Klasse abgewählt: die Unterklassen kommen an die nächste Stelle, die es gibt (nicht verwaist).
    const without = planPasteImport(sets, { [sets[0]!.entryKey]: { include: false } }, ddbCampaign(), 5);
    expect(without.pages.filter((p) => p.title === 'Clockwork Choir').map((p) => p.parentId)).toEqual(['srd521-group-classes']);
    // Nichts aus dem Text geht verloren (Quellenzeile, Einleitung der Liste).
    expect(textOf(sets)).toContain('Pick one of the traditions below.');
    expect(textOf(sets)).toContain('Becoming a Tinkerer...');
  });

  it('(a2) Überschrift der Liste: eigene Seite (abwählbar) neben den Unterklassen, Einleitung bleibt erhalten', () => {
    const entries = parse(S.EN_DDB_FIGHTER_SUBCLASSES);
    const list = entries[0]!;
    expect(list.hints.some((h) => h.text.includes('Liste von Unterklassen'))).toBe(true);
    const [set] = setsFor([list], ddbCampaign());
    expect(set?.target.parentId).toBe('cls-kaempfer-sub');
    expect(textOf([set!])).toContain('Each path below grants features at the levels listed.');
    // Die Klasse selbst steht als zweite Möglichkeit zur Wahl.
    const sub = setsFor(entries, ddbCampaign())[1]!;
    expect(sub.targetOptions.map((t) => t.parentId)).toContain('cls-kaempfer');
  });

  it('(a3) ab einer einzelnen H2 bis zum Ende markiert (ohne Liste): jede Unterklasse einzeln, Klasse aus dem Text', () => {
    const html = S.EN_DDB_FIGHTER_SUBCLASSES.slice(S.EN_DDB_FIGHTER_SUBCLASSES.indexOf('<hgroup'));
    const entries = parse(html);
    expect(entries.map((e) => [e.kind, e.title, e.parentName])).toEqual([
      ['subclass', 'Lantern Warden', 'Fighter'],
      ['subclass', 'Rune Squire', 'Fighter'],
      ['subclass', 'Gale Marshal', 'Fighter'],
    ]);
    // „Rune Squire“ und „Gale Marshal“ nennen keine Klasse im Text: die der anderen gilt, mit Hinweis.
    expect(entries[2]!.hints.some((h) => h.text.includes('anderen Unterklassen'))).toBe(true);
    expect(setsFor(entries, ddbCampaign()).map((s) => s.target.parentId)).toEqual(['cls-kaempfer-sub', 'cls-kaempfer-sub', 'cls-kaempfer-sub']);
  });

  it('(a4) reiner Text (ohne HTML-Gerüst): Unterklasse an „Level n:“ ab Stufe 3 erkannt, Klasse aus dem Text', () => {
    const text = [
      'Hollow Blade', 'Player’s Handbook', 'Hollow Blades are Fighters who train in silence.',
      'Level 3: Quiet Stance', 'You gain proficiency in the Stealth skill.',
      'Level 7: Ringing Parry', 'As a Reaction, you can add 2 to your Armor Class against one attack.',
    ].join('\n');
    const [e, ...rest] = pasteEntries(pasteParse(null, text));
    expect(rest).toEqual([]);
    expect([e?.kind, e?.title, e?.parentName]).toEqual(['subclass', 'Hollow Blade', 'Fighter']);
    expect(e?.parts.map((p) => p.level)).toEqual([3, 7]);
    expect(textOf(setsFor([e!], ddbCampaign()))).toContain('Player’s Handbook');
  });

  it('(d) ganze Seite einer SRD-Klasse: Klasse als Doppel, Unterklassen trotzdem einzeln unter „Kämpfer“', () => {
    const entries = parse(S.EN_DDB_FIGHTER_CLASS);
    expect(entries.map((e) => [e.kind, e.title])).toEqual([
      ['class', 'Fighter'],
      ['subclass', 'Lantern Warden'],
      ['subclass', 'Gale Marshal'],
    ]);
    const sets = setsFor(entries, ddbCampaign());
    expect(sets[0]!.duplicate?.pageId).toBe('cls-kaempfer');
    expect(sets.slice(1).map((s) => s.target.parentId)).toEqual(['cls-kaempfer-sub', 'cls-kaempfer-sub']);
    const plan = planPasteImport(sets, {}, ddbCampaign(), 5);
    expect(plan.skipped).toEqual([sets[0]!.entryKey]);
    expect(plan.pages.filter((p) => p.parentId === 'cls-kaempfer-sub').map((p) => p.title)).toEqual(['Lantern Warden', 'Gale Marshal']);
  });
});

describe('D&D-Beyond-Gerüst: Funde der zweiten Prüfung', () => {
  // Alle Namen und Sätze erfunden; nur das Gerüst (HGROUP mit Quellenzeile, „Level n:“) folgt der Webseite.
  const sub = (name: string, body: string): string =>
    `<hgroup class="subitems-list-details-header"><h2>${name}</h2><p>Player’s Handbook</p></hgroup><div class="subitems-list-details-item">${body}</div>`;
  const parse = (html: string): PasteEntry[] => pasteEntries(pasteParse(htmlTreeFromDom(bodyOf(html)), bodyOf(html).textContent ?? ''));
  const pages = (): Page[] => [
    ...campaign(),
    page('cls-kaempfer', 'Kämpfer', 'rules', { parentId: 'srd521-group-classes', aliases: ['Fighter'], order: 1 }),
    page('cls-kaempfer-sub', 'Kämpfer-Unterklasse', 'rules', { parentId: 'cls-kaempfer', aliases: ['Fighter Subclass'], order: 50 }),
    page('cls-paladin', 'Paladin', 'rules', { parentId: 'srd521-group-classes', aliases: ['Paladin'], order: 2 }),
    page('cls-paladin-sub', 'Paladin-Unterklasse', 'rules', { parentId: 'cls-paladin', aliases: ['Paladin Subclass'], order: 50 }),
    page('cls-schurke', 'Schurke', 'rules', { parentId: 'srd521-group-classes', aliases: ['Rogue'], order: 3 }),
    page('cls-schurke-sub', 'Schurke-Unterklasse', 'rules', { parentId: 'cls-schurke', aliases: ['Rogue Subclass'], order: 50 }),
  ];
  const setsFor = (entries: readonly PasteEntry[]): PasteDraftSet[] => {
    let n = 0;
    return entriesToPages(entries, buildPasteContext(pages(), () => `q${++n}`, 100));
  };

  it('Paladin-Unterklasse ohne Liste: „Paladin“ zählt nur einmal (beide Sprachen), Ziel „Paladin-Unterklasse“', () => {
    const one = sub('Oath of the Lantern', '<p>Paladins who swear this oath guard lighthouses.</p><h4>Level 3: Small Trick</h4><p>a</p><h4>Level 6: Calm Moment</h4><p>b</p>');
    const two = sub('Oath of the Quiet Bell', '<p>Paladins of this oath ring no bells. A Paladin keeps it.</p><h4>Level 3: Bell Toll</h4><p>c</p><h4>Level 7: Hush</h4><p>d</p>');
    const entries = parse(one + two);
    expect(entries.map((e) => [e.kind, e.parentName])).toEqual([['subclass', 'Paladin'], ['subclass', 'Paladin']]);
    const sets = setsFor(entries);
    expect(sets.map((s) => s.target.parentId)).toEqual(['cls-paladin-sub', 'cls-paladin-sub']);
    // Aus dem Text geschlossen: Ziel unsicher, damit die Vorschau es kenntlich macht.
    expect(sets.map((s) => s.target.sure)).toEqual(['unsure', 'unsure']);
    const de = pasteEntries(pasteParse(null, ['Eid der Laterne', 'Der Eid des Paladins hütet Leuchttürme.', 'Stufe 3: Kleiner Kniff', 'Du lernst einen Kniff.', 'Stufe 6: Stille', 'Du wirst still.'].join('\n')));
    expect(de.map((e) => [e.kind, e.parentName])).toEqual([['subclass', 'Paladin']]);
  });

  it('Tabellenkopf „Fighter Level“ / „your Rogue level“ geht vor Zauberlisten und Häufigkeit', () => {
    const knight = sub('Rune Knight', '<p>Rune Knights are Fighters who study like a Wizard.</p><h4>Level 3: Spellcasting</h4><p>Choose Wizard spells from the Wizard spell list. A Wizard would approve.</p>'
      + '<table><thead><tr><th>Fighter Level</th><th>Cantrips</th></tr></thead><tbody><tr><td>3</td><td>2</td></tr></tbody></table><h4>Level 7: Rune Edge</h4><p>e</p>');
    const thief = sub('Mirror Thief', '<p>They steal reflections.</p><h4>Level 3: Glass Spells</h4><p>Learn Wizard spells. Wizard, Wizard.</p>'
      + '<table><thead><tr><th>Rogue Level</th><th>Spells</th></tr></thead><tbody><tr><td>3</td><td>1</td></tr></tbody></table><h4>Level 9: Mirror Step</h4><p>f</p>');
    expect(parse(knight).map((e) => e.parentName)).toEqual(['Fighter']);
    expect(parse(thief).map((e) => e.parentName)).toEqual(['Rogue']);
    const glass = sub('Glass Thief', '<p>Unlike Fighters or Fighters of old, a Rogue of this kind steals glass.</p><h4>Level 3: Shard Hand</h4><p>Your Rogue level decides it.</p><h4>Level 9: Shard Step</h4><p>g</p>');
    expect(parse(glass).map((e) => e.parentName)).toEqual(['Rogue']);
  });

  it('reiner Text mit zwei Unterklassen hintereinander: zwei Einträge, Quellenzeile bleibt Absatz', () => {
    const text = [
      'Bell Guard', 'Player’s Handbook', 'Bell Guards are Fighters who protect towers.',
      'Level 3: Small Trick', 'You learn a quiet trick.', 'Level 6: Calm Moment', 'You borrow calm.',
      'Lockwhisper', 'Player’s Handbook', 'Lockwhispers are Rogues who hum.',
      'Level 3: Hum Trick', 'You hum.', 'Level 9: Tumbler Talk', 'You talk to locks.',
    ].join('\n');
    const entries = pasteEntries(pasteParse(null, text));
    expect(entries.map((e) => [e.kind, e.title, e.parentName, e.parts.map((p) => p.name)])).toEqual([
      ['subclass', 'Bell Guard', 'Fighter', ['Small Trick', 'Calm Moment']],
      ['subclass', 'Lockwhisper', 'Rogue', ['Hum Trick', 'Tumbler Talk']],
    ]);
    const sets = setsFor(entries);
    expect(sets.map((s) => s.target.parentId)).toEqual(['cls-kaempfer-sub', 'cls-schurke-sub']);
    expect(strings(sets.map((s) => s.drafts)).join(' ')).toContain('Player’s Handbook');
  });

  it('Kasten (H3) nach dem letzten Merkmal: keine Merkmal-Unterseite, sondern Abschnitt der Unterklasse', () => {
    const entries = parse(sub('Bell Guard', '<p>Bell Guards are Fighters.</p><h4>Level 3: A One</h4><p>x</p><h4>Level 6: A Two</h4><p>y</p><h3>Bell Lore</h3><p>Old stories about bells.</p>'));
    const [set] = setsFor(entries);
    expect(set?.drafts.map((d) => d.title)).toEqual(['Bell Guard', 'A One', 'A Two']);
    const top = JSON.stringify(set?.drafts[0]?.content);
    expect(top).toContain('Bell Lore');
    expect(top).toContain('Old stories about bells.');
  });

  it('Art-Zeile mit Buch-Wort oder in einer hgroup ist keine Quellenzeile', () => {
    const plain = pasteEntries(pasteParse(null, ['Foliant der Asche', 'Wundersamer Gegenstand (Buch), selten', 'Ein Buch aus Asche.'].join('\n')));
    expect(plain.map((e) => [e.kind, e.kindSure])).toEqual([['item', 'sure']]);
    expect(parse('<h2>Ash Tome</h2><p><em>Wondrous Item (Book), Rare</em></p><p>A book of ash.</p>').map((e) => e.kind)).toEqual(['item']);
    expect(parse('<hgroup><h2>Iron Lung</h2><p>General Feat (Prerequisite: Level 4+)</p></hgroup><p>You breathe.</p><p><strong>Deep Breath.</strong> You hold.</p>').map((e) => e.kind)).toEqual(['feat']);
  });

  it('zwei Klassenseiten hintereinander: die zweite gehört nicht zur ersten', () => {
    const entries = parse(S.EN_DDB_FIGHTER_CLASS + S.EN_DDB_TINKERER_CLASS);
    expect(entries.map((e) => [e.kind, e.title, e.listParent ?? null])).toEqual([
      ['class', 'Fighter', null],
      ['subclass', 'Lantern Warden', 'Fighter'],
      ['subclass', 'Gale Marshal', 'Fighter'],
      ['class', 'Tinkerer', null],
      ['subclass', 'Clockwork Choir', 'Tinkerer'],
      ['subclass', 'Rustwright', 'Tinkerer'],
    ]);
    const sets = setsFor(entries);
    expect(sets[3]!.targetOptions.some((t) => t.parentId === 'cls-kaempfer')).toBe(false);
    // „Für alle Unterklassen übernehmen“ stellt nur Geschwister derselben Klasse um.
    const next = targetForAllSubclasses(sets, {}, sets[1]!.entryKey, pages());
    expect(Object.keys(next).sort()).toEqual([sets[1]!.entryKey, sets[2]!.entryKey].sort());
    expect(subclassCount(sets, sets[1]!.entryKey)).toBe(2);
    expect(subclassCount(sets, sets[4]!.entryKey)).toBe(2);
  });
});
