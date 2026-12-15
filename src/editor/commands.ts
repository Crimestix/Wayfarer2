import type { Editor, JSONContent, Range } from '@tiptap/core';
import {
  AtSign, BedDouble, ChevronRight, CircleQuestionMark, Columns2, Diamond, Code, EyeOff, Gauge, Heading1, Heading2, Heading3, Image, Info, Link2, List, ListOrdered, ListPlus, ListTodo, Minus, Pilcrow, Quote, Table,
  type LucideIcon,
} from 'lucide-react';
import { makeId } from '../domain/pages';
import { newScale } from '../domain/scale';
import { normalize } from '../domain/search';
import { requestPickerFocus } from './QuestionView';

export interface SlashItem {
  title: string;
  hint?: string;
  keywords: string;
  icon: LucideIcon;
  run: (editor: Editor, range: Range) => void;
}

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

export function slashItems(saveImage: (f: File) => Promise<string>): SlashItem[] {
  /** Ein Block kommt an die Stelle, dahinter eine leere Zeile mit der Schreibmarke – weitergeschrieben wird darunter. */
  const insertBlock = (e: Editor, r: Range, node: JSONContent) => e.chain().focus().deleteRange(r).insertContent([node, { type: 'paragraph' }]).run();
  const smart = (kind: 'fields' | 'meter' | 'embed') => (e: Editor, r: Range) => {
    const extra = kind === 'fields' ? { rows: [{ id: makeId(), name: '', value: '' }] } : kind === 'meter' ? { style: 'bar', label: '', value: 5, max: 10 } : {};
    insertBlock(e, r, { type: 'wwBlock', attrs: { data: { kind, id: makeId(), ...extra } } });
  };
  /** Leere Tabelle „Raum | Bestand | Kosten“ – ausgefüllt wird sie über das Bett im Tabellenmenü zur Unterkunft. */
  const innTable = (): JSONContent => ({
    type: 'table',
    content: [
      ['Raum', 'Bestand', 'Kosten'],
      ['', '', ''],
    ].map((row, i) => ({
      type: 'tableRow',
      content: row.map((text) => ({ type: i === 0 ? 'tableHeader' : 'tableCell', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] })),
    })),
  });
  return [
    { title: 'Text', keywords: 'absatz paragraph text', icon: Pilcrow, run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
    { title: 'Überschrift 1', hint: '#', keywords: 'h1 titel heading', icon: Heading1, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run() },
    { title: 'Überschrift 2', hint: '##', keywords: 'h2 heading', icon: Heading2, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run() },
    { title: 'Überschrift 3', hint: '###', keywords: 'h3 heading', icon: Heading3, run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run() },
    { title: 'Aufzählung', hint: '-', keywords: 'liste punkte bullet', icon: List, run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
    { title: 'Nummerierte Liste', hint: '1.', keywords: 'liste zahlen ordered', icon: ListOrdered, run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
    { title: 'Aufgabe', hint: '[]', keywords: 'todo checkliste haken task', icon: ListTodo, run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
    { title: 'Geheimnis', hint: '??', keywords: 'secret verborgen spielleiter', icon: EyeOff, run: (e, r) => e.chain().focus().deleteRange(r).toggleSecret().run() },
    { title: 'Hinweis-Kasten', hint: '!!', keywords: 'callout info kasten notiz', icon: Info, run: (e, r) => e.chain().focus().deleteRange(r).toggleCallout().run() },
    { title: 'Aufklapper', hint: '>>', keywords: 'toggle details einklappen', icon: ChevronRight, run: (e, r) => e.chain().focus().deleteRange(r).setDetails().updateAttributes('details', { open: true }).run() },
    { title: 'Skala', keywords: 'haltung rauten stufen leiste ruf meinung scale', icon: Diamond, run: (e, r) => insertBlock(e, r, { type: 'scale', attrs: { scale: newScale() } }) },
    {
      title: 'Frage',
      keywords: 'frage entscheidung question offen geschichte',
      icon: CircleQuestionMark,
      run: (e, r) => {
        requestPickerFocus();
        e.chain().focus().deleteRange(r).insertContent({ type: 'question', attrs: { questionId: null } }).run();
      },
    },
    { title: 'Tabelle', hint: '===', keywords: 'table raster', icon: Table, run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    {
      title: 'Spalten',
      keywords: 'layout nebeneinander zweispaltig columns',
      icon: Columns2,
      run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: 'wwColumns', content: [0, 1].map(() => ({ type: 'wwColumn', content: [{ type: 'paragraph' }] })) }).run(),
    },
    { title: 'Felder', keywords: 'steckbrief details werte', icon: ListPlus, run: smart('fields') },
    { title: 'Meter', keywords: 'zähler fortschritt ressourcen balken zaehler', icon: Gauge, run: smart('meter') },
    { title: 'Einbetten', keywords: 'block quelle spiegeln referenz', icon: Link2, run: smart('embed') },
    { title: 'Unterkunft', keywords: 'gasthaus hotel zimmer buchen übernachtung', icon: BedDouble, hint: 'Tabelle → Bett', run: (e, r) => e.chain().focus().deleteRange(r).insertContent(innTable()).run() },
    { title: 'Zitat', hint: '>', keywords: 'quote blockquote', icon: Quote, run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
    { title: 'Trennlinie', hint: '---', keywords: 'linie divider hr', icon: Minus, run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
    { title: 'Code', hint: '```', keywords: 'codeblock', icon: Code, run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
    {
      title: 'Bild',
      keywords: 'image foto grafik',
      icon: Image,
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run();
        void pickImageFile().then(async (f) => {
          if (!f) return;
          const file = await saveImage(f);
          e.chain().focus().insertContent({ type: 'image', attrs: { file } }).run();
        });
      },
    },
    { title: 'Verweis auf Seite', hint: '@', keywords: 'link mention seite', icon: AtSign, run: (e, r) => e.chain().focus().deleteRange(r).insertContent('@').run() },
  ];
}

export function filterSlash(items: SlashItem[], query: string): SlashItem[] {
  const q = normalize(query.trim());
  if (q === '') return items;
  // Genauer Name vor Anfang des Namens vor Stichwort vor Anfang eines Stichworts vor irgendwo darin.
  const rank = (i: SlashItem) => {
    const t = normalize(i.title);
    const words = normalize(i.keywords).split(' ');
    if (t === q) return 0;
    if (t.startsWith(q)) return 1;
    if (words.includes(q)) return 2;
    if (words.some((w) => w.startsWith(q))) return 3;
    return [t, ...words].some((w) => w.includes(q)) ? 4 : 5;
  };
  return items.filter((i) => rank(i) < 5).sort((a, b) => rank(a) - rank(b));
}
