/**
 * Einfüge-Import, Einstieg der Gliederung (KERN-A). Vertrag: docs/einfuege-import.md § 1.
 *
 * `pasteParse(html, text)`: mit HTML-Baum (D&D Beyond …) gilt das HTML, sonst der Klartext (PDF). Ergebnis ist immer
 * ein `PasteDoc` – leer, wenn nichts Lesbares darin ist. Rein und deterministisch.
 */
import { htmlClipContent, htmlIsPreOnly, htmlPlainText, htmlRawText, htmlToBlocks } from './pasteHtml';
import { markdownPlainText, markdownToBlocks, type MarkdownMeta } from './pasteMarkdown';
import { featureHeading, healPdfLines, HEADER_LABELS, isSpellLevelLine, plainToBlocks } from './pastePlain';
import type { Confidence, PasteBlock, PasteDoc, PasteHtmlNode, PasteLang } from './pasteTypes';

const EN_WORDS = new Set([
  'the', 'you', 'your', 'of', 'and', 'level', 'casting', 'range', 'duration', 'proficiency', 'rest', 'action', 'feet',
  'with', 'can', 'is', 'that', 'this', 'for', 'on', 'creature', 'damage', 'spell', 'when', 'each', 'it', 'a', 'an',
  'or', 'to', 'within', 'bonus', 'until', 'gain', 'have', 'which', 'are', 'its',
]);
const DE_WORDS = new Set([
  'der', 'die', 'das', 'und', 'du', 'dein', 'deine', 'deinen', 'deinem', 'deiner', 'stufe', 'zeitaufwand',
  'reichweite', 'wirkungsdauer', 'übung', 'rast', 'aktion', 'meter', 'metern', 'ein', 'eine', 'einen', 'einer',
  'dich', 'dir', 'mit', 'von', 'zu', 'ist', 'nicht', 'auf', 'bei', 'den', 'dem', 'des', 'sich', 'kannst', 'wenn',
  'oder', 'kreatur', 'schaden', 'zauber', 'bis', 'jede', 'jeden', 'erhältst', 'hast', 'wird', 'sie', 'aus', 'nach',
]);

/**
 * Sprache nach Kennwörtern (en: „the“, „you“, „Level“, „Casting Time“ …; de: „der“, „die“, „und“, „Stufe“,
 * „Zeitaufwand“, Umlaute/ß). Gleichstand oder zu wenig Text: 'de' mit `sure: 'unsure'`.
 */
export function detectLanguage(text: string): { lang: PasteLang; sure: Confidence } {
  let en = 0;
  let de = 0;
  for (const word of text.toLowerCase().split(/[^\p{L}]+/u)) {
    if (!word) continue;
    if (EN_WORDS.has(word)) en++;
    if (DE_WORDS.has(word)) de++;
    if (/[äöüß]/u.test(word)) de += 2;
  }
  const total = en + de;
  if (total < 3) return { lang: en > de ? 'en' : 'de', sure: 'unsure' };
  const lang: PasteLang = en > de ? 'en' : 'de';
  const lead = Math.abs(en - de) / total;
  return { lang, sure: lead >= 0.3 ? 'sure' : 'unsure' };
}

function treeHasText(node: PasteHtmlNode): boolean {
  if (node.t === 'text') return node.text.replace(/[\s ​﻿]+/g, '') !== '';
  return node.children.some(treeHasText);
}

/** Hat die Gliederung aus dem HTML eigene Struktur (Überschrift, Liste, Tabelle, fett/kursiv)? */
function hasStructure(blocks: readonly PasteBlock[]): boolean {
  return blocks.some((b) => b.type !== 'p' || b.c.some((x) => x.b || x.i));
}

const lineCount = (text: string): number => text.split(/\r\n?|\n/).filter((l) => l.trim() !== '').length;

/**
 * Mit HTML-Baum gilt das HTML – außer es ist nur Klartext darin: alles in `<pre>`, oder ein einziger Absatz ohne jede
 * Struktur, während der Klartext viele Zeilen hat. Dann der Klartext-Weg (PDF-Heilung, Spalten-Tabellen, Überschriften).
 */
export function pasteParse(html: PasteHtmlNode | null, text: string): PasteDoc {
  if (html !== null && treeHasText(html)) {
    const { blocks, hints } = htmlToBlocks(html);
    const preOnly = htmlIsPreOnly(html);
    const flat = !hasStructure(blocks) && blocks.length <= 1 && lineCount(text) >= 3;
    if (preOnly || flat) return pasteParse(null, text.trim() !== '' ? text : htmlRawText(html));
    const { lang, sure } = detectLanguage(htmlPlainText(html));
    if (sure === 'unsure' && blocks.length) hints.push(langHint(lang));
    return { source: 'html', lang, langSure: sure, blocks, hints };
  }
  const { lang, sure } = detectLanguage(text);
  const healed = healPdfLines(text, lang);
  const parsed = plainToBlocks(healed.lines, lang);
  const hints = [...healed.hints, ...parsed.hints];
  if (sure === 'unsure' && parsed.blocks.length) hints.push(langHint(lang));
  return { source: 'text', lang, langSure: sure, blocks: parsed.blocks, hints };
}

