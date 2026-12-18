/**
 * Einfüge-Import, Klartext/PDF-Teil (KERN-A). Vertrag: docs/einfuege-import.md § 1.2.
 *
 * Text aus einem PDF (nur text/plain): harte Zeilenumbrüche, Silbentrennung am Zeilenende, Kopf-/Fußzeilen und
 * Seitenzahlen, Tabellen als Leerzeichen-Spalten. `healPdfLines` heilt den Fluss, `plainToBlocks` gliedert ihn.
 * Nie wird ein Wort erfunden oder umgeschrieben: nur Umbrüche, Trennstriche und Leerraum ändern sich.
 *
 * Außerdem die Zeilenmuster, die auch pasteEntries braucht (Grad-Zeile eines Zaubers, Art-Zeile eines Gegenstands,
 * Merkmal-Überschrift „Level 3: …“, Kopfzeile „Casting Time: …“).
 */
import type { PasteBlock, PasteHint, PasteInline, PasteLang } from './pasteTypes';

// ---------------------------------------------------------------- Zeilenmuster (auch für pasteEntries)

const SCHOOLS = [
  'abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation',
  'bannmagie', 'beschwörung', 'erkenntnismagie', 'verzauberung', 'hervorrufung', 'nekromantie', 'verwandlung',
];
const SCHOOL = `(?:${SCHOOLS.join('|')})`;

const SPELL_LEVEL_LINE: readonly RegExp[] = [
  new RegExp(`^level\\s+\\d{1,2}\\s+${SCHOOL}\\b`, 'iu'),
  new RegExp(`^${SCHOOL}\\s+cantrip\\b`, 'iu'),
  new RegExp(`^\\d{1,2}(?:st|nd|rd|th)[- ]level\\s+${SCHOOL}\\b`, 'iu'),
  new RegExp(`^${SCHOOL}\\s+des\\s+\\d{1,2}\\.\\s*grades\\b`, 'iu'),
  new RegExp(`^${SCHOOL}-zaubertrick\\b`, 'iu'),
  new RegExp(`^zaubertrick\\s+der\\s+${SCHOOL}\\b`, 'iu'),
  new RegExp(`^\\d{1,2}\\.\\s*grad,\\s*${SCHOOL}\\b`, 'iu'),
];

/** Grad-Zeile eines Zaubers („Level 2 Divination (…)“, „Evocation Cantrip“, „Erkenntnismagie des 2. Grades“ …). */
export function isSpellLevelLine(text: string): boolean {
  const t = text.trim();
  return t.length <= 120 && (SPELL_LEVEL_LINE.some((re) => re.test(t)) || looseSpellLevel(t) !== null);
}

const SCHOOL_STEM = /^(?:abjuration|conjuration|divination|enchantment|evocation|illusion|necromancy|transmutation|bann|beschwörung|erkenntnis|verzauberung|hervorrufung|nekromant|verwandlung)/iu;
const LEVEL_IN_HEAD = [
  /\bgrad\s*(\d{1,2})\b/iu, /\b(\d{1,2})\.\s*-?\s*grad(?:es|s)?\b/iu, /\blevel\s*(\d{1,2})\b/iu, /\b(\d{1,2})(?:st|nd|rd|th)[- ]level\b/iu,
];

/**
 * Großzügige Grad-Zeile für Schreibweisen, die die festen Muster nicht kennen („Hervorrufung, Grad 1 (Magier)“,
 * „Hervorrufungsmagie 3. Grades“, „Bannmagie, Zaubertrick (Druide)“, „Evocation, level 1“): eine kurze Zeile aus
 * höchstens sechs Wörtern vor einer Klammer, mit einer Schule und einem Grad oder „Zaubertrick“/„Cantrip“.
 */
export function looseSpellLevel(text: string): { level: number; school: string; classes: string; rest: string } | null {
  const t = text.trim();
  if (t.length > 120) return null;
  const open = t.indexOf('(');
  const head = (open < 0 ? t : t.slice(0, open)).trim().replace(/[.,;:]+$/, '');
  if (head === '' || /(?<!\d)[.!?]\s/.test(head)) return null;
  const words = head.split(/[\s,]+/).filter((w) => w !== '');
  if (words.length > 6) return null;
  const school = words.find((w) => SCHOOL_STEM.test(w));
  if (!school) return null;
  let level: number | null = null;
  if (words.some((w) => /^(?:zaubertrick|cantrip)/iu.test(w) || /-zaubertrick$/iu.test(w))) level = 0;
  else {
    for (const re of LEVEL_IN_HEAD) {
      const m = re.exec(head);
      if (m?.[1]) { level = Number(m[1]); break; }
    }
  }
  if (level === null || level > 9) return null;
  let classes = '';
  let rest = '';
  if (open >= 0) {
    const close = t.indexOf(')', open);
    if (close < 0) return null;
    classes = t.slice(open + 1, close);
    rest = t.slice(close + 1);
  }
  return { level, school: school.replace(/-zaubertrick$/iu, ''), classes, rest };
}

