/**
 * Fragen der Geschichte (nach Tomes „Arcanes“): eine Frage wird einmal angelegt und kann an vielen Stellen im
 * Text stehen. Jede Stelle zeigt und ändert denselben Eintrag – Text, Antwort und „Was folgt daraus?“.
 * Gespeichert werden die Fragen beim Projekt (Schlüssel „story“), im Text steht nur ein Baustein mit der ID.
 * Reine Rechnung; nichts hier schränkt ein.
 */
import { reviveIdeas, type Idea } from './ideas';
import { normalize } from './search';
import { addNote, replaceOwnLine, type LogChange, type LogStamp, type SessionLog } from './sessionLog';
import type { DocNode, Page, StoryKind } from './types';

/** Name des Bausteins im Text. */
export const QUESTION_NODE = 'question';

export type Answer = 'open' | 'yes' | 'no' | 'other';

export interface Question {
  id: string;
  text: string;
  answer: Answer;
  /** „Was folgt daraus?“ */
  note: string;
  createdAt: number;
  updatedAt: number;
}

/** Namen der Arten der Geschichte; ein leerer Name gilt als Vorgabe. */
export type StoryKindNames = Record<StoryKind, string>;

export const DEFAULT_KIND_NAMES: StoryKindNames = { act: 'Akt', chapter: 'Kapitel', scene: 'Szene' };

/** Alles, was der Bereich Geschichte beim Projekt speichert. */
export interface StoryData {
  questions: Question[];
  /** Wie Akt, Kapitel und Szene heißen. */
  kindNames: StoryKindNames;
  /** Ideen: schnell festgehaltene Einfälle, neueste zuerst (siehe domain/ideas). */
  ideas: Idea[];
}

export const EMPTY_STORY: StoryData = { questions: [], kindNames: DEFAULT_KIND_NAMES, ideas: [] };

/** Die vier Antworten in Anzeigereihenfolge. */
export const ANSWERS: readonly { answer: Answer; label: string }[] = [
  { answer: 'open', label: 'Offen' },
  { answer: 'yes', label: 'Ja' },
  { answer: 'no', label: 'Nein' },
  { answer: 'other', label: 'Anders' },
];

export const answerLabel = (answer: Answer): string => ANSWERS.find((a) => a.answer === answer)?.label ?? 'Offen';

/** Text einer Frage zum Anzeigen; ohne Text ein Platzhalter. */
export const questionTitle = (q: Pick<Question, 'text'>): string => q.text.trim() || 'Frage ohne Text';

export function getQuestion(story: StoryData, id: string | null | undefined): Question | undefined {
  return id ? story.questions.find((q) => q.id === id) : undefined;
}

/** Neue Frage, vorn in der Liste. Leerer Text oder schon vergebene ID: unverändert. */
export function createQuestion(story: StoryData, id: string, text: string, now: number): StoryData {
  const clean = text.trim();
  if (!clean || id === '' || story.questions.some((q) => q.id === id)) return story;
  return { ...story, questions: [{ id, text: clean, answer: 'open', note: '', createdAt: now, updatedAt: now }, ...story.questions] };
}

function change(story: StoryData, id: string, fn: (q: Question) => Question): StoryData {
  let changed = false;
  const questions = story.questions.map((q) => {
    if (q.id !== id) return q;
    const next = fn(q);
    if (next !== q) changed = true;
    return next;
  });
  return changed ? { ...story, questions } : story;
}

/** Text ändern. Ein leerer Text ist erlaubt (die Frage bleibt bestehen). */
export function renameQuestion(story: StoryData, id: string, text: string, now: number): StoryData {
  return change(story, id, (q) => (q.text === text ? q : { ...q, text, updatedAt: now }));
}

export function setAnswer(story: StoryData, id: string, answer: Answer, now: number): StoryData {
  return change(story, id, (q) => (q.answer === answer ? q : { ...q, answer, updatedAt: now }));
}

export function setNote(story: StoryData, id: string, note: string, now: number): StoryData {
  return change(story, id, (q) => (q.note === note ? q : { ...q, note, updatedAt: now }));
}

/** Klick auf eine Antwort: dieselbe noch einmal heißt „wieder offen“. */
export const toggledAnswer = (current: Answer, clicked: Answer): Answer => (current === clicked ? 'open' : clicked);

export function removeQuestion(story: StoryData, id: string): StoryData {
  return story.questions.some((q) => q.id === id) ? { ...story, questions: story.questions.filter((q) => q.id !== id) } : story;
}

/** Eine eben gelöschte Frage zurückholen – an ihre alte Stelle. */
export function restoreQuestion(story: StoryData, question: Question, index: number): StoryData {
  if (story.questions.some((q) => q.id === question.id)) return story;
  const at = Math.min(story.questions.length, Math.max(0, Math.round(index)));
  return { ...story, questions: [...story.questions.slice(0, at), question, ...story.questions.slice(at)] };
}

/** Fragen, deren Text alle Wörter der Suche enthält; ohne Suche alle. */
export function filterQuestions(story: StoryData, query: string): Question[] {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return story.questions;
  return story.questions.filter((q) => {
    const t = normalize(q.text);
    return words.every((w) => t.includes(w));
  });
}

