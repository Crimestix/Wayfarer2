import type { PageMap } from './map';
import type { ScaleData } from './scale';
/** Ein Knoten im Text einer Seite (Aufbau wie bei TipTap/ProseMirror). */
export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

export interface Banner {
  /** Dateiname im Bilderordner der Kampagne. */
  file: string;
  /** Senkrechte Lage des Bildausschnitts, 0 = oben, 100 = unten. */
  offsetY: number;
}

export type MeterStyle = 'bar' | 'circle' | 'half' | 'gauge' | 'rating' | 'pips';

export interface FieldRow {
  id: string;
  name: string;
  value: string;
}

/** `sourceId`: der Block der Vorlage, aus dem dieser Block entstand (zum Angleichen). */
export type SidebarBlock = { sourceId?: string } & (
  | { id: string; kind: 'image'; file: string | null; caption: string }
  | { id: string; kind: 'fields'; rows: FieldRow[] }
  | { id: string; kind: 'meter'; style: MeterStyle; label: string; value: number; max: number }
  | ({ id: string; kind: 'scale' } & ScaleData)
);

/** Weiterer Reiter einer Seite (der erste Reiter „Hauptseite“ ist `Page.content`). */
export interface PageTab {
  id: string;
  name: string;
  content: DocNode;
  /** Kartenreiter: Kartenbild mit Pins. Fehlt bei Textreitern. */
  map?: PageMap;
}

/**
 * Verweis-Eintrag im Baum: dieselbe Seite erscheint zusätzlich unter einer anderen Seite.
 * Gespeichert an der Seite, die erscheint – ihr Zuhause (`parentId`) bleibt davon unberührt.
 */
export interface Placement {
  id: string;
  /** Die Seite, unter der der Eintrag steht. */
  parentId: string;
  /** Reihenfolge unter den Einträgen dieser Stelle (gemeinsam mit den echten Unterseiten). */
  order: number;
  /** Eigener Anzeigename; leer = Titel der Seite. */
  label: string;
  /** Reiter, den ein Klick öffnet; null = Hauptseite. */
  tabId: string | null;
}

export interface Page {
  id: string;
  parentId: string | null;
  /** Reihenfolge unter Geschwistern (aufsteigend). */
  order: number;
  title: string;
  /** Name des Symbols (siehe ui/icons). */
  icon: string;
  isTemplate: boolean;
  /** Seite im Bereich „Geschichte“ (nie zugleich Vorlage). */
  story: boolean;
  /** Spielstand einer Seite der Geschichte; null = noch nicht gespielt. */
  playState: PlayState | null;
  /** Unterseiten zur freien Wahl (true) oder der Reihe nach (false) – nur ein Hinweis, nichts wird erzwungen. */
  branching: boolean;
  /**
   * Art einer Seite der Geschichte (Akt, Kapitel, Szene); null = ohne Art. Gilt nur im Bereich Geschichte –
   * außerhalb bleibt der Wert stehen, wird aber nicht gezeigt.
   */
  storyKind: StoryKind | null;
  /** Kurzfassung: ein, zwei Sätze, worum es geht – getrennt vom ganzen Text. */
  summary: string;
  hidden: boolean;
  /** Zeitpunkt des Verschiebens in den Papierkorb, sonst null. */
  deletedAt: number | null;
  /** Oberste Seite eines gelöschten Zweigs – nur diese zeigt der Papierkorb. */
  deletedRoot: boolean;
  /** Text des ersten Reiters „Hauptseite“. */
  content: DocNode;
  /** Weitere Reiter, in dieser Reihenfolge. */
  tabs: PageTab[];
  /**
   * Arten der Seite: die Vorlagen, aus denen sie entstand oder die ihr zugewiesen wurden –
   * keine, eine oder mehrere. Eine Unterseite einer Vorlage ist eine Unterart (siehe domain/kinds).
   */
  kindIds: string[];
  /** Zweitnamen: weitere Namen, unter denen Suche und „@“ die Seite finden. */
  aliases: string[];
  /** „Erscheint auch unter“: weitere Stellen im Baum, an denen die Seite als Verweis-Eintrag steht. */
  placements: Placement[];
  banner: Banner | null;
  blocks: SidebarBlock[];
  createdAt: number;
  updatedAt: number;
}

export type Section = 'world' | 'story' | 'templates';

/** Spielstand einer Seite der Geschichte (null = noch nicht gespielt). */
export type PlayState = 'played' | 'skipped' | 'other';

/** Feste Arten der Geschichte; ihre Namen wählt der Spielleiter (Vorgabe: Akt, Kapitel, Szene). */
export type StoryKind = 'act' | 'chapter' | 'scene';

export type DropPosition = 'before' | 'after' | 'inside';

export const EMPTY_DOC: DocNode = { type: 'doc', content: [{ type: 'paragraph' }] };
export const DEFAULT_ICON = 'file';
