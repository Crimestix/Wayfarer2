/**
 * Einfüge-Import, Aufteilen in Einträge und Erkennen der Art (KERN-A). Vertrag: docs/einfuege-import.md § 2.
 *
 * Ein Eintrag beginnt an der obersten Überschriftsebene, die mehrfach vorkommt (oder an der einzigen), bei Zaubern
 * zusätzlich an jeder Überschrift/fetten Zeile, der eine Grad-Zeile folgt („Level 2 Abjuration (…)“,
 * „Evocation Cantrip“, „Bannmagie des 2. Grades“, „Zaubertrick der Hervorrufung“). Text vor dem ersten Titel wird ein
 * Eintrag `page` mit Hinweis `loose-text`. Die Art folgt aus Mustern (siehe Vertrag § 2.2), sonst `page`/unsicher.
 *
 * Nichts geht verloren: `blocks` enthält immer alles nach der Titelzeile; `intro` und `parts` sind nur eine Sicht
 * darauf (zusammen wieder alles, nur Namen der Teile stehen in `name`).
 */
import { detectLanguage } from './pasteParse';
import {
  featureHeading, featureLevelLine, HEADER_LABELS, isBookLine, isCategoryLine, isItemTypeLine, isKindLine, isKnownLabel, isSpellLevelLine, plainLead, sentenceLevel,
} from './pastePlain';
import type {
  Confidence, PasteBlock, PasteDoc, PasteEntry, PasteHint, PasteInline, PasteKind, PasteLang, PastePart,
} from './pasteTypes';

// ---------------------------------------------------------------- Text der Bausteine

function inlineText(c: readonly PasteInline[]): string {
  return c.map((x) => x.text).join('').replace(/\s+/g, ' ').trim();
}

function blockText(b: PasteBlock): string {
  switch (b.type) {
    case 'h':
    case 'p':
      return inlineText(b.c);
    case 'ul':
    case 'ol':
      return b.items.map((item) => item.map(blockText).join(' ')).join(' ');
    case 'table': {
      const rows = [...(b.head ? [b.head] : []), ...b.rows];
      return [b.caption ?? '', ...rows.map((r) => r.map(inlineText).join(' '))].join(' ').trim();
    }
  }
}

/** Kurze Zeile ohne Satzende (Titel-tauglich). */
function titleLike(text: string): boolean {
  return text.length > 0 && text.length <= 60 && !/[.,;:!?]$/.test(text);
}

/** Etikett einer Kopfzeile: fetter Anfang mit „:“ oder schlicht „Etikett: …“. */
function headerLabelOf(b: PasteBlock): string | null {
  if (b.type !== 'p') return null;
  const first = b.c[0];
  if (first?.b) {
    const t = first.text.trim();
    if (t.endsWith(':')) return t.slice(0, -1).trim().toLowerCase();
    const second = b.c[1];
    if (second && /^\s*:/.test(second.text)) return t.toLowerCase();
  }
  const m = /^([^:]{1,40}):\s/.exec(inlineText(b.c));
  return m?.[1] ? m[1].trim().toLowerCase() : null;
}

function countLabels(blocks: readonly PasteBlock[], labels: readonly string[]): number {
  const seen = new Set<string>();
  for (const b of blocks) {
    const label = headerLabelOf(b);
    if (label && labels.includes(label)) seen.add(label);
  }
  return seen.size;
}

/** Die ersten Absätze (für Grad-, Art- und Unterklassen-Zeilen). */
function leadTexts(blocks: readonly PasteBlock[], n = 3): string[] {
  const src = sourceBlockIndex(blocks);
  return blocks.slice(0, n + 2).filter((b, i) => b.type === 'p' && i !== src).slice(0, n).map((b) => blockText(b));
}

// ---------------------------------------------------------------- Quellenzeile

/**
 * Index der Quellenzeile direkt unter dem Titel („Player’s Handbook“), sonst -1: ein Absatz aus der `hgroup` von
 * D&D Beyond bzw. unter einem Titel im Klartext (`source`) oder – ohne Attribute – eine kurze Zeile ohne
 * Satzzeichen mit einem Buch-Wort als erster Baustein. Nie eine Art-Zeile („Wondrous Item (Book), Rare“,
 * „General Feat“, „Bard Subclass“). Sie bleibt immer im Text oder wird ein Wert „Quelle“ – nie verloren.
 */
export function sourceBlockIndex(blocks: readonly PasteBlock[]): number {
  const first = blocks[0];
  if (!first || first.type !== 'p') return -1;
  const text = blockText(first);
  if (isKindLine(text) || subclassLine(text) !== null) return -1;
  return first.source || isBookLine(text) ? 0 : -1;
}

// ---------------------------------------------------------------- Unterklasse: Elternname

const DE_CLASSES = [
  'Barbar', 'Barde', 'Druide', 'Hexenmeister', 'Kämpfer', 'Kleriker', 'Magier', 'Mönch', 'Paladin', 'Schurke',
  'Waldläufer', 'Zauberer',
];

/** „Barbaren“ → „Barbar“, „Druiden“ → „Druide“, „Magiers“ → „Magier“; Unbekanntes: Genitiv-Endung vorsichtig ab. */
function deNominative(word: string): string {
  const w = word.trim();
  const candidates = [w, w.replace(/s$/u, ''), w.replace(/es$/u, ''), w.replace(/en$/u, ''), w.replace(/n$/u, '')];
  const known = candidates.find((c) => DE_CLASSES.some((k) => k.toLowerCase() === c.toLowerCase()));
  if (known) return DE_CLASSES.find((k) => k.toLowerCase() === known.toLowerCase()) ?? known;
  if (/[^s]s$/u.test(w)) return w.slice(0, -1);
  return w;
}

/** Gedruckte Unterklassen-Zeile → Name der Klasse, sonst null. */
function subclassLine(text: string): string | null {
  const t = text.trim().replace(/\s*\([^)]*\)\s*$/u, '').replace(/[.:]$/u, '').trim();
  if (t.length > 60) return null;
  let m = /^(.+?)\s+subclass$/iu.exec(t);
  if (m?.[1]) return m[1].trim();
  m = /^subclass\s+(?:of|for)\s+(?:the\s+)?(.+)$/iu.exec(t);
  if (m?.[1]) return m[1].trim();
  m = /^(.+?)-unterklasse$/iu.exec(t);
  if (m?.[1]) return deNominative(m[1]);
  m = /^unterklasse\s+(?:des|der|für\s+(?:den|die)?)\s*(.+)$/iu.exec(t);
  if (m?.[1]) return deNominative(m[1]);
  return null;
}

