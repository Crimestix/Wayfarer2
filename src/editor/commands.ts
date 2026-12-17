import type { Editor, JSONContent, Range } from '@tiptap/core';
import {
  AtSign, BedDouble, BookOpenText, ChevronRight, CircleQuestionMark, ClipboardList, ClipboardPaste, Columns2, Diamond, Code, EyeOff, Gauge, Heading1, Heading2, Heading3, Image, Info, Link2, List, ListOrdered, ListPlus, ListTodo, Minus, Pilcrow, Quote,
  Award, Dna, Gem, GitBranch, ScrollText, ShieldHalf, Sparkles, Swords, Table, TableProperties,
  type LucideIcon,
} from 'lucide-react';
import { emptyEncounter } from '../domain/encounter';
import { emptyLevels } from '../domain/levels';
import { makeId } from '../domain/pages';
import { emptyInn } from '../domain/rooms';
import { emptyRule, type RuleVariant } from '../domain/ruleBlocks';
import { newScale } from '../domain/scale';
import { normalize } from '../domain/search';
import { sectionNodes, statblockNode } from '../domain/statblock';
import { emptyStats, type StatLayout, type Stats } from '../domain/stats';
import type { DocNode } from '../domain/types';
import { requestEncounterFocus } from './EncounterBlock';
import { requestPickerFocus } from './QuestionView';

export type SlashGroup = 'interactive' | 'rules' | 'text' | 'structure' | 'insert';

/** Überschriften des „/“-Menüs, in dieser Reihenfolge. */
export const SLASH_GROUPS: Record<SlashGroup, string> = {
  interactive: 'Interaktiv',
  rules: 'Charakterbau',
  text: 'Text',
  structure: 'Kästen und Aufbau',
  insert: 'Einfügen',
};

const GROUP_ORDER = Object.keys(SLASH_GROUPS) as SlashGroup[];

export interface SlashItem {
  title: string;
  group: SlashGroup;
  /** Kurze Erklärung unter dem Namen (nur bei Bausteinen, die nicht für sich sprechen). */
  description?: string;
  hint?: string;
  keywords: string;
  icon: LucideIcon;
  run: (editor: Editor, range: Range) => void;
}

/** Bausteine, die es im Text und in der Seitenleiste gibt: ein Name, eine Erklärung für beide Stellen. */
export type SharedBlockKind = 'image' | 'fields' | 'meter' | 'scale';

export const BLOCK_INFO: Record<SharedBlockKind, { label: string; note: string; icon: LucideIcon; sideNote?: string }> = {
  image: { label: 'Bild', note: 'Bild aus einer Datei', icon: Image },
  fields: { label: 'Felder', note: 'Steckbrief aus Zeilen „Name: Wert“', icon: ListPlus },
  meter: {
    label: 'Meter',
    note: 'Balken, Kreis, Anzeige oder Marken zum Zählen – für feste Stufen: Skala',
    icon: Gauge,
    sideNote: 'Mit dem Namen „TP“ auch Lebensbalken am Spieltisch',
  },
  scale: { label: 'Skala', note: 'Rauten-Leiste für Haltung, Ruf oder Stufen – für Zahlen: Meter', icon: Diamond },
};

/** Suchwörter, die alle interaktiven Bausteine teilen („/interaktiv“ zeigt sie alle). */
const INTERACTIVE = 'interaktiv block baustein';

/** Suchwörter aller Regelbausteine („/regel“ zeigt sie alle). */
const RULES = 'regel regelbaustein charakterbau charaktererstellung spielerfigur';