/**
 * Eingefügter Inhalt der Zwischenablage, bereinigt wie beim Großimport (htmlClipContent): Strg+A auf einer Regel-Seite
 * bringt kein Kopfmenü, keine Brotkrumen, kein „Previous/Next“ und keine Fußzeile mit. Fiel etwas weg, gilt als
 * Klartext der des bereinigten Baums (sonst stünde das Menü dort noch). Ohne HTML: unverändert.
 */
export function clipContent(html: PasteHtmlNode | null, text: string): { html: PasteHtmlNode | null; text: string } {
  if (html === null || !treeHasText(html)) return { html, text };
  const clean = htmlClipContent(html);
  const raw = htmlRawText(clean);
  if (raw.replace(/\s+/g, '') === htmlRawText(html).replace(/\s+/g, '')) return { html: clean, text };
  return { html: clean, text: raw.replace(/\n{3,}/g, '\n\n').trim() };
}

/** Eingefügter Inhalt (Fenster „Aus Text übernehmen“) → Gliederung, mit der Bereinigung von clipContent. */
export function pasteParseClip(html: PasteHtmlNode | null, text: string): PasteDoc {
  const c = clipContent(html, text);
  return pasteParse(c.html, c.text);
}

/**
 * Markdown-Datei (Großimport, Obsidian-Ordner) → PasteDoc mit `source: 'markdown'`, dazu der Vorspann (Zweitnamen,
 * Schlagwörter). Gleiche Gliederung wie der HTML-Weg; pasteEntries & Co. laufen unverändert.
 */
export function pasteParseMarkdown(md: string): { doc: PasteDoc; meta: MarkdownMeta } {
  const { blocks, hints, meta } = markdownToBlocks(md);
  const { lang, sure } = detectLanguage(markdownPlainText(blocks));
  if (sure === 'unsure' && blocks.length) hints.push(langHint(lang));
  return { doc: { source: 'markdown', lang, langSure: sure, blocks, hints }, meta };
}

function langHint(lang: PasteLang): PasteDoc['hints'][number] {
  return {
    code: 'lang-unsure',
    text: `Sprache nicht eindeutig – ${lang === 'en' ? 'Englisch' : 'Deutsch'} angenommen.`,
  };
}

// ---------------------------------------------------------------- Hinweis beim Einfügen

function firstText(b: PasteBlock): string {
  if (b.type === 'h' || b.type === 'p') return b.c.map((x) => x.text).join('');
  return '';
}

const SPELL_LABELS: readonly string[] = HEADER_LABELS.spell;

/** So viele Zeichen Klartext prüft der Hinweis beim Einfügen höchstens. */
const LOOK_LIMIT = 20000;

/**
 * Für den Hinweis beim Einfügen in eine leere neue Seite: sieht der Text nach einem Regel-Eintrag aus (Titel + mehrere
 * Überschriften, Stufen-Überschriften, Zauber-Kopfzeilen, ≥ 600 Zeichen)? Nur ein Hinweis – das Einfügen geschieht
 * trotzdem ganz normal.
 */
export function looksStructured(html: PasteHtmlNode | null, text: string): boolean {
  const c = clipContent(html, text);
  const plain = c.html !== null && treeHasText(c.html) ? htmlPlainText(c.html) : c.text;
  if (plain.replace(/\s+/g, ' ').trim().length < 600) return false;
  // Für einen Hinweis reicht der Anfang: so friert das Einfügen eines ganzen Kapitels nicht ein.
  const doc = pasteParse(c.html, c.text.length > LOOK_LIMIT ? c.text.slice(0, LOOK_LIMIT) : c.text);
  const texts = doc.blocks.map(firstText);
  const levelHeads = texts.filter((t) => featureHeading(t) !== null).length;
  if (levelHeads >= 2) return true;
  const spellLines = texts.filter(isSpellLevelLine).length;
  const spellHeaders = texts.filter((t) => {
    const label = /^([^:]{1,30}):/.exec(t)?.[1]?.trim().toLowerCase();
    return label !== undefined && SPELL_LABELS.includes(label);
  }).length;
  if (spellLines >= 1 && spellHeaders >= 2) return true;
  const first = doc.blocks[0];
  const headings = doc.blocks.filter((b) => b.type === 'h').length;
  return first !== undefined && first.type === 'h' && headings - 1 >= 3;
}