/** Überschrift über einer Liste von Unterklassen: „Fighter Subclasses“, „Kämpfer-Unterklassen“, „Unterklassen des Kämpfers“. */
export function subclassListName(text: string): string | null {
  const t = text.trim().replace(/[.:]$/u, '').trim();
  if (t.length > 60) return null;
  let m = /^(.+?)\s+subclasses$/iu.exec(t);
  if (m?.[1]) return m[1].trim();
  m = /^(.+?)-unterklassen$/iu.exec(t);
  if (m?.[1]) return deNominative(m[1]);
  m = /^unterklassen\s+(?:des|der)\s+(.+)$/iu.exec(t);
  if (m?.[1]) return deNominative(m[1]);
  return null;
}

/**
 * „Fighter Class Details“ → „Fighter“ (Titel der Klassenseite bei D&D Beyond); bei einer Klasse auch „Fighter Class
 * Features“ (Auswahl erst ab den Merkmalen) → „Fighter“.
 */
function cleanTitle(title: string, kind?: PasteKind): string {
  const t = title.replace(/\s+/g, ' ').trim();
  const m = /^(.+?)\s+class details$/iu.exec(t) ?? (kind === 'class' ? /^(.+?)\s+class features$/iu.exec(t) : null);
  return m?.[1] ? m[1].trim() : t;
}

/** Klassen mit den Formen, die im Text vorkommen (Plural, Genitiv); Name = Grundform wie gedruckt. */
const CLASS_FORMS: [string, RegExp][] = [
  ...['Artificer', 'Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard']
    .map((n): [string, RegExp] => [n, new RegExp(`(?<![\\p{L}])${n}(?:s|[’']s)?(?![\\p{L}])`, 'gu')]),
  ...DE_CLASSES.map((n): [string, RegExp] => [n, new RegExp(`(?<![\\p{L}])${n}(?:s|n|en|e|es)?(?![\\p{L}])`, 'gu')]),
];

