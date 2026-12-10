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

export interface Page {
  id: string;
  parentId: string | null;
  /** Reihenfolge unter Geschwistern (aufsteigend). */
  order: number;
  title: string;
  /** Name des Symbols (siehe ui/icons). */
  icon: string;
  isTemplate: boolean;
  hidden: boolean;
  /** Zeitpunkt des Verschiebens in den Papierkorb, sonst null. */
  deletedAt: number | null;
  /** Oberste Seite eines gelöschten Zweigs – nur diese zeigt der Papierkorb. */
  deletedRoot: boolean;
  /** Text des ersten Reiters „Hauptseite“. */
  content: DocNode;
  /** Weitere Reiter, in dieser Reihenfolge. */
  tabs: PageTab[];
  /** Seitenart: die Vorlage, aus der die Seite entstand (oder die später gewählt wurde). */
  kindId: string | null;
  banner: Banner | null;
  blocks: SidebarBlock[];
  createdAt: number;
  updatedAt: number;
}

export type Section = 'world' | 'templates';

export type DropPosition = 'before' | 'after' | 'inside';

export const EMPTY_DOC: DocNode = { type: 'doc', content: [{ type: 'paragraph' }] };
export const DEFAULT_ICON = 'file';
