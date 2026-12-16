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
import { featureHeading, HEADER_LABELS, isCategoryLine, isItemTypeLine, isKnownLabel, isSpellLevelLine, plainLead } from './pastePlain';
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
  return blocks.slice(0, n + 1).filter((b) => b.type === 'p').slice(0, n).map((b) => blockText(b));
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
  const dot = /^([^.]{1,60})\.\s+(\S.*)$/u.exec(body);
  if (dot?.[1] && dot[2]) return { level, name: dot[1].trim(), rest: { type: 'p', c: [{ text: dot[2] }] } };
  return { level, name: body.replace(/[.:]$/, '').trim(), rest: null };
}

function splitByHeadings(blocks: readonly PasteBlock[]): Split {
  const heads = blocks.map((b, i) => ({ b, i })).filter((x): x is { b: Extract<PasteBlock, { type: 'h' }>; i: number } => x.b.type === 'h');
  const leveled = heads.filter((h) => featureHeading(inlineText(h.b.c)) !== null);
  let starts: number[];
  if (leveled.length) {
    const first = leveled[0];
    const partLevel = first?.b.level ?? 3;
    starts = heads.filter((h) => h.i >= (first?.i ?? 0) && h.b.level <= partLevel).map((h) => h.i);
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
  const parts = starts.map((s, k) => {
    const h = blocks[s];
    const text = h && h.type === 'h' ? inlineText(h.c) : '';
    const fh = featureHeading(text);
    return {
      name: fh ? fh.name : text.replace(/[.:]$/, '').trim(),
      level: fh ? fh.level : null,
      style: 'heading' as const,
      blocks: blocks.slice(s + 1, starts[k + 1] ?? blocks.length),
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
  if (kind === 'class' || kind === 'subclass') return splitByHeadings(blocks);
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

// ---------------------------------------------------------------- Art erkennen

const FEAT_LINE = /^(?:origin|general|fighting style|epic boon)\s+feat\b|^(?:herkunftstalent|allgemeines talent|kampfstil-talent|epische gabe)\b/iu;
const CLASS_TABLE_HEAD = /class features|klassenmerkmale/iu;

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

interface Detected {
  kind: PasteKind;
  sure: Confidence;
  hint: PasteHint | null;
}

const KIND_UNSURE: PasteHint = { code: 'kind-unsure', text: 'Art nicht sicher erkannt – bitte prüfen.' };
const KIND_WEAK: PasteHint = { code: 'kind-unsure', text: 'Sieht teilweise nach einem Regeltext aus – Art bitte prüfen.' };

function detectKind(title: string, blocks: readonly PasteBlock[]): Detected {
  const first = leadTexts(blocks);
  const spellLine = first.some(isSpellLevelLine);
  const spellHeaders = countLabels(blocks.slice(0, 10), HEADER_LABELS.spell);
  if (spellLine && spellHeaders >= 2) return { kind: 'spell', sure: 'sure', hint: null };
  if (spellLine || spellHeaders >= 3) return { kind: 'spell', sure: 'unsure', hint: KIND_UNSURE };

  if (first.some((t) => subclassLine(t) !== null)) return { kind: 'subclass', sure: 'sure', hint: null };
  const minLevel = minPartLevel(blocks);
  if (SUBCLASS_TITLE.test(title) && minLevel !== null && minLevel >= 2) return { kind: 'subclass', sure: 'sure', hint: null };

  if (hasClassMarks(title, blocks)) return { kind: 'class', sure: 'sure', hint: null };
  if (first.some((t) => FEAT_LINE.test(t))) return { kind: 'feat', sure: 'sure', hint: null };
  if (countLabels(blocks, HEADER_LABELS.background) >= 2) return { kind: 'background', sure: 'sure', hint: null };
  if (countLabels(blocks, HEADER_LABELS.species) >= 2) return { kind: 'species', sure: 'sure', hint: null };
  if (first.some(isItemTypeLine)) return { kind: 'item', sure: 'sure', hint: null };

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
}

function entryStarts(blocks: readonly PasteBlock[]): number[] {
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
  return [...starts].sort((a, b) => a - b);
}

function rawEntries(blocks: readonly PasteBlock[]): RawEntry[] {
  const starts = entryStarts(blocks);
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
    out.push({
      title: head ? blockText(head) : '',
      blocks: blocks.slice(s + 1, starts[k + 1] ?? blocks.length),
      loose: false,
    });
  });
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

export function pasteEntries(doc: PasteDoc): PasteEntry[] {
  if (!doc.blocks.length) return [];
  const raws = rawEntries(doc.blocks);
  const texts = raws.map((r) => entryText(r.title, r.blocks));
  // Gliederungs-Hinweise mit Ortsangabe gehören zu dem Eintrag, in dem diese Stelle steht; die übrigen (entfernte
  // Fußzeilen, Sprache) zum ersten Eintrag, damit die Vorschau sie zeigt.
  const placed = doc.hints.map((h) => {
    const at = h.at ? texts.findIndex((t) => t.includes(h.at ?? '')) : -1;
    return at >= 0 ? at : 0;
  });
  return raws.map((raw, index) => {
    const hints: PasteHint[] = [];
    let kind: PasteKind = 'page';
    let kindSure: Confidence = 'sure';
    if (raw.loose) addHint(hints, LOOSE_HINT);
    else {
      const d = detectKind(raw.title, raw.blocks);
      kind = d.kind;
      kindSure = d.sure;
      if (d.hint) addHint(hints, d.hint);
    }
    const { lang, hint } = langOf(raw.title, raw.blocks, doc);
    if (hint) addHint(hints, hint);
    doc.hints.forEach((h, k) => {
      // Die Sprache bestimmt jeder Eintrag selbst (langOf); der Hinweis des ganzen Texts gälte sonst fälschlich dem ersten.
      if (h.code === 'lang-unsure') return;
      if (placed[k] === index) addHint(hints, h);
    });
    const { intro, parts } = splitFor(kind, raw.blocks);
    return {
      key: `e${index}`,
      kind,
      kindSure,
      title: raw.title.replace(/\s+/g, ' ').trim(),
      lang,
      blocks: raw.blocks,
      intro,
      parts,
      parentName: parentFor(kind, raw.blocks),
      hints,
    };
  });
}

/**
 * Art umstellen (Spielleiter): `kind` setzen, `kindSure: 'sure'`, Teile und `parentName` für die neue Art neu
 * bestimmen, Hinweis `kind-unsure` entfernen. Bausteine bleiben unverändert.
 */
export function retypeEntry(entry: PasteEntry, kind: PasteKind): PasteEntry {
  const { intro, parts } = splitFor(kind, entry.blocks);
  return {
    ...entry,
    kind,
    kindSure: 'sure',
    intro,
    parts,
    parentName: parentFor(kind, entry.blocks),
    hints: entry.hints.filter((h) => h.code !== 'kind-unsure'),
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
