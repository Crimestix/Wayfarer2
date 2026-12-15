/**
 * Geschichte: ein eigener Bereich im Baum für Handlung, Kapitel, Szenen und offene Fragen. Die Seiten dort sind
 * gewöhnliche Seiten (Text, Reiter, Seitenleiste, Verweise, Arten, Papierkorb) – dazu kommen nur der Spielstand
 * und der Hinweis, ob die Unterseiten der Reihe nach oder zur freien Wahl gespielt werden. Feste Ebenen gibt es
 * nicht: jede Seite der Geschichte kann Unterseiten haben, benannt vom Spielleiter.
 * Reine Rechnung; nichts hier schränkt ein, alles ist nur ein Hinweis.
 */
import { linkedIds } from './links';
import { displayTitle, pageDocs } from './pages';
import { DEFAULT_KIND_NAMES, getQuestion, questionIdsIn, type Question, type StoryData, type StoryKindNames } from './questions';
import { addNote, replaceOwnLine, type LogChange, type LogStamp, type SessionLog } from './sessionLog';
import { sectionOf, type TreeIndex } from './tree';
import { DEFAULT_ICON, type Page, type PlayState, type StoryKind } from './types';

/** Die vier Spielstände in Anzeigereihenfolge; `null` = noch nicht gespielt. */
export const PLAY_STATES: readonly { state: PlayState | null; label: string }[] = [
  { state: null, label: 'Noch nicht gespielt' },
  { state: 'played', label: 'Gespielt' },
  { state: 'skipped', label: 'Übersprungen' },
  { state: 'other', label: 'Anders gekommen' },
];

export function playStateLabel(state: PlayState | null): string {
  return PLAY_STATES.find((s) => s.state === state)?.label ?? 'Noch nicht gespielt';
}

/** Liegt die Seite im Bereich „Geschichte“? */
export const isStoryPage = (page: Pick<Page, 'isTemplate' | 'story'>): boolean => !page.isTemplate && page.story;

/** Spielstand setzen; gleich bleibender Stand gibt dieselbe Seite zurück. */
export function setPlayState(page: Page, state: PlayState | null, now: number): Page {
  return page.playState === state ? page : { ...page, playState: state, updatedAt: now };
}

/** Unterseiten der Reihe nach (false) oder zur freien Wahl (true). */
export function setBranching(page: Page, branching: boolean, now: number): Page {
  return page.branching === branching ? page : { ...page, branching, updatedAt: now };
}

/** Die beiden Wahlmöglichkeiten für die Unterseiten, in Anzeigereihenfolge. */
export const BRANCHING_CHOICES: readonly { branching: boolean; label: string }[] = [
  { branching: false, label: 'Unterseiten der Reihe nach' },
  { branching: true, label: 'Unterseiten zur freien Wahl' },
];

export interface OutlineItem {
  page: Page;
  state: PlayState | null;
  /** Art der Unterseite (Akt, Kapitel, Szene) oder null. */
  kind: StoryKind | null;
  /** Anzahl der direkten Unterseiten dieser Seite. */
  childCount: number;
}

export interface OutlineSummary {
  total: number;
  played: number;
  skipped: number;
  other: number;
  open: number;
}

export interface StoryOutline {
  items: OutlineItem[];
  summary: OutlineSummary;
  /** Die Unterseiten sind zur freien Wahl. */
  branching: boolean;
}

/** Inhalt einer Seite der Geschichte: ihre direkten Unterseiten mit Spielstand, dazu die Zählung. */
export function storyOutline(tree: TreeIndex, pageId: string): StoryOutline {
  const page = tree.get(pageId);
  const empty: StoryOutline = { items: [], summary: summarize([]), branching: page?.branching ?? false };
  if (!page || page.deletedAt !== null) return empty;
  const section = sectionOf(page);
  const items = tree.children(page.id, section).map((child) => ({ page: child, state: child.playState, kind: storyKindOf(child), childCount: tree.children(child.id, section).length }));
  return { items, summary: summarize(items.map((i) => i.state)), branching: page.branching };
}