const ITEM_TYPES = [
  'wondrous item', 'armor', 'armour', 'weapon', 'shield', 'ammunition', 'ring', 'potion', 'rod', 'scroll', 'staff', 'wand',
  'wundersamer gegenstand', 'rüstung', 'waffe', 'schild', 'munition', 'trank', 'zepter', 'schriftrolle', 'stab', 'zauberstab',
];
const RARITIES = [
  'very rare', 'uncommon', 'common', 'rare', 'legendary', 'artifact', 'rarity varies',
  'sehr selten', 'ungewöhnlich', 'gewöhnlich', 'selten', 'legendär', 'artefakt', 'seltenheit variiert',
];
const ITEM_LINE = new RegExp(
  `^(?:${ITEM_TYPES.join('|')})(?:\\s*\\([^)]{0,60}\\))?\\s*,\\s*(?:${RARITIES.join('|')})(?![\\p{L}])`,
  'iu',
);

/** Art-Zeile eines Gegenstands („Wondrous Item, Rare (Requires Attunement)“, „Wundersamer Gegenstand, selten“). */
export function isItemTypeLine(text: string): boolean {
  const t = text.trim();
  return t.length <= 160 && ITEM_LINE.test(t);
}

/**
 * Merkmal-Überschrift: „Level 3: Name“, „Stufe 3: Name“, „3. Stufe: Name“, „3rd-Level Feature“. Liefert Stufe und
 * Namen ohne den Vorsatz (oder den ganzen Text, wenn danach nichts steht), sonst null.
 */
export function featureHeading(text: string): { level: number; name: string } | null {
  const t = text.trim();
  const tidy = (s: string): string => s.trim().replace(/\s*[.:]$/, '').trim();
  let m = /^(?:level|stufe)\s+(\d{1,2})\s*[:–—-]\s*(.+)$/iu.exec(t) ?? /^(\d{1,2})\.\s*stufe\s*[:–—-]\s*(.+)$/iu.exec(t);
  if (m && m[1] && m[2] && tidy(m[2])) return { level: Number(m[1]), name: tidy(m[2]) };
  m = /^(\d{1,2})(?:st|nd|rd|th)[- ]level\b\s*[:–—-]?\s*(.*)$/iu.exec(t);
  if (m && m[1]) return { level: Number(m[1]), name: tidy(m[2] ?? '') || tidy(t) };
  return null;
}

/**
 * Zeile unter einer Merkmal-Überschrift in Büchern der Regeln 2014 (Tasha-Aufbau): „6th-level Ember Domain feature“
 * → 6, sonst null.
 */
export function featureLevelLine(text: string): number | null {
  const m = /^(\d{1,2})(?:st|nd|rd|th)[- ]level\s+.{1,60}?\s+features?$/iu.exec(text.trim().replace(/[.:]$/u, ''));
  const n = m?.[1] ? Number(m[1]) : null;
  return n !== null && n >= 1 && n <= 20 ? n : null;
}

/** Erster Satz (ein Punkt nach einer Zahl – „6. Stufe“ – beendet ihn nicht). */
function firstSentence(text: string): string {
  const m = /^(.*?(?<!\d)[.!?])(?:\s|$)/su.exec(text);
  return (m?.[1] ?? text).slice(0, 300);
}

const SENTENCE_LEVEL = [
  /\b(?:at|by|from|reach|reaching)\s+(\d{1,2})(?:st|nd|rd|th)\s+level\b/iu,
  /(?<![\p{L}])(?:ab|auf|bei|mit|von)\s+(?:der\s+)?(\d{1,2})\.\s*stufe(?![\p{L}])/iu,
  /(?<![\p{L}])(?:ab|auf)\s+stufe\s+(\d{1,2})(?!\d)/iu,
];

/**
 * Stufe eines Merkmals aus dem ersten Satz wie in den Büchern der Regeln 2014: „At 6th level, …“, „Starting at 2nd
 * level …“, „When you choose this domain at 1st level …“, „Ab der 6. Stufe …“. Nur der erste Satz zählt („… at 14th
 * level, this improves“ weiter hinten ist keine neue Stufe). null = keine Stufe genannt.
 */
export function sentenceLevel(text: string): number | null {
  const s = firstSentence(text.trim());
  for (const re of SENTENCE_LEVEL) {
    const m = re.exec(s);
    const n = m?.[1] ? Number(m[1]) : null;
    if (n !== null && n >= 1 && n <= 20) return n;
  }
  return null;
}