// ── Wo steht eine Frage ────────────────────────────────────────────────────

/** IDs der Fragen in einem Text, mit Anzahl der Stellen. */
export function questionIdsIn(doc: DocNode): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (n: DocNode) => {
    if (n.type === QUESTION_NODE) {
      const id = n.attrs?.['questionId'];
      if (typeof id === 'string' && id !== '') out.set(id, (out.get(id) ?? 0) + 1);
    }
    n.content?.forEach(walk);
  };
  walk(doc);
  return out;
}

export interface QuestionUse {
  page: Page;
  /** null = Hauptseite, sonst der Reiter. */
  tabId: string | null;
  /** Wie oft die Frage in diesem Text steht. */
  count: number;
}

/** Für jede Frage: wo sie steht (alle Reiter; Seiten im Papierkorb nur mit `includeTrashed`). */
export function questionIndex(pages: Iterable<Page>, opts: { includeTrashed?: boolean } = {}): Map<string, QuestionUse[]> {
  const out = new Map<string, QuestionUse[]>();
  for (const page of pages) {
    if (page.deletedAt !== null && opts.includeTrashed !== true) continue;
    const texts: [string | null, DocNode][] = [[null, page.content], ...page.tabs.map((t): [string | null, DocNode] => [t.id, t.content])];
    for (const [tabId, doc] of texts) {
      for (const [id, count] of questionIdsIn(doc)) {
        const list = out.get(id) ?? [];
        list.push({ page, tabId, count });
        out.set(id, list);
      }
    }
  }
  for (const list of out.values()) list.sort((a, b) => a.page.title.localeCompare(b.page.title, 'de'));
  return out;
}

/** Wo die Frage steht. */
export function questionUses(pages: Iterable<Page>, id: string): QuestionUse[] {
  return questionIndex(pages).get(id) ?? [];
}

/** An wie vielen Stellen insgesamt. */
export const placeCount = (uses: readonly QuestionUse[]): number => uses.reduce((n, u) => n + u.count, 0);

/** Die Seiten, auf denen die Frage steht, ohne Doppelte. */
export function pagesOfUses(uses: readonly QuestionUse[]): Page[] {
  const out: Page[] = [];
  for (const u of uses) if (!out.includes(u.page)) out.push(u.page);
  return out;
}

/** Vor dem Löschen: an wie vielen Stellen die Frage steht – im Text und auf Seiten im Papierkorb. */
export function deletionCheck(pages: Iterable<Page>, id: string): { live: number; trashed: number; trashedPages: number } {
  const uses = questionIndex(pages, { includeTrashed: true }).get(id) ?? [];
  const live = uses.filter((u) => u.page.deletedAt === null);
  const trashed = uses.filter((u) => u.page.deletedAt !== null);
  return { live: placeCount(live), trashed: placeCount(trashed), trashedPages: pagesOfUses(trashed).length };
}

/** Text der Rückfrage vor dem Löschen; null = die Frage steht nirgends, löschen ohne Rückfrage. */
export function deletionText(check: { live: number; trashed: number; trashedPages: number }): string | null {
  if (check.live === 0 && check.trashed === 0) return null;
  const where: string[] = [];
  if (check.live > 0) where.push(`${usesText(check.live)} im Text`);
  if (check.trashed > 0) where.push(`auf ${check.trashedPages} ${check.trashedPages === 1 ? 'Seite' : 'Seiten'} im Papierkorb`);
  return `Die Frage steht ${where.join(' und ')}. Dort steht nach dem Löschen „Diese Frage gibt es nicht mehr.“ – auch wenn eine Seite aus dem Papierkorb zurückkommt. Die Stellen lassen sich einzeln aus dem Text nehmen.`;
}

// ── Kopien ─────────────────────────────────────────────────────────────────

/**
 * Seiten, die aus einer Vorlage entstehen oder kopiert werden, bekommen eigene Fragen: Jede Frage im kopierten
 * Text wird ein neuer Eintrag mit demselben Text und derselben Notiz, noch offen. Steht dieselbe Frage mehrmals in
 * den kopierten Seiten, teilen sich diese Stellen auch danach einen Eintrag. Fragen, die es nicht (mehr) gibt,
 * bleiben, wie sie sind. `only` wählt die Texte, die kopiert wurden (Hauptseite = null); ohne `only` alle.
 */