/** Eindeutig Häufigster unter den gezählten Namen, sonst null. */
function uniqueBest(counts: ReadonlyMap<string, number>): string | null {
  const sorted = [...counts.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const [best, next] = sorted;
  return best && (!next || next[1] < best[1]) ? best[0] : null;
}

/**
 * Häufigster Klassenname im Text (nur wenn eindeutig), sonst null. Ein Name, der in beiden Sprachen gleich lautet
 * („Paladin“), zählt nur einmal – je Name gilt das Höchste seiner Muster.
 */
export function classFromText(texts: readonly string[], anyCase = false): string | null {
  const all = texts.join(' ');
  const counts = new Map<string, number>();
  for (const [name, re] of anyCase ? CLASS_FORMS_ANY_CASE : CLASS_FORMS) counts.set(name, Math.max(counts.get(name) ?? 0, (all.match(re) ?? []).length));
  return uniqueBest(counts);
}

const CLASS_FORMS_ANY_CASE: [string, RegExp][] = CLASS_FORMS.map(([n, re]) => [n, new RegExp(re.source, 'giu')]);

/** Titelwort einer Unterklasse → Klasse („… Domain“ → Cleric, „Circle of …“ → Druid …), sonst null. */
const TITLE_WORD_CLASS: [RegExp, string][] = [
  [/\bdomain$|^domain of\b/iu, 'Cleric'], [/^circle of\b/iu, 'Druid'], [/^college of\b/iu, 'Bard'], [/^oath of\b/iu, 'Paladin'],
  [/^path of\b/iu, 'Barbarian'], [/^way of\b/iu, 'Monk'], [/^school of\b/iu, 'Wizard'],
  [/-domäne$|^domäne\b/iu, 'Kleriker'], [/^zirkel\b/iu, 'Druide'], [/^kolleg\b/iu, 'Barde'], [/^eid\b/iu, 'Paladin'],
  [/^pfad\b/iu, 'Barbar'], [/^weg\b/iu, 'Mönch'], [/^schule\b/iu, 'Magier'],
];

function classFromTitleWord(title: string): string | null {
  const t = title.trim();
  return TITLE_WORD_CLASS.find(([re]) => re.test(t))?.[1] ?? null;
}

/** Klassennamen als Pattern-Teil (Grundform, ohne Endungen). */
const CLASS_NAMES = [...new Set(CLASS_FORMS.map(([n]) => n))];

/**
 * Starkes Zeichen für die Klasse einer Unterklasse: „Fighter Level“ (Tabellenkopf, „your Rogue level“), „Stufe als
 * Kämpfer“, „Kämpferstufe“, „Stufe des Kämpfers“. Der eindeutig häufigste Name, sonst null.
 */
export function classFromLevelMention(texts: readonly string[]): string | null {
  const all = texts.join(' ');
  const counts = new Map<string, number>();
  for (const name of CLASS_NAMES) {
    const forms = `${name}(?:s|[’']s|n|en|e|es)?`;
    const res = [
      new RegExp(`(?<![\\p{L}])${name}\\s+levels?(?![\\p{L}])`, 'giu'),
      new RegExp(`(?<![\\p{L}])stufen?\\s+(?:als|des|der|eines|einer)\\s+${forms}(?![\\p{L}])`, 'giu'),
      new RegExp(`(?<![\\p{L}])${name}(?:en|n)?stufen?(?![\\p{L}])`, 'giu'),
    ];
    counts.set(name, res.reduce((n, re) => n + (all.match(re) ?? []).length, 0));
  }
  return uniqueBest(counts);
}

/** Sätze, die nur eine Zauberliste nennen („… from the Wizard spell list“), sagen nichts über die eigene Klasse. */
function withoutSpellListSentences(text: string): string {
  return text.split(/(?<=[.!?])\s+/u).filter((x) => !/spell\s+lists?|zauberlisten?/iu.test(x)).join(' ');
}

const SUBCLASS_TITLE = /^(?:path|circle|college|oath|domain|way|order|school|pact|archetype|pfad|zirkel|kolleg|eid|domäne|weg|orden|schule|pakt)\s+(?:of|des|der|vom|von)\b|\bdomain$|-domäne$/iu;

// ---------------------------------------------------------------- Teile

interface Split {
  intro: PasteBlock[];
  parts: PastePart[];
}

/** Absatz, der mit „Level n: Name“ beginnt (PDF ohne Überschriften) → Name, Stufe und Rest-Absatz. */
function levelLeadOf(b: PasteBlock): { level: number; name: string; rest: PasteBlock | null } | null {
  if (b.type !== 'p') return null;
  const text = inlineText(b.c);
  const m = /^((?:level|stufe)\s+\d{1,2}\s*:|\d{1,2}\.\s*stufe\s*:)\s*(.+)$/iu.exec(text);
  if (!m || !m[1] || !m[2]) return null;
  const level = Number(/\d{1,2}/.exec(m[1])?.[0]);
  const body = m[2];
  // Ein Merkmal heißt groß („Level 3: Glass Eye“); „Level 5: so nennen die Leute …“ ist ein Satz.
  if (!/^[\p{Lu}\d]/u.test(body)) return null;
  const dot = /^([^.]{1,60})\.\s+(\S.*)$/u.exec(body);
  if (dot?.[1] && dot[2]) return { level, name: dot[1].trim(), rest: { type: 'p', c: [{ text: dot[2] }] } };
  return { level, name: body.replace(/[.:]$/, '').trim(), rest: null };
}

/**
 * Stufe eines Teils aus seinem Anfang wie in den Büchern der Regeln 2014: Zeile „6th-level … feature“ oder der erste
 * Satz („At 6th level, …“, „Ab der 6. Stufe …“). null = keine.
 */
function partSentenceLevel(blocks: readonly PasteBlock[]): number | null {
  const first = blocks.find((b) => b.type === 'p');
  if (!first) return null;
  const line = featureLevelLine(blockText(first));
  if (line !== null) return line;
  return sentenceLevel(blockText(first));
}

/**
 * Teile an Überschriften. `sentences`: gibt es keine Stufen-Überschrift („Level n:“), liest jeder Teil seine Stufe
 * aus dem Anfang (Regeln 2014, siehe partSentenceLevel) – nur für Unterklassen.
 */
function splitByHeadings(blocks: readonly PasteBlock[], sentences = false): Split {
  const heads = blocks.map((b, i) => ({ b, i })).filter((x): x is { b: Extract<PasteBlock, { type: 'h' }>; i: number } => x.b.type === 'h');
  const leveled = heads.filter((h) => featureHeading(inlineText(h.b.c)) !== null);
  let starts: number[];
  if (leveled.length) {
    const first = leveled[0];
    const partLevel = first?.b.level ?? 3;
    // Teile beginnen an Stufen-Überschriften und an Überschriften derselben Ebene. Eine höhere Überschrift mitten
    // in den Teilen (Kasten „Embracing …“ als H3 zwischen H4-Merkmalen) bleibt Text des Teils davor; erst nach dem
    // letzten Merkmal wird sie ein eigener Teil (nichts hängt fälschlich am letzten Merkmal).
    const lastFeature = leveled[leveled.length - 1]?.i ?? 0;
    starts = heads
      .filter((h) => h.i >= (first?.i ?? 0)
        && (h.b.level === partLevel || featureHeading(inlineText(h.b.c)) !== null || (h.b.level < partLevel && h.i > lastFeature)))
      .map((h) => h.i);
  } else if (heads.length) {
    const top = Math.min(...heads.map((h) => h.b.level));
    starts = heads.filter((h) => h.b.level === top).map((h) => h.i);
  } else {
    // Ohne Überschriften: Absätze „Level n: Name …“.
    const leads = blocks.map((b, i) => ({ l: levelLeadOf(b), i })).filter((x) => x.l !== null);
    if (!leads.length) return { intro: [...blocks], parts: [] };
    const intro = blocks.slice(0, leads[0]?.i ?? 0);
    const parts = leads.map((x, k) => {
      const end = leads[k + 1]?.i ?? blocks.length;
      const l = x.l;
      const rest = l?.rest ? [l.rest] : [];
      return { name: l?.name ?? '', level: l?.level ?? null, style: 'lead' as const, blocks: [...rest, ...blocks.slice(x.i + 1, end)] };
    });
    return { intro, parts };
  }
  const intro = blocks.slice(0, starts[0] ?? blocks.length);
  const fromSentence = sentences && !leveled.length;
  const parts = starts.map((s, k) => {
    const h = blocks[s];
    const text = h && h.type === 'h' ? inlineText(h.c) : '';
    const fh = featureHeading(text);
    const body = blocks.slice(s + 1, starts[k + 1] ?? blocks.length);
    return {
      name: fh ? fh.name : text.replace(/[.:]$/, '').trim(),
      level: fh ? fh.level : fromSentence ? partSentenceLevel(body) : null,
      style: 'heading' as const,
      blocks: body,
    };
  });
  return { intro, parts };
}

/** Fetter Anfang eines Absatzes, der auf „.“ oder „:“ endet → Name und Rest-Absatz. */
function boldLeadOf(b: PasteBlock): { name: string; rest: PasteBlock | null } | null {
  if (b.type !== 'p') return null;
  const first = b.c[0];
  if (!first?.b) return null;
  let name = first.text.trim();
  let rest = b.c.slice(1).map((x) => ({ ...x }));
  if (/[.:]$/.test(name)) name = name.slice(0, -1).trim();
  else {
    const second = rest[0];
    if (!second || !/^\s*[.:]/.test(second.text)) return null;
    second.text = second.text.replace(/^\s*[.:]/, '');
  }
  if (!name || name.length > 60 || isKnownLabel(name)) return null;
  const head = rest[0];
  if (head) head.text = head.text.replace(/^\s+/, '');
  rest = rest.filter((x) => x.text !== '');
  return { name, rest: rest.length ? { type: 'p', c: rest } : null };
}

function plainLeadOf(b: PasteBlock): { name: string; rest: PasteBlock | null } | null {
  if (b.type !== 'p' || b.c.some((x) => x.b)) return null;
  const lead = plainLead(inlineText(b.c));
  return lead ? { name: lead.name, rest: { type: 'p', c: [{ text: lead.rest }] } } : null;
}

function splitByLeads(blocks: readonly PasteBlock[]): Split {
  let leads = blocks.map((b, i) => ({ l: boldLeadOf(b), i })).filter((x) => x.l !== null);
  if (!leads.length) {
    const plain = blocks.map((b, i) => ({ l: plainLeadOf(b), i })).filter((x) => x.l !== null);
    if (plain.length >= 2) leads = plain;
  }
  if (!leads.length) return { intro: [...blocks], parts: [] };
  const intro = blocks.slice(0, leads[0]?.i ?? 0);
  const parts = leads.map((x, k) => {
    const end = leads[k + 1]?.i ?? blocks.length;
    const rest = x.l?.rest ? [x.l.rest] : [];
    return { name: x.l?.name ?? '', level: null, style: 'lead' as const, blocks: [...rest, ...blocks.slice(x.i + 1, end)] };
  });
  return { intro, parts };
}

function splitFor(kind: PasteKind, blocks: readonly PasteBlock[]): Split {
  if (kind === 'class' || kind === 'subclass') return splitByHeadings(blocks, kind === 'subclass');
  if (kind === 'species' || kind === 'feat') return splitByLeads(blocks);
  return { intro: [...blocks], parts: [] };
}

function parentFor(kind: PasteKind, blocks: readonly PasteBlock[]): string | null {
  if (kind !== 'subclass') return null;
  for (const t of leadTexts(blocks)) {
    const parent = subclassLine(t);
    if (parent) return parent;
  }
  return null;
}

const FROM_TEXT_HINT: PasteHint = { code: 'field-unsure', text: 'Klasse aus dem Text geschlossen – Ziel bitte prüfen.' };

/**
 * Stufen der Merkmale nur aus dem ersten Satz bzw. der Zeile „Nth-level … feature“ gelesen – keine Überschriften oder
 * Absätze „Level n:“ (so drucken die Bücher der Regeln 2014, auch wenn das erste Merkmal erst auf Stufe 3 liegt).
 */
function levelsFromSentences(blocks: readonly PasteBlock[]): boolean {
  return minPartLevel(blocks) === null && splitByHeadings(blocks, true).parts.some((p) => p.level !== null);
}

/** Aufbau der Regeln 2014: Merkmale auf Stufe 1/2 (Stufen-Überschrift oder Satz) oder Stufen nur im Satz. */
function olderLayout(blocks: readonly PasteBlock[]): boolean {
  return levelsFromSentences(blocks) || splitByHeadings(blocks, true).parts.some((p) => p.level !== null && p.level < 3);
}

/**
 * Klasse einer Unterklasse, in dieser Reihenfolge: gedruckte Zeile („Bard Subclass“) im Eintrag; Zusammenhang des
 * Einfügens (Überschrift „X Subclasses“ davor, ganze Klassenseite im selben Text); sonst der häufigste Klassenname
 * im Text (erst in der Einleitung, dann im ganzen Eintrag) – dann mit Hinweis. null = nicht bestimmbar.
 */
function subclassParent(kind: PasteKind, blocks: readonly PasteBlock[], listParent: string | undefined, title = ''): { name: string | null; hint: PasteHint | null } {
  if (kind !== 'subclass') return { name: null, hint: null };
  const printed = parentFor(kind, blocks);
  if (printed) return { name: printed, hint: null };
  if (listParent) return { name: listParent, hint: null };
  const all = blocks.map(blockText);
  const intro = splitByHeadings(blocks).intro;
  const src = sourceBlockIndex(blocks);
  const guess = classFromLevelMention(all)
    ?? classFromText(intro.filter((_b, i) => i !== src).map(blockText).map(withoutSpellListSentences))
    ?? classFromText(all.map(withoutSpellListSentences))
    // Nur im Aufbau der Regeln 2014 (Merkmale auf Stufe 1/2 oder Stufen nur im Satz): dort steht die Klasse klein („a warlock spell“, „your
    // cleric level“); zuletzt das Titelwort („… Domain“ → Cleric).
    ?? (olderLayout(blocks) ? classFromText(all.map(withoutSpellListSentences), true) ?? classFromTitleWord(title) : null);
  return guess ? { name: guess, hint: FROM_TEXT_HINT } : { name: null, hint: null };
}

// ---------------------------------------------------------------- Art erkennen

const FEAT_LINE = /^(?:origin|general|fighting style|epic boon)\s+feat\b|^(?:herkunftstalent|allgemeines talent|kampfstil-talent|epische gabe)\b/iu;
const CLASS_TABLE_HEAD = /class features|klassenmerkmale/iu;

/**
 * Kleinste gedruckte Stufe der Merkmale („Level n:“ als Überschrift; ohne Überschriften auch als Absatzanfang – wie
 * splitByHeadings, damit ein einzelner Satz „Level 5: …“ mitten im Text nicht zählt).
 */
function minPartLevel(blocks: readonly PasteBlock[]): number | null {
  const levels = splitByHeadings(blocks).parts.map((p) => p.level).filter((l): l is number => l !== null);
  return levels.length ? Math.min(...levels) : null;
}

function hasClassMarks(title: string, blocks: readonly PasteBlock[]): boolean {
  for (const b of blocks) {
    if (b.type === 'h' || b.type === 'p') {
      const t = blockText(b);
      if (/^core\s+.+\s+traits$/iu.test(t) || /^grundmerkmale\b/iu.test(t)) return true;
      if (/^(?:hit point die|trefferpunktwürfel)\b/iu.test(t)) return true;
    }
    if (b.type === 'table') {
      const cells = [...(b.head ?? []), ...b.rows.map((r) => r[0] ?? [])].map(inlineText);
      if (cells.some((c) => /^(?:hit point die|trefferpunktwürfel)$/iu.test(c))) return true;
      if ((b.head ?? []).some((c) => CLASS_TABLE_HEAD.test(inlineText(c)))) return true;
      if (b.caption && /^core\s+.+\s+traits$/iu.test(b.caption)) return true;
    }
  }
  return /^core\s+.+\s+traits$/iu.test(title);
}

const OLD_CLASS_MARK = /^(?:hit dice|hit points at 1st level|trefferwürfel|trefferpunkte auf der 1\. stufe)\b/iu;

/** Unterklasse im Aufbau der Regeln 2014 (Stufen nur im Satz)? Siehe detectKind. */
function looksLikeOldSubclass(title: string, blocks: readonly PasteBlock[]): boolean {
  const levels = splitByHeadings(blocks, true).parts.map((p) => p.level).filter((l): l is number => l !== null);
  if (levels.length < 2 || new Set(levels).size > 7) return false;
  if (CLASS_NAMES.some((n) => n.toLowerCase() === title.trim().toLowerCase())) return false;
  return !blocks.some((b) => (b.type === 'p' || b.type === 'h') && OLD_CLASS_MARK.test(blockText(b)));
}

interface Detected {
  kind: PasteKind;
  sure: Confidence;
  hint: PasteHint | null;
}

const KIND_UNSURE: PasteHint = { code: 'kind-unsure', text: 'Art nicht sicher erkannt – bitte prüfen.' };
const KIND_WEAK: PasteHint = { code: 'kind-unsure', text: 'Sieht teilweise nach einem Regeltext aus – Art bitte prüfen.' };

function detectKind(title: string, blocks: readonly PasteBlock[], listParent?: string, head?: PasteBlock): Detected {
  const first = leadTexts(blocks);
  const spellLine = first.some(isSpellLevelLine);
  const spellHeaders = countLabels(blocks.slice(0, 10), HEADER_LABELS.spell);
  if (spellLine && spellHeaders >= 2) return { kind: 'spell', sure: 'sure', hint: null };
  if (spellLine || spellHeaders >= 3) return { kind: 'spell', sure: 'unsure', hint: KIND_UNSURE };

  if (first.some((t) => subclassLine(t) !== null)) return { kind: 'subclass', sure: 'sure', hint: null };
  const minLevel = minPartLevel(blocks);
  // Titel wie „Circle of …“/„… Domain“ mit Merkmalen „Level n:“ – ab Stufe 1 nur ohne Klassenkopf (Regeln 2014).
  if (SUBCLASS_TITLE.test(title) && minLevel !== null && (minLevel >= 2 || !hasClassMarks(title, blocks))) return { kind: 'subclass', sure: 'sure', hint: null };

  const classMarks = hasClassMarks(title, blocks);
  if (classMarks) return { kind: 'class', sure: 'sure', hint: null };
  // Kopf einer Unterklasse bei D&D Beyond (`hgroup.subitems-list-details-header`) mit Merkmalen: starkes Zeichen.
  if (head?.type === 'h' && head.sub && minLevel !== null) return { kind: 'subclass', sure: 'sure', hint: null };
  if (first.some((t) => FEAT_LINE.test(t))) return { kind: 'feat', sure: 'sure', hint: null };
  if (countLabels(blocks, HEADER_LABELS.background) >= 2) return { kind: 'background', sure: 'sure', hint: null };
  if (countLabels(blocks, HEADER_LABELS.species) >= 2) return { kind: 'species', sure: 'sure', hint: null };
  if (first.some(isItemTypeLine)) return { kind: 'item', sure: 'sure', hint: null };
  // Regeln 2014: keine Stufen-Überschriften, aber mindestens zwei Merkmale nennen ihre Stufe im ersten Satz („At 6th
  // level, …“) oder in der Zeile „6th-level … feature“. Nur mit einem weiteren Zeichen (Titel wie „… Domain“,
  // Quellenzeile, Klassenname im Text …) – ohne bleibt es eine Seite mit Hinweis: Abenteuer nennen Stufen genauso
  // („designed for characters at 1st level“). Eine ganze Klasse (Titel = Klassenname, „Hit Dice“) ist es nie.
  if (minLevel === null && looksLikeOldSubclass(title, blocks)) {
    const texts = blocks.map(blockText);
    const more = SUBCLASS_TITLE.test(title) || listParent !== undefined || (head?.type === 'h' && head.sub === true)
      || sourceBlockIndex(blocks) >= 0 || blocks.some((b) => b.type === 'p' && featureLevelLine(blockText(b)) !== null)
      || classFromLevelMention(texts) !== null || classFromText(texts) !== null;
    return more ? { kind: 'subclass', sure: 'sure', hint: null } : { kind: 'page', sure: 'unsure', hint: KIND_WEAK };
  }
  // Merkmale „Level n:“ erst ab Stufe 2 und kein Klassenkopf: Unterklasse, egal wie sie heißt („Battle Master“) –
  // sicher nur mit einem weiteren Zeichen (Quellenzeile, Klassenname im Text); sonst unsicher mit Hinweis – es kann
  // auch ein Ort mit Geschossen „Level 2: Keller“ sein.
  if (minLevel !== null && minLevel >= 2) {
    const texts = blocks.map(blockText);
    const more = sourceBlockIndex(blocks) >= 0 || classFromLevelMention(texts) !== null || classFromText(texts) !== null;
    return more ? { kind: 'subclass', sure: 'sure', hint: null } : { kind: 'subclass', sure: 'unsure', hint: KIND_UNSURE };
  }
  // Unter einer Überschrift „X Subclasses“ ist ein Eintrag mit Merkmalen eine Unterklasse.
  if (listParent && minLevel !== null) return { kind: 'subclass', sure: 'sure', hint: null };

  if (minLevel === 1) return { kind: 'class', sure: 'unsure', hint: KIND_UNSURE };
  const weak = minLevel !== null || spellHeaders >= 1
    || countLabels(blocks, HEADER_LABELS.background) + countLabels(blocks, HEADER_LABELS.species) >= 1;
  return weak ? { kind: 'page', sure: 'unsure', hint: KIND_WEAK } : { kind: 'page', sure: 'sure', hint: null };
}

// ---------------------------------------------------------------- Aufteilen

/** Titel aus dem ersten Satz (≤ 60 Zeichen, am Wort gekürzt). */
function titleFromText(text: string): string {
  const sentence = (/^(.+?[.!?])(?:\s|$)/u.exec(text)?.[1] ?? text).replace(/[.!?:;,]+$/u, '').trim();
  if (sentence.length <= 60) return sentence;
  const cut = sentence.slice(0, 60);
  const at = cut.lastIndexOf(' ');
  return `${(at > 20 ? cut.slice(0, at) : cut).replace(/[,;:]+$/u, '')} …`;
}

interface RawEntry {
  title: string;
  blocks: PasteBlock[];
  loose: boolean;
  /** Titelzeile (für das Zusammenlegen mit der Klasse davor). */
  head?: PasteBlock;
  /** Diese Überschrift ist „X Subclasses“: Name der Klasse. */
  list?: string;
  /** Klasse aus dem Zusammenhang (Liste davor, Klassenseite im selben Einfügen). */
  listParent?: string;
  /** Abschnitt eines Kapitels (Überschrift höher als der Eintrag davor): lose Seite. */
  section?: boolean;
}

/** Eine Überschrift „X Subclasses“ und die Ebene der Unterklassen-Titel danach. */
interface SubclassList {
  at: number;
  name: string;
  /** Ebene der Titel der Unterklassen. */
  level: number;
  /** Index nach dem letzten Baustein der Liste (nächste Überschrift höherer Ebene oder Ende). */
  end: number;
}

/**
 * Listen von Unterklassen (D&D Beyond: H2 „Fighter Subclasses“, danach je Unterklasse eine H2 in einer `hgroup`):
 * die Titel stehen auf der Ebene der Listen-Überschrift (sonst auf der höchsten Ebene danach). Tiefere Überschriften
 * (Merkmale „Level 3: …“, Kästen) beginnen keinen Eintrag.
 */
function subclassLists(blocks: readonly PasteBlock[]): SubclassList[] {
  const out: SubclassList[] = [];
  blocks.forEach((b, at) => {
    if (b.type !== 'h') return;
    const name = subclassListName(inlineText(b.c));
    if (!name) return;
    let end = blocks.length;
    for (let i = at + 1; i < blocks.length; i++) {
      const x = blocks[i];
      if (x?.type === 'h' && (x.level < b.level || subclassListName(inlineText(x.c)) !== null)) {
        end = i;
        break;
      }
    }
    const after = blocks.slice(at + 1, end).filter((x): x is Extract<PasteBlock, { type: 'h' }> => x.type === 'h' && featureHeading(inlineText(x.c)) === null);
    const level = after.some((x) => x.level === b.level) ? b.level : Math.min(...after.map((x) => x.level), 9);
    out.push({ at, name, level, end });
  });
  return out;
}

function entryStarts(blocks: readonly PasteBlock[], lists: readonly SubclassList[]): { starts: number[]; sections: Set<number> } {
  const starts = new Set<number>();
  const heads = blocks.map((b, i) => ({ b, i })).filter((x) => x.b.type === 'h');
  if (heads.length) {
    const top = Math.min(...heads.map((h) => (h.b.type === 'h' ? h.b.level : 9)));
    for (const h of heads) if (h.b.type === 'h' && h.b.level === top) starts.add(h.i);
  }
  // Zauber-Folgen: Überschrift oder kurze Zeile, der unmittelbar eine Grad-Zeile folgt.
  blocks.forEach((b, i) => {
    const next = blocks[i + 1];
    if (!next || next.type !== 'p' || !isSpellLevelLine(blockText(next))) return;
    if (b.type === 'h' || (b.type === 'p' && titleLike(blockText(b)) && !isSpellLevelLine(blockText(b)))) starts.add(i);
  });
  // Weitere Einträge mitten im Text (mehrere Abschnitte aneinander kopiert): eine Überschrift, der eine Art-Zeile
  // (Talent-Kategorie, Unterklasse, Gegenstand) folgt oder die gleich Kopfzeilen eines Hintergrunds/einer Spezies hat.
  blocks.forEach((b, i) => {
    if (b.type !== 'h' || starts.has(i)) return;
    const next = blocks[i + 1];
    const nextText = next && next.type === 'p' ? blockText(next) : '';
    const soon = blocks.slice(i + 1, i + 6);
    const end = soon.findIndex((x) => x.type === 'h');
    const own = end >= 0 ? soon.slice(0, end) : soon;
    if (
      (nextText && (isCategoryLine(nextText) || isItemTypeLine(nextText)))
      || countLabels(own, HEADER_LABELS.background) >= 2
      || countLabels(own, HEADER_LABELS.species) >= 2
    ) starts.add(i);
  });
  // Titel mit Quellenzeile darunter („Player’s Handbook“), dem Merkmale „Level n:“ folgen: eine weitere Unterklasse
  // (Klartext/PDF macht den ersten Titel zur H1, die nächsten zur H2 – sie sollen nicht im letzten Merkmal landen).
  blocks.forEach((b, i) => {
    if (b.type !== 'h' || starts.has(i) || featureHeading(inlineText(b.c)) !== null) return;
    if (sourceBlockIndex(blocks.slice(i + 1, i + 2)) !== 0) return;
    for (let k = i + 2; k < blocks.length; k++) {
      const x = blocks[k];
      if (x?.type !== 'h') continue;
      if (featureHeading(inlineText(x.c)) !== null) starts.add(i);
      if (featureHeading(inlineText(x.c)) !== null || x.level <= b.level) break;
    }
  });
  // Listen von Unterklassen: die Listen-Überschrift und jeder Titel einer Unterklasse beginnen einen Eintrag; darin
  // beginnt nichts Neues (H3-Kästen, Merkmale).
  for (const l of lists) {
    for (const k of [...starts]) if (k > l.at && k < l.end) starts.delete(k);
    starts.add(l.at);
    for (let i = l.at + 1; i < l.end; i++) {
      const x = blocks[i];
      if (x?.type === 'h' && x.level === l.level && featureHeading(inlineText(x.c)) === null) starts.add(i);
    }
  }
  const sorted = [...starts].sort((a, b) => a - b);
  const sections = sectionStarts(blocks, sorted, lists);
  return { starts: [...new Set([...sorted, ...sections])].sort((a, b) => a - b), sections };
}

/**
 * Abschnitte eines Kapitels: eine Überschrift, die höher steht als die Überschrift des Eintrags davor (H2 „Artifacts“
 * nach Gegenständen in H3), beginnt einen eigenen losen Eintrag – sonst landete sie samt Einleitung im letzten Eintrag.
 * Nach einem solchen Abschnitt beginnt auch jede Überschrift derselben Ebene einen. Nicht in Listen von Unterklassen
 * und nicht in den Merkmalen von Klassen und Unterklassen („Level n: …“).
 */
function sectionStarts(blocks: readonly PasteBlock[], starts: readonly number[], lists: readonly SubclassList[]): Set<number> {
  const out = new Set<number>();
  const startSet = new Set(starts);
  let level: number | null = null;
  let section = false;
  let features = false;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (startSet.has(i)) {
      level = b.type === 'h' ? b.level : null;
      section = false;
      features = false;
      continue;
    }
    if (b.type !== 'h') {
      if (levelLeadOf(b) !== null) features = true;
      continue;
    }
    if (featureHeading(inlineText(b.c)) !== null) {
      features = true;
      continue;
    }
    if (level === null || features || lists.some((l) => i > l.at && i < l.end)) continue;
    if (b.level < level || (section && b.level <= level)) {
      out.add(i);
      level = b.level;
      section = true;
    }
  }
  return out;
}