/** Bekannte Kopfzeilen-Etiketten (klein geschrieben), nach Art. */
export const HEADER_LABELS = {
  spell: ['casting time', 'range', 'components', 'duration', 'zeitaufwand', 'reichweite', 'komponenten', 'wirkungsdauer'],
  background: [
    'ability scores', 'feat', 'skill proficiencies', 'tool proficiency', 'tool proficiencies', 'equipment',
    'attributswerte', 'talent', 'fertigkeitsübungen', 'fertigkeiten', 'werkzeugübung', 'werkzeugübungen', 'ausrüstung',
  ],
  species: ['creature type', 'size', 'speed', 'kreaturtyp', 'größe', 'bewegungsrate'],
  item: ['weight', 'cost', 'price', 'rarity', 'attunement', 'gewicht', 'kosten', 'preis', 'seltenheit', 'einstimmung'],
  other: [
    'prerequisite', 'prerequisites', 'primary ability', 'hit point die', 'saving throw proficiencies',
    'weapon proficiencies', 'armor training', 'armor proficiencies', 'spellcasting ability', 'classes', 'class',
    'starting equipment', 'voraussetzung', 'voraussetzungen', 'primärattribut', 'trefferpunktwürfel',
    'rettungswurfübungen', 'waffenübungen', 'rüstungsausbildung', 'rüstungsübungen', 'zauberattribut', 'klassen',
    'klasse', 'startausrüstung', 'using a higher-level spell slot', 'at higher levels', 'cantrip upgrade',
    'auf höheren graden', 'zaubertrick-verbesserung',
  ],
} as const;

const ALL_LABELS = new Set<string>(Object.values(HEADER_LABELS).flat());

/** Ist das ein bekanntes Kopfzeilen-Etikett (ohne Doppelpunkt, Groß/klein egal)? */
export function isKnownLabel(label: string): boolean {
  return ALL_LABELS.has(label.trim().replace(/\s+/g, ' ').toLowerCase());
}