export function forkQuestions(
  pages: readonly Page[],
  story: StoryData,
  makeId: () => string,
  now: number,
  only?: (page: Page, tabId: string | null) => boolean,
): { pages: Page[]; story: StoryData } {
  const map = new Map<string, string>();
  const added: Question[] = [];
  const fork = (doc: DocNode): DocNode => {
    let changed = false;
    const walk = (n: DocNode): DocNode => {
      let node = n;
      if (n.type === QUESTION_NODE) {
        const id = n.attrs?.['questionId'];
        const source = typeof id === 'string' ? getQuestion(story, id) : undefined;
        if (source) {
          let next = map.get(source.id);
          if (next === undefined) {
            next = makeId();
            map.set(source.id, next);
            added.push({ id: next, text: source.text, answer: 'open', note: source.note, createdAt: now, updatedAt: now });
          }
          node = { ...n, attrs: { ...n.attrs, questionId: next } };
          changed = true;
        }
      }
      const original = node.content;
      if (original) {
        const kids = original.map(walk);
        if (kids.some((k, i) => k !== original[i])) node = { ...node, content: kids };
      }
      return node;
    };
    const out = walk(doc);
    return changed ? out : doc;
  };
  const out = pages.map((page) => {
    const content = !only || only(page, null) ? fork(page.content) : page.content;
    const tabs = page.tabs.map((t) => {
      if (only && !only(page, t.id)) return t;
      const c = fork(t.content);
      return c === t.content ? t : { ...t, content: c };
    });
    return content === page.content && tabs.every((t, i) => t === page.tabs[i]) ? page : { ...page, content, tabs };
  });
  return { pages: out, story: added.length === 0 ? story : { ...story, questions: [...added, ...story.questions] } };
}

/** Fragen, die nirgends im Text stehen. */
export function unusedQuestions(story: StoryData, pages: Iterable<Page>): Question[] {
  const index = questionIndex(pages);
  return story.questions.filter((q) => !index.has(q.id));
}

/** „an 1 Stelle“ / „an 3 Stellen“ / „steht nirgends“. */
export const usesText = (count: number): string => (count === 0 ? 'steht nirgends' : `an ${count} ${count === 1 ? 'Stelle' : 'Stellen'}`);

// ── Mitschrift ─────────────────────────────────────────────────────────────

/** „Frage: Verrät Mira die Gilde? – Ja“; „Offen“ gibt keine Zeile. */
export function answerLogText(question: Pick<Question, 'text'>, answer: Answer): string | null {
  if (answer === 'open') return null;
  return `Frage: ${questionTitle(question)} – ${answerLabel(answer)}`;
}

/** Läuft eine Session, kommt die neue Antwort als Zeile in die Mitschrift (mit Seite, wenn bekannt). */
export function logAnswer(log: SessionLog, stamp: LogStamp, question: Pick<Question, 'text'>, answer: Answer, pageId: string | null): SessionLog {
  if (log.runningId === null) return log;
  const text = answerLogText(question, answer);
  return text === null ? log : addNote(log, stamp, text, pageId);
}

/**
 * Die Antwort ändert sich während einer Session: Die Zeile dieser Session, die noch die alte Antwort nennt, geht
 * (nur wenn sie nie umgeschrieben wurde), die neue Antwort kommt als Zeile dazu – außer sie steht in dieser
 * Session schon da. So sagt die Mitschrift nie das Gegenteil der Frage und nichts doppelt.
 */
export function logAnswerChange(
  log: SessionLog,
  stamp: LogStamp,
  question: Pick<Question, 'text'>,
  from: Answer,
  to: Answer,
  pageId: string | null,
): LogChange {
  if (log.runningId === null || from === to) return { log, removed: null, added: false };
  const oldText = answerLogText(question, from);
  return replaceOwnLine(log, stamp, oldText === null ? null : (e) => e.text === oldText, answerLogText(question, to), pageId);
}

// ── Einlesen ───────────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Gespeicherte Fragen, Namen der Arten und Ideen lesen; Fehlendes wird zu Vorgaben, Unbrauchbares fällt weg, nie ein Fehler. */
export function reviveStory(raw: unknown): StoryData {
  const list = isRecord(raw) && Array.isArray(raw.questions) ? raw.questions : Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const questions: Question[] = [];
  for (const item of list) {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id === '' || seen.has(item.id)) continue;
    seen.add(item.id);
    const createdAt = num(item.createdAt, 0);
    questions.push({
      id: item.id,
      text: str(item.text),
      answer: ANSWERS.find((a) => a.answer === item.answer)?.answer ?? 'open',
      note: str(item.note),
      createdAt,
      updatedAt: num(item.updatedAt, createdAt),
    });
  }
  const names = isRecord(raw) ? reviveKindNames(raw.kindNames) : DEFAULT_KIND_NAMES;
  const ideas = isRecord(raw) ? reviveIdeas(raw.ideas) : [];
  return questions.length === 0 && names === DEFAULT_KIND_NAMES && ideas.length === 0 ? EMPTY_STORY : { questions, kindNames: names, ideas };
}

/** Namen der Arten lesen; Fehlendes oder Unbrauchbares wird zur Vorgabe. Gleich der Vorgabe: dieselbe Vorgabe. */
function reviveKindNames(raw: unknown): StoryKindNames {
  if (!isRecord(raw)) return DEFAULT_KIND_NAMES;
  const pick = (kind: StoryKind) => (typeof raw[kind] === 'string' ? (raw[kind] as string) : DEFAULT_KIND_NAMES[kind]);
  const names: StoryKindNames = { act: pick('act'), chapter: pick('chapter'), scene: pick('scene') };
  return names.act === DEFAULT_KIND_NAMES.act && names.chapter === DEFAULT_KIND_NAMES.chapter && names.scene === DEFAULT_KIND_NAMES.scene ? DEFAULT_KIND_NAMES : names;
}