function rawEntries(blocks: readonly PasteBlock[]): RawEntry[] {
  const lists = subclassLists(blocks);
  const { starts, sections } = entryStarts(blocks, lists);
  const out: RawEntry[] = [];
  const firstStart = starts[0] ?? blocks.length;
  if (firstStart > 0) {
    const before = blocks.slice(0, firstStart);
    if (starts.length) {
      out.push({ title: titleFromText(blockText(before[0] ?? { type: 'p', c: [] })), blocks: [...before], loose: true });
    } else {
      // Ohne jede Überschrift: ein Eintrag, Titel = erste Zeile.
      const first = before[0];
      const text = first ? blockText(first) : '';
      if (first && first.type === 'p' && titleLike(text)) out.push({ title: text, blocks: before.slice(1), loose: false });
      else out.push({ title: titleFromText(text), blocks: [...before], loose: false });
    }
  }
  starts.forEach((s, k) => {
    const head = blocks[s];
    const raw: RawEntry = {
      title: head ? blockText(head) : '',
      blocks: blocks.slice(s + 1, starts[k + 1] ?? blocks.length),
      loose: false,
    };
    if (head) raw.head = head;
    if (sections.has(s)) raw.section = true;
    const list = lists.find((l) => l.at === s);
    if (list) raw.list = list.name;
    const inside = lists.find((l) => s > l.at && s < l.end);
    if (inside) raw.listParent = inside.name;
    out.push(raw);
  });
  return out;
}