/** „Etikett: Wert“ → Etikett, wenn es ein bekanntes ist; sonst null. */
export function knownHeaderLabel(text: string): string | null {
  const m = /^([\p{L}][\p{L}'’ -]{0,40}?)\s*:\s*\S/u.exec(text.trim());
  if (!m || !m[1]) return null;
  return isKnownLabel(m[1]) ? m[1] : null;
}

const SMALL_WORDS = new Set([
  'of', 'the', 'and', 'a', 'an', 'to', 'for', 'in', 'on', 'with', 'des', 'der', 'die', 'das', 'und', 'von', 'vom',
  'zu', 'zum', 'zur', 'im', 'am', 'in', 'mit', 'aus', 'den', 'dem',
]);

/**
 * Fetter Anfang ohne Fettdruck (PDF): „Name. Satz …“ mit höchstens 5 Wörtern vor dem Punkt (oder Doppelpunkt), jedes
 * groß geschrieben außer kleinen Bindewörtern. Liefert den Namen ohne Satzzeichen und den Rest.
 */
export function plainLead(text: string): { name: string; rest: string } | null {
  const m = /^([^.:!?]{1,40})([.:])\s+(\S.*)$/u.exec(text.trim());
  if (!m || !m[1] || !m[3]) return null;
  const name = m[1].trim();
  const words = name.split(/\s+/);
  if (words.length > 5) return null;
  if (!/^\p{Lu}/u.test(words[0] ?? '')) return null;
  if (!words.every((w, i) => i === 0 || /^\p{Lu}/u.test(w) || SMALL_WORDS.has(w.toLowerCase()))) return null;
  if (/[,;()]/.test(name)) return null;
  if (m[2] === ':' && isKnownLabel(name)) return null;
  return { name, rest: m[3] };
}

// ---------------------------------------------------------------- healPdfLines

const HYPHEN_KEEP: Record<PasteLang, readonly string[]> = {
  de: ['und', 'oder', 'bis', 'sowie'],
  en: ['and', 'or', 'to'],
};

function isPageNumber(line: string): boolean {
  return /^(?:\d{1,4}|[-–—]\s*\d{1,4}\s*[-–—]|(?:seite|page|s\.)\s*\d{1,4}(?:\s*(?:\/|von|of)\s*\d{1,4})?)$/iu.test(line);
}

/** Nur eine Zahl auf der Zeile („12“): Seitenzahl oder Tabellenzelle – das entscheidet die Umgebung. */
const isBareNumber = (line: string): boolean => /^\d{1,4}$/.test(line);

/**
 * Schlüssel einer möglichen Kopf-/Fußzeile (Seitenzahl vorn/hinten weg), sonst null. Nie eine Zeile, die selbst Daten
 * trägt: Kopfzeilen eines Eintrags („Range: 60 feet“, „Größe: Klein“), Grad-, Art- und Kategorie-Zeilen, Merkmale.
 */
function headerKey(line: string): { key: string; numbered: boolean } | null {
  let base = line.replace(/\s+\d{1,4}$/u, '').replace(/^\d{1,4}\s+/u, '').trim();
  const numbered = base !== line.trim();
  base = base.replace(/\s*[|·•–—-]\s*$/u, '').replace(/^\s*[|·•–—-]\s*/u, '').trim();
  if (!base || base.length > 60) return null;
  if (/\s{2,}/.test(base)) return null; // Spalten → Tabellenzeile, keine Fußzeile
  if (!/\p{L}/u.test(base)) return null;
  if (/[.!?:;,]$/.test(base)) return null; // Satzende: echter Text
  if (featureHeading(base)) return null;
  if (knownHeaderLabel(base) !== null || isSpellLevelLine(base) || isItemTypeLine(base) || isCategoryLine(base)) return null;
  return { key: base, numbered };
}

/**
 * Zeilen bereinigen: CRLF → LF, Tabs → Leerzeichen-Spalten, Seitenzahlen und wiederkehrende Kopf-/Fußzeilen weg,
 * Trennstrich am Zeilenende heilen („Schutz-⏎herr“ → „Schutzherr“, aber „Feuer-⏎ und Eis“ bleibt „Feuer- und Eis“,
 * „Nord-⏎Süd“ bleibt „Nord-Süd“). Leere Zeilen bleiben als Absatzgrenze.
 *
 * Vorsichtig, damit nie Daten wegfallen: Eine wiederkehrende kurze Zeile gilt nur als Kopf-/Fußzeile, wenn sie
 * mindestens einmal an einem Seitenwechsel steht (trägt eine Seitenzahl, steht neben einer Seitenzahl, einem
 * Seitenvorschub, am Anfang oder Ende des Texts oder neben einer solchen Kopf-/Fußzeile). Eine Zeile nur mit einer
 * Zahl gilt nur als Seitenzahl neben einer Leerzeile, dem Rand des Texts oder einer Kopf-/Fußzeile – und nie, wenn
 * daneben eine kurze Zelle ohne Satzende steht („Charges⏎3⏎Weight⏎2“ bleibt).
 */
export function healPdfLines(text: string, lang: PasteLang): { lines: string[]; hints: PasteHint[] } {
  const hints: PasteHint[] = [];
  const FF = '\f';
  const raw = text
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n\f\n')
    .split('\n')
    .map((l) => (l === FF ? FF : l.replace(/[\u200b\ufeff\u00ad]/g, '').replace(/\t/g, '    ').replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ').trim()));
  const n = raw.length;
  const at = (i: number): string | null => (i < 0 || i >= n ? null : raw[i] ?? null);
  const firstText = raw.findIndex((l) => l !== '' && l !== FF);
  let lastText = -1;
  for (let i = n - 1; i >= 0; i--) {
    if (raw[i] !== '' && raw[i] !== FF) {
      lastText = i;
      break;
    }
  }

  // Mögliche Kopf-/Fußzeilen: gleiche kurze Zeile (auch mit Seitenzahl) ≥ 2-mal.
  const keys = raw.map((l) => (l === FF || l === '' ? null : headerKey(l)));
  const counts = new Map<string, number>();
  for (const k of keys) if (k) counts.set(k.key, (counts.get(k.key) ?? 0) + 1);
  const repeated = (i: number): boolean => {
    const k = keys[i];
    return k !== null && k !== undefined && (counts.get(k.key) ?? 0) >= 2;
  };
  const blankOrEdge = (i: number): boolean => {
    const l = at(i);
    return l === null || l === '' || l === FF;
  };
  /** Kurze Zelle ohne Satzende (Tabellen beim Kopieren aus dem PDF: jede Zelle auf eigener Zeile). */
  const cellLike = (i: number): boolean => {
    const l = at(i);
    if (l === null || l === '' || l === FF) return false;
    if (isBareNumber(l)) return true;
    if (repeated(i) || isPageNumber(l)) return false;
    return l.length <= 40 && !/[.!?:;]["“”’»«)]?$/u.test(l);
  };

  const pageNo: boolean[] = raw.map((l, i) => {
    if (!l || l === FF || !isPageNumber(l)) return false;
    if (!isBareNumber(l)) return true; // „Seite 4“, „– 5 –“: eindeutig
    if (cellLike(i - 1) || cellLike(i + 1)) return false;
    return blankOrEdge(i - 1) || blankOrEdge(i + 1) || repeated(i - 1) || repeated(i + 1);
  });

  // Kopf-/Fußzeilen mit Anker am Seitenwechsel; Nachbarn einer verankerten gelten auch (Kopf über Fuß).
  const anchored = new Set<string>();
  const anchoredAt = (i: number): boolean => {
    const k = keys[i];
    return k !== null && k !== undefined && anchored.has(k.key) && repeated(i);
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < n; i++) {
      const k = keys[i];
      if (!k || !repeated(i) || anchored.has(k.key)) continue;
      const near = (j: number): boolean => at(j) === FF || pageNo[j] === true || anchoredAt(j);
      if (k.numbered || i === firstText || i === lastText || near(i - 1) || near(i + 1)) {
        anchored.add(k.key);
        changed = true;
      }
    }
  }

  const removed = new Map<string, number>();
  let pageNumbers = 0;
  // null = entfernte Zeile (Seitenwechsel), '' = Leerzeile.
  const marked: (string | null)[] = raw.map((l, i) => {
    if (!l || l === FF) return '';
    if (pageNo[i]) {
      pageNumbers++;
      return null;
    }
    const k = keys[i];
    if (k && repeated(i) && anchored.has(k.key)) {
      removed.set(k.key, (removed.get(k.key) ?? 0) + 1);
      return null;
    }
    return l;
  });
  for (const [key, count] of removed) {
    hints.push({ code: 'pdf-cleaned', text: `Kopf- oder Fußzeile „${key}“ entfernt (${count}-mal).` });
  }
  if (pageNumbers) {
    hints.push({ code: 'pdf-cleaned', text: pageNumbers === 1 ? 'Eine Seitenzahl entfernt.' : `${pageNumbers} Seitenzahlen entfernt.` });
  }

  // Seitenwechsel: Läufe aus Leerzeilen und entfernten Zeilen. Mitten im Satz (davor kein Satzende, danach klein) →
  // ohne Grenze weiter; sonst eine Leerzeile, wenn im Lauf eine war.
  const joined: string[] = [];
  for (let i = 0; i < marked.length; i++) {
    const l = marked[i];
    if (typeof l === 'string' && l !== '') {
      joined.push(l);
      continue;
    }
    let j = i;
    let hadNull = false;
    let hadBlank = false;
    while (j < marked.length && (marked[j] === null || marked[j] === '')) {
      if (marked[j] === null) hadNull = true;
      else hadBlank = true;
      j++;
    }
    const before = joined[joined.length - 1];
    const after = marked[j];
    const midSentence = hadNull && before !== undefined && typeof after === 'string' && !/[.!?:]$/.test(before) && /^\p{Ll}/u.test(after);
    if (hadBlank && !midSentence) joined.push('');
    i = j - 1;
  }

  // Trennstriche am Zeilenende.
  const lines: string[] = [];
  const keep = HYPHEN_KEEP[lang];
  for (const l of joined) {
    const prev = lines[lines.length - 1];
    if (prev && l && /\p{L}-$/u.test(prev) && !/\s{2,}/.test(prev)) {
      if (/^\p{Ll}/u.test(l)) {
        const word = /^\p{L}+/u.exec(l)?.[0]?.toLowerCase() ?? '';
        lines[lines.length - 1] = keep.includes(word) ? `${prev} ${l}` : prev.slice(0, -1) + l;
        continue;
      }
      if (/^\p{Lu}/u.test(l)) {
        lines[lines.length - 1] = prev + l;
        continue;
      }
    }
    lines.push(l);
  }
  while (lines.length && lines[0] === '') lines.shift();
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return { lines, hints };
}

// ---------------------------------------------------------------- plainToBlocks

const SENTENCE_END = /[.!?:]["“”’»«)]?$/u;
const NO_HEADING_END = /[.,;:!?\-–—(/&+]$/u;

function collapse(line: string): string {
  return line.replace(/\s+/g, ' ').trim();
}

function cellsOf(line: string): string[] {
  return line.split(/\s{2,}/).map((c) => c.trim()).filter((c) => c !== '');
}

function isListItem(t: string): { ordered: boolean; text: string } | null {
  if (isSpellLevelLine(t)) return null;
  let m = /^[•·▪◦●*–—-]\s+(\S.*)$/u.exec(t);
  if (m && m[1]) return { ordered: false, text: m[1] };
  m = /^\d{1,2}[.)]\s+(\S.*)$/u.exec(t);
  if (m && m[1]) return { ordered: true, text: m[1] };
  return null;
}

/** Zeile, die die Art benennt („Barbarian Subclass“, „Barbar-Unterklasse“, „Origin Feat“, „Herkunftstalent“). */
export function isCategoryLine(text: string): boolean {
  const t = text.trim().replace(/\s*\([^)]*\)\s*$/u, '');
  return /\S\s+subclass$|-unterklasse$|^unterklasse\s+(?:des|der)\s/iu.test(t)
    || /^(?:origin|general|fighting style|epic boon)\s+feat$|^(?:herkunftstalent|allgemeines talent|kampfstil-talent|epische gabe)$/iu.test(t);
}

/** Wörter, an denen man ein Buch erkennt (Quellenzeile ohne `hgroup`, z. B. aus einem PDF). */
const BOOK_WORDS = /\b(?:handbook|guide|compendium|cauldron|tome|book|manual|chronicles?|codex|sourcebook|almanac|grimoire|kompendium|handbuch|buch|almanach|leitfaden|chronik)\b|(?:player|master|dungeon)[’']s\b/iu;

/**
 * Zeile, die nur eine Art benennt (Grad eines Zaubers, Gegenstand, Talent-Kategorie, Unterklasse) – sie ist nie eine
 * Quellenzeile, auch wenn ein Buch-Wort darin steht („Wondrous Item (Book), Rare“).
 */
export function isKindLine(text: string): boolean {
  return isSpellLevelLine(text) || isItemTypeLine(text) || isCategoryLine(text)
    || /^(?:origin|general|fighting style|epic boon)\s+feat\b|^(?:herkunftstalent|allgemeines talent|kampfstil-talent|epische gabe)\b/iu.test(text.trim());
}

/** Kurze Zeile ohne Satzzeichen am Ende – so sieht eine Quellenzeile aus („Player’s Handbook“). */
export function sourceLike(text: string): boolean {
  const t = text.trim();
  return t.length > 0 && t.length <= 80 && !/[.!?:;,]$/.test(t) && !/^(?:level|stufe)\s+\d/i.test(t);
}

/** Quellenzeile ohne Attribute: kurz, ohne Satzende, mit Buch-Wort, keine Art-Zeile. */
export function isBookLine(text: string): boolean {
  return sourceLike(text) && BOOK_WORDS.test(text) && !isKindLine(text);
}

function headingCandidate(t: string): boolean {
  if (t.length > 60 || !/^\p{Lu}/u.test(t) || NO_HEADING_END.test(t)) return false;
  if (t.split(' ').length > 8) return false;
  if (knownHeaderLabel(t) || isSpellLevelLine(t) || isItemTypeLine(t) || isListItem(t) || isCategoryLine(t)) return false;
  return true;
}

/**
 * Wie eine Überschrift gebaut: jedes Wort groß (außer kleinen Bindewörtern), das letzte kein Bindewort. „Die Fischer“,
 * „Herz des Scheiterhaufens“, „Core Lanternkeeper Traits“ – aber nicht „Die Kreatur muss dann einen erfolgreichen“.
 */
function titleCased(t: string): boolean {
  const words = t.split(/\s+/).filter(Boolean);
  const last = words[words.length - 1] ?? '';
  if (SMALL_WORDS.has(last.toLowerCase()) || ARTICLES.has(last.toLowerCase())) return false;
  return words.every((w, i) => i === 0 || /^[\p{Lu}\d(„"]/u.test(w) || SMALL_WORDS.has(w.toLowerCase()));
}

/** Wörter, auf die keine Überschrift endet (Artikel, Präpositionen). */
const ARTICLES = new Set(['ein', 'eine', 'einen', 'einem', 'einer', 'eines', 'auf', 'bei', 'nach', 'über', 'unter', 'gegen', 'durch', 'als', 'wie', 'at', 'by', 'from', 'into', 'as']);

function startsLower(t: string): boolean {
  return /^[\p{Ll}(,;]/u.test(t);
}

/** Läuft ab `i` eine Spalten-Tabelle? Liefert Länge des Laufs und ob er sauber ist. */
function gapRun(lines: readonly string[], i: number): { len: number; clean: boolean } {
  let len = 0;
  const counts: number[] = [];
  while (i + len < lines.length) {
    const cells = cellsOf(lines[i + len] ?? '');
    if (cells.length < 2) break;
    if (cells.length === 2 && cells.every((c) => c.length > 40)) break; // Blocksatz-Prosa
    counts.push(cells.length);
    len++;
  }
  return { len, clean: len >= 2 && counts.every((c) => c === counts[0]) };
}

/** Zeilen, die mit einer Stufe beginnen („1 +2 Wick Sense 2“): Tabelle ohne erkennbare Spalten. */
function numberLedRun(lines: readonly string[], i: number): number {
  let len = 0;
  while (i + len < lines.length && /^\d{1,2}(?:st|nd|rd|th)?\s+\S/u.test(lines[i + len] ?? '') && !/^\d{1,2}[.)]\s/.test(lines[i + len] ?? '')) len++;
  return len;
}

function labelled(t: string, label: string): PasteInline[] {
  const at = t.indexOf(':', label.length) + 1;
  const head = t.slice(0, at).trim();
  const rest = t.slice(at).trim();
  return rest ? [{ text: head, b: true }, { text: ` ${rest}` }] : [{ text: head, b: true }];
}

/** „Using a Higher-Level Spell Slot. …“ (Punkt statt Doppelpunkt) → fetter Anfang. */
function knownLead(t: string): PasteInline[] | null {
  const m = /^([^.:]{3,40})\.\s+(\S.*)$/u.exec(t);
  if (!m || !m[1] || !m[2] || !isKnownLabel(m[1])) return null;
  return [{ text: `${m[1].trim()}.`, b: true }, { text: ` ${m[2]}` }];
}

type Open =
  | { kind: 'p'; text: string; label: PasteInline[] | null; special: boolean }
  | { kind: 'li'; ordered: boolean; items: string[] };

/**
 * Geheilte Zeilen → Gliederung: Absätze zusammenfügen (Zeile ohne Satzende + nächste beginnt klein → ein Absatz),
 * Listenpunkte („•“, „-“, „1.“), Tabellen (≥ 2 Folgezeilen mit gleich vielen Spalten aus ≥ 2 Leerzeichen; Stufentabellen
 * „1st“/„1.“ in Spalte 1), geratene Überschriften (kurz, ohne Satzende, gefolgt von Text) mit Hinweis `heading-unsure`.
 * Fett/kursiv gibt es im PDF-Text nicht.
 */
export function plainToBlocks(lines: readonly string[], _lang: PasteLang): { blocks: PasteBlock[]; hints: PasteHint[] } {
  const blocks: PasteBlock[] = [];
  const hints: PasteHint[] = [];
  let open: Open | null = null;
  let prevKind: 'none' | 'title' | 'heading' | 'table' | 'text' = 'none';
  let prevLine = '';
  let titleDone = false;
  // Letzte nicht leere Zeile – für „kommt danach noch Text?“ ohne den Rest jedes Mal neu zu durchsuchen.
  let lastNonEmpty = -1;
  for (let k = lines.length - 1; k >= 0; k--) {
    if ((lines[k] ?? '').trim() !== '') {
      lastNonEmpty = k;
      break;
    }
  }

  const current = (): Open | null => open;
  const close = (): void => {
    if (!open) return;
    if (open.kind === 'p') {
      const c: PasteInline[] = open.label ? open.label.map((x) => ({ ...x })) : [];
      const text = collapse(open.text);
      if (open.label) {
        const last = c[c.length - 1];
        if (text && last) {
          if (last.b) c.push({ text: ` ${text}` });
          else last.text = `${last.text} ${text}`;
        }
      } else if (text) c.push({ text });
      if (c.length) blocks.push({ type: 'p', c });
    } else {
      const items = open.items.map((t) => [{ type: 'p', c: [{ text: collapse(t) }] } satisfies PasteBlock]);
      const last = blocks[blocks.length - 1];
      const type = open.ordered ? 'ol' : 'ul';
      if (last && last.type === type) last.items.push(...items);
      else blocks.push({ type, items });
    }
    open = null;
  };
  const para = (text: string, label: PasteInline[] | null = null, special = false): void => {
    close();
    open = { kind: 'p', text, label, special };
    prevKind = 'text';
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) {
      close();
      prevKind = prevKind === 'none' ? 'none' : 'text';
      prevLine = '';
      continue;
    }
    // Tabellen zuerst (sie brauchen die Spalten-Abstände).
    const gap = gapRun(lines, i);
    if (gap.len >= 2) {
      close();
      const rows = lines.slice(i, i + gap.len).map(cellsOf);
      const first = rows[0] ?? [];
      const firstLabel = collapse(first.join(' '));
      if (gap.clean) {
        const width = first.length;
        const hasHead = !/\d/.test(first[0] ?? '') && (width >= 3 || rows.slice(1).some((r) => /\d/.test(r[0] ?? '')));
        const toCells = (r: string[]): PasteInline[][] => r.map((c) => [{ text: collapse(c) }]);
        blocks.push({ type: 'table', head: hasHead ? toCells(first) : null, rows: (hasHead ? rows.slice(1) : rows).map(toCells) });
        hints.push({ code: 'table-unsure', text: 'Tabelle aus Spalten erkannt – bitte prüfen.', at: firstLabel });
      } else {
        for (const r of rows) blocks.push({ type: 'p', c: [{ text: collapse(r.join(' ')) }] });
        hints.push({ code: 'table-unsure', text: 'Tabelle nicht sicher erkannt – als Text übernommen.', at: firstLabel });
      }
      i += gap.len - 1;
      prevKind = 'table';
      prevLine = '';
      titleDone = true;
      continue;
    }
    const t = collapse(line);
    const next = lines[i + 1] !== undefined ? collapse(lines[i + 1] ?? '') : null;
    const headRow = /^(?:level|stufe)\b/iu.test(t) && !featureHeading(t) && !isSpellLevelLine(t) && numberLedRun(lines, i + 1) >= 2;
    const ledHere = numberLedRun(lines, i);
    if (headRow || ledHere >= 2) {
      close();
      const len = headRow ? 1 + numberLedRun(lines, i + 1) : ledHere;
      for (const r of lines.slice(i, i + len)) blocks.push({ type: 'p', c: [{ text: collapse(r) }] });
      hints.push({ code: 'table-unsure', text: 'Tabelle nicht erkannt – als Text übernommen.', at: t });
      i += len - 1;
      prevKind = 'table';
      prevLine = '';
      titleDone = true;
      continue;
    }

    const moreAfter = i < lastNonEmpty;
    const nextStartsBlock = next === null || next === '' || !startsLower(next);

    // Titel: die erste Zeile.
    if (!titleDone) {
      titleDone = true;
      if (t.length <= 60 && !NO_HEADING_END.test(t) && !knownHeaderLabel(t) && !isSpellLevelLine(t) && !isItemTypeLine(t)
        && !isListItem(t) && !featureHeading(t) && nextStartsBlock) {
        close();
        blocks.push({ type: 'h', level: 1, c: [{ text: t }] });
        prevKind = 'title';
        prevLine = t;
        continue;
      }
    }
    // Quellenzeile direkt unter einem Titel („Player’s Handbook“): Absatz mit `source`, keine Überschrift – sonst
    // hielte man den nächsten Titel nicht für den Anfang einer weiteren Unterklasse.
    const lastBlock = blocks[blocks.length - 1];
    if ((prevKind === 'title' || (prevKind === 'heading' && lastBlock?.type === 'h' && lastBlock.level < 3)) && isBookLine(t)) {
      close();
      blocks.push({ type: 'p', c: [{ text: t }], source: true });
      prevKind = 'text';
      prevLine = t;
      continue;
    }
    const feature = featureHeading(t);
    if (feature && t.length <= 60 && !/[.!?]$/.test(t)) {
      close();
      blocks.push({ type: 'h', level: 3, c: [{ text: t }] });
      prevKind = 'heading';
      prevLine = t;
      continue;
    }
    const item = isListItem(t);
    if (item) {
      const cur = current();
      if (cur && cur.kind === 'li' && cur.ordered === item.ordered) cur.items.push(item.text);
      else {
        close();
        open = { kind: 'li', ordered: item.ordered, items: [item.text] };
      }
      prevKind = 'text';
      prevLine = t;
      continue;
    }
    const label = knownHeaderLabel(t);
    if (label) {
      para('', labelled(t, label), true);
      prevLine = t;
      continue;
    }
    const lead = knownLead(t);
    if (lead) {
      para('', lead, true);
      prevLine = t;
      continue;
    }
    if (isSpellLevelLine(t) || isItemTypeLine(t) || isCategoryLine(t) || feature) {
      para(t, null, true);
      prevLine = t;
      continue;
    }
    const cur = current();
    const afterBreak = cur === null || prevKind === 'title' || prevKind === 'heading' || prevKind === 'table';
    const afterSpecial = cur !== null && cur.kind === 'p' && cur.special && !startsLower(t);
    const afterSentence = prevLine !== '' && SENTENCE_END.test(prevLine);
    const heading = headingCandidate(t) && moreAfter && (next === null || next === '' || !startsLower(next));
    // Nur nach einem Satzende (ohne Leerzeile): mitten im Absatz bricht ein Satz oft genau so um („Die Kreatur muss
    // dann einen erfolgreichen⏎Rettungswurf …“). Dann muss die Zeile wie eine Überschrift gebaut sein.
    if (heading && (afterBreak || afterSpecial || (afterSentence && titleCased(t)))) {
      close();
      blocks.push({ type: 'h', level: 2, c: [{ text: t }] });
      hints.push({ code: 'heading-unsure', text: `„${t}“ als Überschrift erkannt – bitte prüfen.`, at: t });
      prevKind = 'heading';
      prevLine = t;
      continue;
    }
    if (cur && cur.kind === 'li' && !afterBreak && (startsLower(t) || !SENTENCE_END.test(prevLine))) {
      cur.items[cur.items.length - 1] += ` ${t}`;
      prevLine = t;
      continue;
    }
    if (afterBreak || afterSpecial || (cur !== null && cur.kind === 'li') || (afterSentence && plainLead(t) !== null)) {
      para(t);
      prevLine = t;
      continue;
    }
    if (cur && cur.kind === 'p') {
      cur.text += ` ${t}`;
      prevLine = t;
      continue;
    }
    para(t);
    prevLine = t;
  }
  close();
  return { blocks, hints };
}
