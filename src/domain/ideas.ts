/**
 * Ideen der Geschichte (nach Tomes Eingangskorb): schnell festgehaltene Einfälle, die später in eine Szene wandern –
 * als Absatz am Ende ihres Textes oder als eigene neue Szene. Gespeichert beim Projekt (Schlüssel „story“).
 * Reine Rechnung; nichts hier schränkt ein, nichts geht verloren.
 */
import { mentionedIn } from './links';
import type { DocNode, Page } from './types';

export interface Idea {
  id: string;
  text: string;
  createdAt: number;
  updatedAt: number;
}

/** Alles, was Ideen trägt (die Daten der Geschichte). */
interface WithIdeas {
  ideas: Idea[];
}

/** Neue Idee, vorn in der Liste (neueste zuerst). Leerer Text oder schon vergebene ID: unverändert. */
export function addIdea<T extends WithIdeas>(story: T, id: string, text: string, now: number): T {
  const clean = text.trim();
  if (clean === '' || id === '' || story.ideas.some((i) => i.id === id)) return story;
  return { ...story, ideas: [{ id, text: clean, createdAt: now, updatedAt: now }, ...story.ideas] };
}

/** Text ändern; auch ein leerer Text bleibt stehen (gelöscht wird nur ausdrücklich). Gleicher Text: unverändert. */
export function editIdea<T extends WithIdeas>(story: T, id: string, text: string, now: number): T {
  let changed = false;
  const ideas = story.ideas.map((i) => {
    if (i.id !== id || i.text === text) return i;
    changed = true;
    return { ...i, text, updatedAt: now };
  });
  return changed ? { ...story, ideas } : story;
}

/** Idee herausnehmen; `removed` merkt Idee und Stelle fürs Zurücknehmen (null = gab es nicht). */
export function removeIdea<T extends WithIdeas>(story: T, id: string): { story: T; removed: { idea: Idea; index: number } | null } {
  const index = story.ideas.findIndex((i) => i.id === id);
  const idea = story.ideas[index];
  if (index < 0 || !idea) return { story, removed: null };
  return { story: { ...story, ideas: story.ideas.filter((i) => i.id !== id) }, removed: { idea, index } };
}

/** Eine herausgenommene Idee zurück an ihre alte Stelle. Gibt es sie schon: unverändert. */
export function restoreIdea<T extends WithIdeas>(story: T, idea: Idea, index: number): T {
  if (story.ideas.some((i) => i.id === idea.id)) return story;
  const at = Math.min(story.ideas.length, Math.max(0, Math.round(index)));
  return { ...story, ideas: [...story.ideas.slice(0, at), idea, ...story.ideas.slice(at)] };
}

/** Der Text einer Idee als Absatz; Zeilenumbrüche werden zu Umbrüchen im Absatz. */
export function ideaToParagraph(text: string): DocNode {
  const lines = text.trim().split(/\r?\n/);
  const content: DocNode[] = [];
  lines.forEach((line, i) => {
    if (i > 0) content.push({ type: 'hardBreak' });
    if (line !== '') content.push({ type: 'text', text: line });
  });
  return content.length === 0 ? { type: 'paragraph' } : { type: 'paragraph', content };
}

const isEmptyParagraph = (n: DocNode | undefined): boolean => n !== undefined && n.type === 'paragraph' && (n.content === undefined || n.content.length === 0);

/** Wo ein angehängter Absatz steht – genug, um ihn wieder herauszunehmen. */
export interface Appended {
  paragraph: DocNode;
  /** Stelle im Text (oberste Ebene). */
  at: number;
  /** Anzahl der Absätze (oberste Ebene) direkt nach dem Anhängen – zeigt, ob davor etwas dazukam oder wegfiel. */
  count: number;
  /** Der Absatz direkt davor (null = keiner) – eine verschobene Stelle zählt nur, wenn er dort noch davor steht. */
  before: DocNode | null;
  /** Der Absatz ersetzte einen leeren Absatz am Ende (der beim Zurücknehmen wiederkommt). */
  replacedEmpty: boolean;
}

/**
 * Absatz ans Ende des Textes. Ein leerer Absatz ganz am Ende (wie in jedem neuen Text) wird dabei ersetzt, sonst
 * stünde die Idee hinter einer leeren Zeile.
 */
export function appendParagraph(doc: DocNode, paragraph: DocNode): { doc: DocNode; appended: Appended } {
  const content = doc.content ?? [];
  const last = content[content.length - 1];
  if (isEmptyParagraph(last)) {
    const at = content.length - 1;
    return { doc: { ...doc, content: [...content.slice(0, at), paragraph] }, appended: { paragraph, at, count: content.length, before: content[at - 1] ?? null, replacedEmpty: true } };
  }
  return { doc: { ...doc, content: [...content, paragraph] }, appended: { paragraph, at: content.length, count: content.length + 1, before: last ?? null, replacedEmpty: false } };
}