/** Stelle des ersten Merkmals („Level n:“ als Überschrift oder Absatzanfang), sonst das Ende. */
function firstPartAt(blocks: readonly PasteBlock[]): number {
  const i = blocks.findIndex((b) => (b.type === 'h' && featureHeading(inlineText(b.c)) !== null) || levelLeadOf(b) !== null);
  return i >= 0 ? i : blocks.length;
}

/**
 * Ganze Klassenseite: die Überschrift „X Subclasses“ samt Einleitung gehört in den Text der Klasse (vor ihre
 * Merkmale, die Unterseiten werden) – sie ist kein eigener Eintrag. Die Unterklassen danach bleiben eigene Einträge
 * und kennen ihre Klasse.
 */
function foldLists(raws: readonly RawEntry[]): RawEntry[] {
  const out: RawEntry[] = [];
  let lastClass: { name: string; level: number } | null = null;
  const headLevel = (r: RawEntry): number => (r.head?.type === 'h' ? r.head.level : 1);
  for (const raw of raws) {
    const prev = out[out.length - 1];
    const prevIsClass = prev !== undefined && !prev.loose && !prev.list && !prev.listParent && detectKind(prev.title, prev.blocks).kind === 'class';
    if (raw.list && prev && prevIsClass && raw.head) {
      const at = firstPartAt(prev.blocks);
      prev.blocks = [...prev.blocks.slice(0, at), raw.head, ...raw.blocks, ...prev.blocks.slice(at)];
      lastClass = { name: cleanTitle(prev.title, 'class'), level: headLevel(prev) };
      continue;
    }
    // Die Klassenseite endet an einem Titel derselben oder höheren Ebene (nächste Klassenseite, anderes Kapitel).
    if (lastClass && !raw.listParent && raw.head?.type === 'h' && raw.head.level <= lastClass.level) lastClass = null;
    const copy: RawEntry = { ...raw };
    // Klassenkopf ohne Titel davor (Auswahl ab der Tabelle „Core … Traits“): gehört zur Klasse danach.
    if (prev?.loose && !copy.loose && !copy.list && hasClassMarks('', prev.blocks) && detectKind(copy.title, [...prev.blocks, ...copy.blocks]).kind === 'class') {
      copy.blocks = [...prev.blocks, ...copy.blocks];
      out.pop();
    }
    // Ganze Klassenseite im selben Einfügen: die Klasse gilt für die folgenden Einträge ohne eigene Liste.
    if (!copy.listParent && lastClass && !copy.loose && !copy.section) copy.listParent = lastClass.name;
    if (copy.list) lastClass = null;
    out.push(copy);
  }
  return out;
}