export function summarize(states: readonly (PlayState | null)[]): OutlineSummary {
  const out: OutlineSummary = { total: states.length, played: 0, skipped: 0, other: 0, open: 0 };
  for (const s of states) {
    if (s === 'played') out.played++;
    else if (s === 'skipped') out.skipped++;
    else if (s === 'other') out.other++;
    else out.open++;
  }
  return out;
}

/** „3 gespielt · 1 übersprungen · 3 offen“ – Teile mit null fehlen; ohne Unterseiten leer. */
export function summaryText(summary: OutlineSummary): string {
  const parts: [number, string][] = [
    [summary.played, 'gespielt'],
    [summary.skipped, 'übersprungen'],
    [summary.other, 'anders gekommen'],
    [summary.open, 'offen'],
  ];
  return parts
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}`)
    .join(' · ');
}

/** Text der Zeile, die die Mitschrift schreibt, wenn eine Seite der Geschichte gespielt wurde. */
export const playedText = (title: string): string => `Gespielt: ${displayTitle({ title })}`;

/**
 * Eine Seite der Geschichte wurde als gespielt markiert: läuft eine Session, kommt eine Zeile in die Mitschrift,
 * die die Seite nennt (sie erscheint damit unter „In der Mitschrift“ der Seite). Ohne laufende Session bleibt die
 * Mitschrift, wie sie ist.
 */
export function logPlayed(log: SessionLog, stamp: LogStamp, page: Pick<Page, 'id' | 'title'>): SessionLog {
  if (log.runningId === null) return log;
  return addNote(log, stamp, playedText(page.title), page.id);
}

/**
 * Der Spielstand ändert sich während einer Session. Wird die Seite „Gespielt“, kommt eine Zeile dazu (nicht zweimal
 * in derselben Session). Wird „Gespielt“ zurückgesetzt, geht die „Gespielt“-Zeile dieser Session wieder – nur wenn
 * sie nie umgeschrieben wurde. So sagt die Mitschrift nie das Gegenteil der Seite.
 */
export function logPlayStateChange(
  log: SessionLog,
  stamp: LogStamp,
  page: Pick<Page, 'id' | 'title'>,
  from: PlayState | null,
  to: PlayState | null,
): LogChange {
  if (log.runningId === null || from === to) return { log, removed: null, added: false };
  const old = from === 'played' ? (e: { pageId: string | null; text: string }) => e.pageId === page.id && e.text.startsWith('Gespielt: ') : null;
  return replaceOwnLine(log, stamp, old, to === 'played' ? playedText(page.title) : null, page.id);
}

// ── Arten: Akt, Kapitel, Szene ─────────────────────────────────────────────

/** Die drei Arten in Anzeigereihenfolge. */
export const STORY_KINDS: readonly StoryKind[] = ['act', 'chapter', 'scene'];

/** Name einer Art, wie der Spielleiter sie nennt; ein leerer Name gilt als Vorgabe. */
export function kindName(names: StoryKindNames, kind: StoryKind): string {
  const name = (names[kind] ?? '').trim();
  return name === '' ? DEFAULT_KIND_NAMES[kind] : name;
}

/** Namen der Arten ändern; gleich bleibender Name gibt dieselben Daten zurück. */
export function setKindName(story: StoryData, kind: StoryKind, name: string): StoryData {
  if (story.kindNames[kind] === name) return story;
  return { ...story, kindNames: { ...story.kindNames, [kind]: name } };
}

/** Die Art, die gilt: nur im Bereich Geschichte; außerhalb ruht der gespeicherte Wert. */
export function storyKindOf(page: Pick<Page, 'isTemplate' | 'story' | 'storyKind'>): StoryKind | null {
  return isStoryPage(page) ? page.storyKind : null;
}

/** Art setzen (null = ohne Art); gleich bleibende Art gibt dieselbe Seite zurück. */
export function setStoryKind(page: Page, kind: StoryKind | null, now: number): Page {
  return page.storyKind === kind ? page : { ...page, storyKind: kind, updatedAt: now };
}

/** Kurzfassung setzen (die Felder schreiben sie einzeilig, siehe `oneLineSummary`). Gleicher Text gibt dieselbe Seite zurück. */
export function setSummary(page: Page, summary: string, now: number): Page {
  return page.summary === summary ? page : { ...page, summary, updatedAt: now };
}

/**
 * Arten, die unter einer Seite angeboten werden, die natürlichste zuerst. Ganz oben (oder unter einer Seite ohne
 * Art): Akt, Kapitel, Szene; unter einem Akt: Kapitel, Szene; unter Kapitel und Szene: Szene. Nur ein Vorschlag –
 * die Art lässt sich jederzeit ändern, jede Schachtelung bleibt möglich.
 */
export function suggestedChildKind(parentKind: StoryKind | null): StoryKind[] {
  switch (parentKind) {
    case null:
      return ['act', 'chapter', 'scene'];
    case 'act':
      return ['chapter', 'scene'];
    case 'chapter':
    case 'scene':
      return ['scene'];
  }
}

/**
 * Welche Art beim schnellen Anlegen einer Unterseite zuerst angeboten wird: die Art der letzten vorhandenen
 * Unterseite (auch „ohne Art“ – so passen neue Seiten zu älteren); ohne Unterseiten der natürlichste Vorschlag.
 */
export function firstChildKind(parentKind: StoryKind | null, childKinds: readonly (StoryKind | null)[]): StoryKind | null {
  if (childKinds.length > 0) return childKinds[childKinds.length - 1] ?? null;
  return suggestedChildKind(parentKind)[0] ?? null;
}

/** Eine Kurzfassung ist eine Zeile: Zeilenumbrüche werden zu Leerzeichen – überall gleich, beim Tippen wie beim Anlegen. */
export function oneLineSummary(text: string): string {
  return text.replace(/[ \t]*\r?\n[ \t]*/g, ' ');
}

/** Symbol je Art (Name aus ui/icons). */
export const KIND_ICONS: Record<StoryKind, string> = { act: 'book-open', chapter: 'bookmark', scene: 'clapperboard' };

/** Symbol einer Seite: ein selbst gewähltes Symbol gewinnt; sonst zeigt eine Seite der Geschichte ihre Art. */
export function storyIcon(page: Pick<Page, 'icon' | 'isTemplate' | 'story' | 'storyKind'>): string {
  const kind = storyKindOf(page);
  return kind !== null && page.icon === DEFAULT_ICON ? KIND_ICONS[kind] : page.icon;
}

/**
 * Platzhalter der Kurzfassung, mit dem Namen der Art – ohne Artikel, damit jeder selbst gewählte Name passt
 * („Episode: worum geht es?“).
 */
export function summaryPlaceholder(names: StoryKindNames, kind: StoryKind | null): string {
  return kind === null ? 'Worum geht es? (ein, zwei Sätze)' : `${kindName(names, kind)}: worum geht es? (ein, zwei Sätze)`;
}

// ── Wer und was ist beteiligt ──────────────────────────────────────────────

export interface Participants {
  /** Seiten der Welt, die im Text mit „@“ genannt sind – in der Reihenfolge der ersten Nennung. */
  world: Page[];
  /** Verweise auf andere Seiten der Geschichte. */
  story: Page[];
}

/**
 * Wer und was in einer Seite vorkommt: alle mit „@“ verwiesenen Seiten aus allen Reitern, ohne Doppelte, in der
 * Reihenfolge der ersten Nennung. Ohne die Seite selbst, ohne Seiten im Papierkorb und ohne Vorlagen.
 */
export function participants(page: Page, get: (id: string) => Page | undefined): Participants {
  const out: Participants = { world: [], story: [] };
  const seen = new Set<string>([page.id]);
  for (const doc of pageDocs(page)) {
    for (const id of linkedIds(doc)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const target = get(id);
      if (!target || target.deletedAt !== null) continue;
      const section = sectionOf(target);
      if (section === 'world') out.world.push(target);
      else if (section === 'story') out.story.push(target);
    }
  }
  return out;
}

/** Fragen, die im Text der Seite stehen (alle Reiter) und noch offen sind – in der Reihenfolge im Text. */
export function openQuestionsOf(page: Page, story: StoryData): Question[] {
  const out: Question[] = [];
  const seen = new Set<string>();
  for (const doc of pageDocs(page)) {
    for (const id of questionIdsIn(doc).keys()) {
      if (seen.has(id)) continue;
      seen.add(id);
      const q = getQuestion(story, id);
      if (q && q.answer === 'open') out.push(q);
    }
  }
  return out;
}

// ── Gliederung: die ganze Geschichte von oben nach unten ───────────────────

export interface OutlineNode {
  page: Page;
  /** Art der Seite (Akt, Kapitel, Szene) oder null. */
  kind: StoryKind | null;
  state: PlayState | null;
  children: OutlineNode[];
  /** Spielstände der Seiten ganz unten in diesem Zweig (ohne eigene Unterseiten) – die eigentlich gespielten Stücke. */
  progress: OutlineSummary;
}

/**
 * Die ganze Geschichte als Baum: oberste Seiten zuerst, Unterseiten in ihrer Reihenfolge. Nur echte Unterseiten
 * (keine Verweis-Einträge), ohne Papierkorb. Jede Schachtelung ist erlaubt – die Art bestimmt nur das Aussehen.
 */
export function storyTree(tree: TreeIndex): OutlineNode[] {
  const seen = new Set<string>();
  const build = (page: Page): OutlineNode => {
    seen.add(page.id);
    const children = tree
      .children(page.id, 'story')
      .filter((c) => !seen.has(c.id))
      .map(build);
    return { page, kind: storyKindOf(page), state: page.playState, children, progress: summarize(children.flatMap(leafStates)) };
  };
  return tree.children(null, 'story').map(build);
}

function leafStates(node: OutlineNode): (PlayState | null)[] {
  return node.children.length === 0 ? [node.state] : node.children.flatMap(leafStates);
}

/** Stand der ganzen Geschichte: alle untersten Seiten (eine oberste Seite ohne Unterseiten zählt selbst). */
export function storyProgress(nodes: readonly OutlineNode[]): OutlineSummary {
  return summarize(nodes.flatMap(leafStates));
}

/**
 * „2 von 5 gespielt“ (dazu „· 1 übersprungen“); „Anders gekommen“ zählt als gespielt. Ohne Unterseiten leer.
 */
export function progressText(summary: OutlineSummary): string {
  if (summary.total === 0) return '';
  const played = summary.played + summary.other;
  const skipped = summary.skipped > 0 ? ` · ${summary.skipped} übersprungen` : '';
  return `${played} von ${summary.total} gespielt${skipped}`;
}

/** Alle IDs der Gliederung, Eltern vor Kindern. */
export function outlineIds(nodes: readonly OutlineNode[]): string[] {
  return nodes.flatMap((n) => [n.page.id, ...outlineIds(n.children)]);
}

/**
 * Wohin eine Idee als neue Szene kommt: ans Ende des gewählten Akts, sonst des letzten Akts der Geschichte (auch
 * tiefer geschachtelt, etwa unter einer Seite „Kampagne“); gibt es keinen Akt, auf die oberste Ebene (null).
 * Ein gewählter Akt im Papierkorb oder außerhalb der Geschichte zählt nicht.
 */
export function sceneTargetFor(tree: TreeIndex, selectedActId: string | null): Page | null {
  const selected = selectedActId ? tree.get(selectedActId) : undefined;
  if (selected && selected.deletedAt === null && storyKindOf(selected) === 'act') return selected;
  const acts: Page[] = [];
  const walk = (nodes: readonly OutlineNode[]) => {
    for (const n of nodes) {
      if (n.kind === 'act') acts.push(n.page);
      walk(n.children);
    }
  };
  walk(storyTree(tree));
  return acts[acts.length - 1] ?? null;
}
