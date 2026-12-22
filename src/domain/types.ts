import type { PageMap } from './map';
import type { ScaleData } from './scale';
import type { PageTimeline } from './timelineTab';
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
  /** Zeitleistenreiter: Spuren mit Ereignissen. Fehlt bei Text- und Kartenreitern. */
  timeline?: PageTimeline;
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
  /** Eigener Bereich im Baum (Gruppe, Bestiarium …); null = Welt. Nie zugleich Vorlage oder Geschichte. */
  area: ShelfArea | null;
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
  /**
   * Aufenthalt: macht die Seite zu einer Person (oder etwas, das sich bewegt). null = kein Aufenthalt – die Seite ist
   * dann einfach dort, wo ihre Pins stehen, wird aber nicht als Person geführt (siehe domain/presence).
   */
  presence: Presence | null;
  /** Ort einer Seite der Geschichte: ein Pin auf einer Karte; null = ohne Pin (siehe domain/waits). */
  stage: PinRef | null;
  /** „Wartet bei“: Seite eines Orts oder einer Person, bei der diese Seite der Geschichte wartet. Nie zugleich `stage`. */
  waitsAt?: string;
  /** Zeitfenster einer Seite der Geschichte (Wochentage und Uhrzeit); null = jederzeit. */
  window: TimeWindow | null;
  /**
   * Herkunft einer übernommenen Seite (z. B. aus dem SRD 5.2.1) – unsichtbar, nur zum Wiedererkennen beim erneuten
   * Übernehmen. Fehlt bei allem, was der Spielleiter selbst anlegt; Kopien und Seiten aus Vorlagen erben sie nie.
   */
  origin?: PageOrigin;
  /**
   * „Für Spieler ausblenden“: die Seite und alle ihre Unterseiten gehen nie ins Regelpaket (domain/rulesPackage).
   * Fehlt = sichtbar, wenn der Bereich freigegeben wird.
   */
  playerHidden?: true;
  createdAt: number;
  updatedAt: number;
}

/**
 * `id`: feste Kennung des Eintrags in der Quelle (`srd-5.2.1:creatures:aboleth`). `hash`: Prüfsumme des Stands beim
 * Übernehmen (Titel, Zweitnamen, Text, Reiter, Seitenleiste) – gleicht die Seite ihr noch, hat der Spielleiter sie
 * nicht verändert und eine neue Übernahme darf sie auffrischen; sonst bleibt sie unberührt.
 */
export interface PageOrigin {
  source: 'srd-5.2.1';
  id: string;
  hash: string;
  /** Regelbausteine des SRD, die die Seite schon bekommen hat – ein von Hand gelöschter kommt nicht von selbst zurück. */
  had?: string[];
}

/** Ein Pin auf einer bestimmten Karte (Seite und Kartenreiter). */
export interface PinRef {
  mapPageId: string;
  mapTabId: string;
  pinId: string;
}

/**
 * Zeitfenster: an welchen Wochentagen (Nummern wie im Kalender, 0 = erster Wochentag; leer = jeden Tag) von wann bis
 * wann („HH:MM“). Liegt „bis“ vor „von“, geht das Fenster über Mitternacht; gleiche Zeiten = den ganzen Tag.
 */
export interface TimeWindow {
  days: number[];
  from: string;
  to: string;
}

/** Eine Zeile im Tagesablauf einer beweglichen Person: zu dieser Zeit an diesem Pin. */
export interface RoutineEntry extends TimeWindow {
  id: string;
  placePinId: string;
  mapPageId: string;
  mapTabId: string;
}

/**
 * Stationär = dort, wo die Pins der Seite stehen; beweglich = nach Tagesablauf (erste passende Zeile gilt).
 * `setAside`: der Tagesablauf, der beim Wechsel zu „stationär“ beiseitegelegt wurde – er kommt beim Wechsel zurück
 * zu „beweglich“ wieder (nie geht eine Zeile verloren).
 */
export type Presence = { mode: 'stationary'; setAside?: RoutineEntry[] } | { mode: 'moving'; routine: RoutineEntry[] };

/** Eigene Bereiche im Baum neben Welt, Geschichte und Vorlagen – normale Seiten, nur an eigener Stelle. */
export type ShelfArea = 'party' | 'bestiary' | 'items' | 'spells' | 'rules';

export type Section = 'world' | 'story' | 'templates' | ShelfArea;

/** Spielstand einer Seite der Geschichte (null = noch nicht gespielt). */
export type PlayState = 'played' | 'skipped' | 'other';

/** Feste Arten der Geschichte; ihre Namen wählt der Spielleiter (Vorgabe: Akt, Kapitel, Szene). */
export type StoryKind = 'act' | 'chapter' | 'scene';

export type DropPosition = 'before' | 'after' | 'inside';

export const EMPTY_DOC: DocNode = { type: 'doc', content: [{ type: 'paragraph' }] };
export const DEFAULT_ICON = 'file';