const LOOSE_HINT: PasteHint = {
  code: 'loose-text',
  text: 'Text vor dem ersten Titel – als eigene Seite erkannt. Beim nächsten Eintrag „Mit vorherigem zusammenlegen“ wählen, dann steht er dort vorn; Titel und Art des nächsten bleiben.',
};

function entryText(title: string, blocks: readonly PasteBlock[]): string {
  return [title, ...blocks.map(blockText)].join(' ');
}

function langOf(title: string, blocks: readonly PasteBlock[], doc: Pick<PasteDoc, 'lang' | 'langSure'>): { lang: PasteLang; hint: PasteHint | null } {
  const own = detectLanguage(entryText(title, blocks));
  if (own.sure === 'sure') return { lang: own.lang, hint: null };
  if (doc.langSure === 'sure') return { lang: doc.lang, hint: null };
  return { lang: doc.lang, hint: { code: 'lang-unsure', text: `Sprache nicht eindeutig – ${doc.lang === 'en' ? 'Englisch' : 'Deutsch'} angenommen.` } };
}

function sameHint(a: PasteHint, b: PasteHint): boolean {
  return a.code === b.code && a.text === b.text && a.at === b.at;
}

function addHint(list: PasteHint[], h: PasteHint): void {
  if (!list.some((x) => sameHint(x, h))) list.push({ ...h });
}