/** Regelbausteine im „/“-Menü: was die Seite für den Charakterbau in der Spieler-App bedeutet. */
export const RULE_ITEMS: { variant: RuleVariant; title: string; description: string; keywords: string; icon: LucideIcon }[] = [
  {
    variant: 'class',
    title: 'Klasse',
    description: 'Trefferwürfel, Rettungswürfe, Fertigkeiten, Startausrüstung – die Seite wird eine Klasse im Charakterbau',
    keywords: 'class trefferwürfel rettungswürfe startausrüstung zauberattribut',
    icon: ShieldHalf,
  },
  {
    variant: 'subclass',
    title: 'Unterklasse',
    description: 'Unterseite einer Klasse – ab der Stufe der Unterklasse wählbar',
    keywords: 'subclass archetyp pfad schule eid zirkel',
    icon: GitBranch,
  },
  {
    variant: 'species',
    title: 'Spezies',
    description: 'Größe, Bewegung, Kreaturtyp und Merkmale',
    keywords: 'species volk rasse race abstammung herkunft',
    icon: Dna,
  },
  {
    variant: 'background',
    title: 'Hintergrund',
    description: 'Drei Attribute für +2/+1, Herkunftstalent, Fertigkeiten, Werkzeug, Ausrüstung',
    keywords: 'background herkunft werdegang',
    icon: ScrollText,
  },
  {
    variant: 'feat',
    title: 'Talent',
    description: 'Kategorie, Voraussetzung, wiederholbar – mit Wahlen und Wirkungen',
    keywords: 'feat talente kampfstil gabe herkunftstalent',
    icon: Award,
  },
  {
    variant: 'feature',
    title: 'Fähigkeit',
    description: 'Ab welcher Stufe, welche Wahl, welche Wirkung – für Klasse, Spezies, Hintergrund oder Talent',
    keywords: 'feature merkmal klassenmerkmal fertigkeit wahl wirkung übung expertise dunkelsicht resistenz',
    icon: Sparkles,
  },
  {
    variant: 'item',
    title: 'Gegenstand',
    description: 'Wirkt angelegt oder eingestimmt: RK, Rettungswürfe, Attribut, Resistenz, Ladungen, magische Waffe/Rüstung',
    keywords: 'item gegenstand magisch ring amulett waffe rüstung einstimmung ladungen zauberstab',
    icon: Gem,
  },
];

/** Datei wählen lassen (für Bilder). */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/**
 * `newStats`: Daten eines neuen Werte-Blocks – der Editor kennt die Feldsätze der Kampagne und weiß, ob die Seite im
 * Regelwerk steht. `layoutFor`: die Anordnung als Wertekasten zu diesen Werten (aus ihrer Feldliste), sonst null.
 * `pasteImport`: öffnet „Aus Text übernehmen …“ (nur auf Seiten in Regelwerk, Zauber, Gegenstände); fügt nichts ein.
 */