/**
 * Ein Knoten in vergleichbarer Form: Attribute ohne Wert (wie `textAlign: null`, das der Editor beim Speichern an
 * jeden Absatz schreibt) fallen weg, die Reihenfolge der Schlüssel spielt keine Rolle.
 */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const v: unknown = (value as Record<string, unknown>)[key];
    if (v === null || v === undefined) continue;
    const c = canonical(v);
    // Ein leeres `attrs` (nach dem Weglassen der leeren Werte) zählt wie keines.
    if (key === 'attrs' && typeof c === 'object' && c !== null && Object.keys(c).length === 0) continue;
    out[key] = c;
  }
  return out;
}

/** Gleicher Absatz – Inhalt und Auszeichnung zählen, leere Attribute des Editors nicht. */
export function sameNode(a: DocNode | undefined, b: DocNode): boolean {
  return a !== undefined && JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/**
 * Nimmt einen angehängten Absatz wieder heraus – nur, wenn er noch genau so dasteht: an seiner Stelle, oder um so
 * viele Absätze verschoben, wie davor dazukamen oder wegfielen, und mit demselben Absatz davor. Ein gleich lautender
 * Absatz anderswo im Text wird nie angefasst. null = er ist verändert oder weg; dann bleibt der Text, wie er ist.
 */
export function removeAppended(doc: DocNode, appended: Appended): DocNode | null {
  const content = doc.content ?? [];
  const shifted = appended.at + (content.length - appended.count);
  const shiftedFits =
    shifted !== appended.at &&
    sameNode(content[shifted], appended.paragraph) &&
    (appended.before === null ? shifted === 0 : sameNode(content[shifted - 1], appended.before));
  const at = sameNode(content[appended.at], appended.paragraph) ? appended.at : shiftedFits ? shifted : -1;
  if (at < 0) return null;
  const rest = [...content.slice(0, at), ...content.slice(at + 1)];
  // Ersetzte er den leeren Absatz am Ende, kommt dieser wieder – ein Text ist nie ganz ohne Absatz.
  const back = appended.replacedEmpty && at === rest.length ? [...rest, { type: 'paragraph' }] : rest;
  return { ...doc, content: back.length === 0 ? [{ type: 'paragraph' }] : back };
}

/**
 * „Zurücknehmen“ nach dem Übernehmen einer Idee in eine Seite. `current`: die Seite jetzt (undefined = es gibt sie
 * nicht mehr). Steht der Absatz noch unverändert da, kommt er heraus und die Idee zurück. Wurde er inzwischen
 * umgeschrieben, bleibt er stehen – und die Idee bleibt draußen, sonst stünde derselbe Einfall zweimal da.
 * Gibt es die Seite nicht mehr, kommt die Idee zurück (ihr Text wäre sonst nirgends).
 */
export function undoTakeInto(current: Pick<Page, 'content'> | undefined, appended: Appended): { content: DocNode | null; restoreIdea: boolean } {
  if (!current) return { content: null, restoreIdea: true };
  const content = removeAppended(current.content, appended);
  return { content, restoreIdea: content !== null };
}

/**
 * „Zurücknehmen“ nach „Als Szene anlegen“: ganz entfernen nur, wenn die neue Seite unberührt ist – sie selbst
 * unverändert (`current === created`), ohne Unterseiten (auch keine im Papierkorb) und von keiner Seite verwiesen.
 * Sonst in den Papierkorb, damit nichts verloren geht und nichts ins Leere zeigt; schon gelöscht: nichts.
 */
export function undoSceneAction(created: Page, current: Page | undefined, pages: Iterable<Page>): 'remove' | 'trash' | 'none' {
  if (!current || current.deletedAt !== null) return 'none';
  if (current !== created) return 'trash';
  const list = [...pages];
  if (list.some((p) => p.parentId === created.id)) return 'trash';
  if (mentionedIn(list, created.id).length > 0) return 'trash';
  return 'remove';
}

/** Titel aus einer Idee: erste Zeile, höchstens etwa `max` Zeichen, an einer Wortgrenze gekürzt („…“). */
export function ideaTitle(text: string, max = 60): string {
  const line = (text.trim().split(/\r?\n/)[0] ?? '').trim().replace(/\s+/g, ' ');
  if (line.length <= max) return line;
  const cut = line.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  const head = (space >= Math.floor(max / 2) ? cut.slice(0, space) : line.slice(0, max)).replace(/[\s,;:.–-]+$/, '');
  return `${head} …`;
}

// ── Einlesen ───────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Gespeicherte Ideen lesen; Unbrauchbares fällt weg, doppelte IDs zählen einmal, nie ein Fehler. */
export function reviveIdeas(raw: unknown): Idea[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Idea[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id === '' || seen.has(item.id)) continue;
    seen.add(item.id);
    const createdAt = num(item.createdAt, 0);
    out.push({ id: item.id, text: typeof item.text === 'string' ? item.text : '', createdAt, updatedAt: num(item.updatedAt, createdAt) });
  }
  return out;
}