const LIST_HINT: PasteHint = {
  code: 'loose-text',
  text: 'Überschrift einer Liste von Unterklassen mit Einleitung – als eigene Seite neben den Unterklassen erkannt. Nicht nötig? Häkchen entfernen.',
};

const SECTION_HINT: PasteHint = {
  code: 'section',
  text: 'Abschnitt des Kapitels (Überschrift über den Einträgen davor) – als eigene Seite erkannt. Gehört er doch zum Eintrag davor? „Mit vorherigem zusammenlegen“. Nicht nötig? Häkchen entfernen.',
};

const LIST_ONLY_HINT: PasteHint = {
  code: 'list-only',
  text: 'Nur eine Liste – für ganze Einträge das Buchkapitel oder die Einzelseiten einfügen.',
};

/** Spalte mit den Namen einer Liste („Spell“, „Name“, „Magic Item“ …). */
const LIST_NAME_COL = /^(?:spells?|cantrips?|zauber|zaubertricks?|name|names|items?|magic items?|gegenst(?:a|ä)nde?|magische[rn]? gegenst(?:a|ä)nde?)$/iu;
/** Weitere Spalten einer Zauber- oder Gegenstandsliste. */
const LIST_INFO_COL = /^(?:school|schule|level|grad|casting time|zeitaufwand|range|reichweite|duration|wirkungsdauer|components|komponenten|concentration|konzentration|ritual|classes|klassen|rarity|seltenheit|type|art|attunement|einstimmung|category|kategorie|source|quelle)$/iu;

/**
 * Besteht ein Eintrag fast nur (≥ 70 % des Texts) aus Tabellen, deren Köpfe nach einer Zauber- oder Gegenstandsliste
 * aussehen (Namensspalte und Grad, Schule, Seltenheit …, mindestens 5 Zeilen)? Dann steht dort nur die Liste, nicht die
 * Einträge selbst. Nur ein Hinweis; es wird nichts erfunden.
 */
export function isNameListOnly(blocks: readonly PasteBlock[]): boolean {
  let total = 0;
  let inTables = 0;
  let listTable = false;
  for (const b of blocks) {
    const len = blockText(b).length;
    total += len;
    if (b.type !== 'table') continue;
    inTables += len;
    const head = (b.head ?? b.rows[0] ?? []).map(inlineText);
    const rows = b.head ? b.rows.length : b.rows.length - 1;
    if (rows >= 5 && head.some((c) => LIST_NAME_COL.test(c)) && head.some((c) => LIST_INFO_COL.test(c))) listTable = true;
  }
  return listTable && total > 0 && inTables / total >= 0.7;
}

const OLDER_HINT: PasteHint = { code: 'older-rules', text: 'Ältere Unterklasse – Merkmale der Stufe 1/2 gelten ab 3.' };

/** Merkmale einer Unterklasse 2014, die es in den Regeln 2024 schon an der Klasse gibt (nur ein Hinweis). */
const DOUBLED: { re: RegExp; text: string }[] = [
  {
    re: /^(?:divine strike|potent spellcasting|göttlicher schlag|mächtiges zauberwirken)$/iu,
    text: 'entspricht in den Regeln 2024 „Gesegnete Schläge“ des Klerikers (Stufe 7) – nicht doppelt nehmen; nichts wurde entfernt.',
  },
];

/**
 * Hinweise für Unterklassen im Aufbau der Regeln 2014: Merkmale auf Stufe 1/2 (gelten ab 3, wie die Rechnung es tut)
 * und Merkmale, die es in den Regeln 2024 schon an der Klasse gibt. Nur Hinweise, es wird nichts verändert.
 */