export function slashItems(
  saveImage: (f: File) => Promise<string>,
  newStats: () => Stats = () => emptyStats([], false),
  layoutFor: (stats: Stats) => StatLayout | null = () => null,
  newStatblock: () => Stats = newStats,
  pasteImport?: () => void,
): SlashItem[] {
  /** Ein Block kommt an die Stelle, dahinter eine leere Zeile mit der Schreibmarke – weitergeschrieben wird darunter. */
  const insertBlock = (e: Editor, r: Range, node: JSONContent) => e.chain().focus().deleteRange(r).insertContent([node, { type: 'paragraph' }]).run();
  const smart = (kind: 'fields' | 'meter' | 'embed') => (e: Editor, r: Range) => {
    const extra = kind === 'fields' ? { rows: [{ id: makeId(), name: '', value: '' }] } : kind === 'meter' ? { style: 'bar', label: '', value: 5, max: 10 } : {};
    insertBlock(e, r, { type: 'wwBlock', attrs: { data: { kind, id: makeId(), ...extra } } });
  };
  const items: SlashItem[] = [
    // Interaktiv
    {
      title: BLOCK_INFO.scale.label,
      group: 'interactive',
      description: BLOCK_INFO.scale.note,
      keywords: `haltung rauten stufen leiste ruf meinung scale ansehen beziehung reputation fraktion stimmung ${INTERACTIVE}`,
      icon: BLOCK_INFO.scale.icon,
      run: (e, r) => insertBlock(e, r, { type: 'scale', attrs: { scale: newScale() } }),
    },
    {
      title: BLOCK_INFO.meter.label,
      group: 'interactive',
      description: BLOCK_INFO.meter.note,
      keywords: `zähler fortschritt ressourcen balken zaehler lebensbalken zauberplätze munition countdown uhr kreis halbkreis marken bewertung sterne ${INTERACTIVE}`,
      icon: BLOCK_INFO.meter.icon,
      run: smart('meter'),
    },
    {
      title: BLOCK_INFO.fields.label,
      group: 'interactive',
      description: BLOCK_INFO.fields.note,
      keywords: `steckbrief details eigenschaften info name wert ${INTERACTIVE}`,
      icon: BLOCK_INFO.fields.icon,
      run: smart('fields'),
    },
    {
      title: 'Werte',
      group: 'interactive',
      description: 'Werte nach deinem Regelwerk – Zahlen, Texte und Vorräte wie Lebenspunkte',
      keywords: `werte statblock spielwerte kennwerte attribute rk tp hp lp leben trefferpunkte ressource vorrat min max feldliste feldsatz regelwerk wesen monster gegenstand ${INTERACTIVE}`,
      icon: ClipboardList,
      run: (e, r) => insertBlock(e, r, { type: 'wwBlock', attrs: { data: { kind: 'stats', id: makeId(), stats: newStats() } } }),
    },
    {
      title: 'Wertekasten',
      group: 'interactive',
      description: 'Werte wie im Buch, darunter Merkmale, Aktionen und weitere Abschnitte',
      keywords: `statblock wesen monster werte wertekasten aktionen merkmale legendär mythisch hortaktionen ${INTERACTIVE}`,
      icon: BookOpenText,
      run: (e, r) => {
        const stats = newStatblock();
        const layout = layoutFor(stats);

        const rest = layout ? layout.sections.filter((k) => k.initial).flatMap((k) => sectionNodes(k)) : [];
        const block = { type: 'wwBlock', attrs: { data: { kind: 'stats', id: makeId(), stats } } };
        insertBlock(e, r, statblockNode(block, rest.length ? rest : [{ type: 'paragraph' }]));
      },
    },
    {
      title: 'Stufen',
      group: 'interactive',
      description: 'Tabelle nach Stufe – Spalten mit Zahlen, Text oder Verweisen auf Seiten',
      keywords: `stufen stufe level tabelle klasse unterklasse merkmale übungsbonus zauberplätze rang ränge aufstieg fortschritt ${INTERACTIVE}`,
      icon: TableProperties,
      run: (e, r) => insertBlock(e, r, { type: 'wwBlock', attrs: { data: { kind: 'levels', id: makeId(), levels: emptyLevels() } } }),
    },
    {
      title: 'Begegnung',
      group: 'interactive',
      description: 'Wesen aus dem Bestiarium mit Anzahl – am Spieltisch jedes mit eigenen Lebenspunkten',
      keywords: `begegnung kampf gegner monster wesen kreaturen feinde encounter bestiarium hinterhalt trefferpunkte ${INTERACTIVE}`,
      icon: Swords,
      run: (e, r) => {
        requestEncounterFocus();
        insertBlock(e, r, { type: 'wwBlock', attrs: { data: { kind: 'encounter', id: makeId(), enc: emptyEncounter() } } });
      },
    },
    {
      title: 'Unterkunft',
      group: 'interactive',
      description: 'Zimmer mit Bestand und Preis – am Spieltisch buchbar',
      keywords: `gasthaus hotel zimmer buchen übernachtung taverne herberge inn bett raum preis unterkunft ${INTERACTIVE}`,
      icon: BedDouble,
      // Gleich der Block, ohne Zimmer: „Zimmer hinzufügen“ darin. Tabellen „Raum | Bestand | Kosten“ lassen sich weiter umwandeln.
      run: (e, r) => insertBlock(e, r, { type: 'wwBlock', attrs: { data: { kind: 'inn', id: makeId(), inn: emptyInn() } } }),
    },
    {
      title: 'Frage',
      group: 'interactive',
      description: 'Eine offene Frage der Geschichte hier zeigen und entscheiden',
      keywords: `frage entscheidung question offen geschichte rätsel ungeklärt entscheiden ${INTERACTIVE}`,
      icon: CircleQuestionMark,
      run: (e, r) => {
        requestPickerFocus();
        e.chain().focus().deleteRange(r).insertContent({ type: 'question', attrs: { questionId: null } }).run();
      },
    },
    {
      title: 'Einbetten',
      group: 'interactive',
      description: 'Zeigt einen Block einer anderen Seite – Änderungen dort erscheinen hier',
      keywords: `block quelle spiegeln referenz kopie verknüpfen anzeigen zeigen spiegel ${INTERACTIVE}`,
      icon: Link2,
      run: smart('embed'),
    },
    // Charakterbau
    ...RULE_ITEMS.map(
      (r): SlashItem => ({
        title: r.title,
        group: 'rules',
        description: r.description,
        keywords: `${r.keywords} ${RULES}`,
        icon: r.icon,
        run: (e, rg) => insertBlock(e, rg, { type: 'wwBlock', attrs: { data: { kind: 'rule', id: makeId(), rule: emptyRule(r.variant) } } }),
      }),
    ),
    // Text
    { title: 'Text', group: 'text', keywords: 'absatz paragraph text', icon: Pilcrow, run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
    { title: 'Überschrift 1', group: 'text', hint: '#', keywords: 'h1 ü1 # titel heading', icon: Heading1, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
    { title: 'Überschrift 2', group: 'text', hint: '##', keywords: 'h2 ü2 ## heading', icon: Heading2, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
    { title: 'Überschrift 3', group: 'text', hint: '###', keywords: 'h3 ü3 ### heading', icon: Heading3, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
    { title: 'Aufzählung', group: 'text', hint: '-', keywords: 'liste punkte bullet', icon: List, run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
    { title: 'Nummerierte Liste', group: 'text', hint: '1.', keywords: 'liste zahlen ordered', icon: ListOrdered, run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
    { title: 'Aufgabe', group: 'text', hint: '[]', keywords: 'todo checkliste haken task', icon: ListTodo, run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
    { title: 'Zitat', group: 'text', hint: '>', keywords: 'quote blockquote', icon: Quote, run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
    { title: 'Code', group: 'text', hint: '```', keywords: 'codeblock', icon: Code, run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
    // Kästen und Aufbau
    { title: 'Geheimnis', group: 'structure', description: 'Nur für dich, nie für die Spieler', hint: '??', keywords: 'secret verborgen spielleiter', icon: EyeOff, run: (e, r) => e.chain().focus().deleteRange(r).toggleSecret().run() },
    { title: 'Hinweis-Kasten', group: 'structure', hint: '!!', keywords: 'callout info kasten notiz', icon: Info, run: (e, r) => e.chain().focus().deleteRange(r).toggleCallout().run() },
    { title: 'Aufklapper', group: 'structure', hint: '>>', keywords: 'toggle details einklappen', icon: ChevronRight, run: (e, r) => e.chain().focus().deleteRange(r).setDetails().updateAttributes('details', { open: true }).run() },
    { title: 'Tabelle', group: 'structure', hint: '===', keywords: 'table raster', icon: Table, run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    {
      title: 'Spalten',
      group: 'structure',
      description: 'Inhalt nebeneinander, Breite verstellbar',
      keywords: 'layout nebeneinander zweispaltig columns spalte zwei',
      icon: Columns2,
      run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: 'wwColumns', content: [0, 1].map(() => ({ type: 'wwColumn', content: [{ type: 'paragraph' }] })) }).run(),
    },
    { title: 'Trennlinie', group: 'structure', hint: '---', keywords: 'linie divider hr', icon: Minus, run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
    // Einfügen
    {
      title: BLOCK_INFO.image.label,
      group: 'insert',
      description: BLOCK_INFO.image.note,
      keywords: 'image foto grafik',
      icon: BLOCK_INFO.image.icon,
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run();
        void pickImageFile().then(async (f) => {
          if (!f) return;
          const file = await saveImage(f);
          e.chain().focus().insertContent({ type: 'image', attrs: { file } }).run();
        });
      },
    },
    { title: 'Verweis auf Seite', group: 'insert', hint: '@', keywords: 'link mention seite', icon: AtSign, run: (e, r) => e.chain().focus().deleteRange(r).insertContent('@').run() },
    ...(pasteImport
      ? [
          {
            title: 'Aus Text übernehmen …',
            group: 'insert' as const,
            description: 'Kopierten Regeltext als neue Seiten anlegen',
            keywords: 'import einfügen kopieren regeltext pdf klasse unterklasse zauber talent hintergrund spezies gegenstand',
            icon: ClipboardPaste,
            run: (e: Editor, r: Range) => {
              e.chain().focus().deleteRange(r).run();
              pasteImport();
            },
          },
        ]
      : []),
  ];
  // Gruppen in fester Reihenfolge, innerhalb einer Gruppe wie oben aufgeführt.
  return GROUP_ORDER.flatMap((g) => items.filter((i) => i.group === g));
}

/** Gerankt: genauer Name vor Anfang des Namens vor Stichwort vor Anfang eines Stichworts vor irgendwo darin. Gleichstand: Gruppe, dann Liste. */
export function filterSlash(items: SlashItem[], query: string): SlashItem[] {
  const q = normalize(query.trim());
  if (q === '') return items;
  const rank = (i: SlashItem) => {
    const t = normalize(i.title);
    const words = normalize(i.keywords).split(' ');
    if (t === q) return 0;
    if (t.startsWith(q)) return 1;
    if (words.includes(q)) return 2;
    if (words.some((w) => w.startsWith(q))) return 3;
    return [t, ...words].some((w) => w.includes(q)) ? 4 : 5;
  };
  return items
    .map((item, index) => ({ item, index, rank: rank(item), group: GROUP_ORDER.indexOf(item.group) }))
    .filter((x) => x.rank < 5)
    .sort((a, b) => a.rank - b.rank || a.group - b.group || a.index - b.index)
    .map((x) => x.item);
}

/** Überschriften des Menüs: nur ohne Suchwort, jeweils an der Stelle des ersten Bausteins ihrer Gruppe. */
export function slashSections(items: SlashItem[], query: string): { group: SlashGroup; label: string; start: number }[] {
  if (normalize(query.trim()) !== '') return [];
  return GROUP_ORDER.flatMap((group) => {
    const start = items.findIndex((i) => i.group === group);
    return start < 0 ? [] : [{ group, label: SLASH_GROUPS[group], start }];
  }).sort((a, b) => a.start - b.start);
}

const isEmptyParagraph = (n: DocNode | undefined) => n?.type === 'paragraph' && !(n.content?.length);

/**
 * Wohin „Block hinzufügen“ die Schreibmarke setzt: in den leeren Absatz am Ende, sonst in einen neuen Absatz dahinter.
 * `size` = Größe des Inhalts im Editor (`doc.content.size`).
 */
export function slashInsertPos(doc: DocNode, size: number): { pos: number; needsParagraph: boolean } {
  const last = doc.content?.[doc.content.length - 1];
  return isEmptyParagraph(last) ? { pos: size - 1, needsParagraph: false } : { pos: size + 1, needsParagraph: true };
}