function olderRulesHints(kind: PasteKind, parts: readonly PastePart[]): PasteHint[] {
  if (kind !== 'subclass') return [];
  const out: PasteHint[] = [];
  if (parts.some((p) => p.level !== null && p.level < 3)) out.push(OLDER_HINT);
  for (const p of parts) {
    const d = DOUBLED.find((x) => x.re.test(p.name.trim()));
    if (d) out.push({ code: 'older-rules', text: `„${p.name}“ ${d.text}`, at: p.name });
  }
  return out;
}

const SIBLING_HINT: PasteHint = { code: 'field-unsure', text: 'Klasse aus den anderen Unterklassen dieses Texts geschlossen – Ziel bitte prüfen.' };

export function pasteEntries(doc: PasteDoc): PasteEntry[] {
  if (!doc.blocks.length) return [];
  const raws = foldLists(rawEntries(doc.blocks));
  const texts = raws.map((r) => entryText(r.title, r.blocks));
  // Gliederungs-Hinweise mit Ortsangabe gehören zu dem Eintrag, in dem diese Stelle steht; die übrigen (entfernte
  // Fußzeilen, Sprache) zum ersten Eintrag, damit die Vorschau sie zeigt.
  const placed = doc.hints.map((h) => {
    const at = h.at ? texts.findIndex((t) => t.includes(h.at ?? '')) : -1;
    return at >= 0 ? at : 0;
  });
  const out = raws.map((raw, index): PasteEntry => {
    const hints: PasteHint[] = [];
    let kind: PasteKind = 'page';
    let kindSure: Confidence = 'sure';
    if (raw.loose) addHint(hints, LOOSE_HINT);
    else if (raw.section) addHint(hints, SECTION_HINT);
    else if (raw.list) addHint(hints, LIST_HINT);
    else {
      const d = detectKind(raw.title, raw.blocks, raw.listParent, raw.head);
      kind = d.kind;
      kindSure = d.sure;
      if (d.hint) addHint(hints, d.hint);
    }
    const { lang, hint } = langOf(raw.title, raw.blocks, doc);
    if (hint) addHint(hints, hint);
    if (isNameListOnly(raw.blocks)) addHint(hints, LIST_ONLY_HINT);
    doc.hints.forEach((h, k) => {
      // Die Sprache bestimmt jeder Eintrag selbst (langOf); der Hinweis des ganzen Texts gälte sonst fälschlich dem ersten.
      if (h.code === 'lang-unsure') return;
      if (placed[k] === index) addHint(hints, h);
    });
    const { intro, parts } = splitFor(kind, raw.blocks);
    for (const h of olderRulesHints(kind, parts)) addHint(hints, h);
    const listParent = raw.list ?? raw.listParent;
    const parent = subclassParent(kind, raw.blocks, listParent, cleanTitle(raw.title, kind));
    if (parent.hint) addHint(hints, parent.hint);
    const entry: PasteEntry = {
      key: `e${index}`,
      kind,
      kindSure,
      title: cleanTitle(raw.title, kind),
      lang,
      blocks: raw.blocks,
      intro,
      parts,
      parentName: parent.name,
      hints,
    };
    if (parent.hint) entry.parentSure = 'unsure';
    if (listParent) entry.listParent = listParent;
    return entry;
  });
  // Mehrere Unterklassen hintereinander ohne Liste (ab einer H2 markiert): wer keine Klasse hat, bekommt die der
  // anderen – nur, wenn sie alle dieselbe nennen.
  const named = new Set(out.filter((e) => e.kind === 'subclass' && e.parentName !== null).map((e) => e.parentName));
  const [only] = [...named];
  if (named.size === 1 && only) {
    for (const e of out) {
      if (e.kind !== 'subclass' || e.parentName !== null) continue;
      e.parentName = only;
      e.parentSure = 'unsure';
      addHint(e.hints, SIBLING_HINT);
    }
  }
  return out;
}

/**
 * Art umstellen (Spielleiter): `kind` setzen, `kindSure: 'sure'`, Teile und `parentName` für die neue Art neu
 * bestimmen, Hinweis `kind-unsure` entfernen. Bausteine bleiben unverändert.
 */
export function retypeEntry(entry: PasteEntry, kind: PasteKind): PasteEntry {
  const { intro, parts } = splitFor(kind, entry.blocks);
  const parent = subclassParent(kind, entry.blocks, entry.listParent, entry.title);
  const hints = entry.hints.filter((h) => h.code !== 'kind-unsure' && h.code !== 'older-rules' && !sameHint(h, FROM_TEXT_HINT) && !sameHint(h, SIBLING_HINT));
  for (const h of olderRulesHints(kind, parts)) addHint(hints, h);
  if (parent.hint) addHint(hints, parent.hint);
  const { parentSure: _old, ...rest } = entry;
  return {
    ...rest,
    kind,
    kindSure: 'sure',
    intro,
    parts,
    parentName: parent.name,
    ...(parent.hint ? { parentSure: 'unsure' as const } : {}),
    hints,
  };
}

/**
 * Falsch getrennt: Eintrag `index` mit dem davor zusammenlegen (Titel des zweiten wird eine Überschrift Ebene 2).
 * Ist der vordere loser Text (Hinweis `loose-text`), gilt der hintere als Grundlage: Titel, Art, Sicherheit und
 * Schlüssel bleiben die des hinteren, der lose Text steht vorn als Einleitung. Liefert eine neue Liste; `index` 0
 * oder außerhalb: Liste unverändert.
 */
export function joinWithPrevious(entries: readonly PasteEntry[], index: number): PasteEntry[] {
  const prev = entries[index - 1];
  const cur = entries[index];
  if (index <= 0 || !prev || !cur) return [...entries];
  const hints: PasteHint[] = [];
  for (const h of [...prev.hints, ...cur.hints]) {
    if (h.code === 'loose-text') continue; // zusammengelegt: nicht mehr lose
    addHint(hints, h);
  }
  const loose = prev.hints.some((h) => h.code === 'loose-text');
  if (loose) {
    const blocks: PasteBlock[] = [...prev.blocks, ...cur.blocks];
    const { intro, parts } = splitFor(cur.kind, blocks);
    const merged: PasteEntry = { ...cur, blocks, intro, parts, parentName: parentFor(cur.kind, blocks) ?? cur.parentName, hints };
    return [...entries.slice(0, index - 1), merged, ...entries.slice(index + 1)];
  }
  const blocks: PasteBlock[] = [...prev.blocks];
  if (cur.title) blocks.push({ type: 'h', level: 2, c: [{ text: cur.title }] });
  blocks.push(...cur.blocks);
  const { intro, parts } = splitFor(prev.kind, blocks);
  const merged: PasteEntry = {
    ...prev,
    blocks,
    intro,
    parts,
    parentName: prev.kind === 'subclass' ? (parentFor('subclass', blocks) ?? prev.parentName) : null,
    hints,
  };
  return [...entries.slice(0, index - 1), merged, ...entries.slice(index + 1)];
}
