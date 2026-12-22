/**
 * „Aus Text übernehmen …“ (Einfüge-Import): gemeinsame Typen. Vertrag in docs/einfuege-import.md.
 *
 * Der Spielleiter markiert und kopiert selbst Text (D&D Beyond: text/html; PDF: nur text/plain) und fügt ihn ein.
 * Weltwerk macht daraus NEUE Seiten wie beim SRD-Import – nie wird bestehender Text verändert, nie etwas
 * überschrieben, unsicher Erkanntes ist ein Hinweis, alles bleibt vor dem Anlegen änderbar.
 *
 * Kette (alles reine Funktionen):
 *   Zwischenablage ──(UI: DOMParser → htmlTreeFromDom)──▶ PasteHtmlNode
 *   pasteParse(html | null, text)                 ──▶ PasteDoc         (KERN-A, pasteParse.ts)
 *   pasteEntries(doc)                             ──▶ PasteEntry[]     (KERN-A, pasteEntries.ts)
 *   inferRules(entry)                             ──▶ PasteInference   (KERN-B, pasteRules.ts)
 *   entryToPages(entry, ctx)                      ──▶ PasteDraftSet    (KERN-B, pastePages.ts)
 *   planPasteImport(sets, choices, ctx)           ──▶ PastePlan        (KERN-B, pastePlan.ts)
 *   UI: ws.put(plan.pages, { immediate: true }) – ein Schritt; Zurücknehmen = undoPasteImport (Papierkorb).
 *
 * Diese Datei gehört dem Vertrag: Änderungen nur in Absprache (siehe Besitzliste in docs/einfuege-import.md).
 */
import type { Ref } from './rooms';
import type { Choice, Effect, RuleBlock } from './ruleBlocks';
import type { StatField, StatValue } from './stats';
import type { DocNode, Page, ShelfArea, SidebarBlock } from './types';

// ---------------------------------------------------------------- 1. Rohes HTML als schlichter Baum

/**
 * HTML der Zwischenablage als schlichter Baum – ohne DOM-Abhängigkeit im Kern. Das UI baut ihn mit `DOMParser`
 * (htmlTreeFromDom), Tests mit jsdom oder von Hand. Tags klein geschrieben; `attrs` nur, was die Gliederung braucht
 * (`style`, `colspan`, `rowspan`, `class`); Kommentare, `<script>`, `<style>`, `<head>` fehlen schon hier.
 */
export type PasteHtmlNode =
  | { t: 'text'; text: string }
  | { t: 'el'; tag: string; attrs: Record<string, string>; children: PasteHtmlNode[] };

// ---------------------------------------------------------------- 2. Zwischenformat (Gliederung)

/** Ein Stück Text im Fluss: schlicht, fett, kursiv oder beides. Nachbarn mit gleichen Marken sind schon verschmolzen. */
export interface PasteInline {
  text: string;
  b?: true;
  i?: true;
}

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Bausteine der Gliederung. Leere Absätze gibt es nicht (Leerzeilen weg); Text ist schon geheilt (PDF-Umbrüche,
 * Trennstriche, doppelte Leerzeichen, Kopf-/Fußzeilen). Listen: je Punkt eine Folge von Bausteinen (verschachtelt
 * erlaubt). Tabelle: alle Zeilen gleich breit (aufgefüllt), `head` = Kopfzeile oder null.
 */
export type PasteBlock =
  /** `sub`: Überschrift aus einer Unterklassen-Kopfzeile von D&D Beyond (`hgroup.subitems-list-details-header`). */
  | { type: 'h'; level: HeadingLevel; c: PasteInline[]; sub?: true }
  /** `source`: Quellenzeile in einer `hgroup` direkt unter dem Titel („Player’s Handbook“). */
  | { type: 'p'; c: PasteInline[]; source?: true }
  | { type: 'ul' | 'ol'; items: PasteBlock[][] }
  | { type: 'table'; caption?: string; head: PasteInline[][] | null; rows: PasteInline[][][] };

export type PasteLang = 'en' | 'de';
/** `markdown`: Markdown-Datei (Großimport aus Dateien, pasteMarkdown.ts). */
export type PasteSource = 'html' | 'text' | 'markdown';

/** Sicherheit einer Erkennung: sicher (deutliches Muster) oder unsicher (Hinweis zeigen, Spielleiter prüft). */
export type Confidence = 'sure' | 'unsure';

/** Feste Kennungen der Hinweise (Text dazu deutsch in `PasteHint.text`). */
export type PasteHintCode =
  /** Art geraten (kein deutliches Muster). */
  | 'kind-unsure'
  /** Sprache nicht eindeutig. */
  | 'lang-unsure'
  /** PDF: Kopf-/Fußzeilen oder Seitenzahlen entfernt. */
  | 'pdf-cleaned'
  /** PDF: Tabelle aus Spalten geraten – bitte prüfen; oder nicht erkannt und als Absätze übernommen. */
  | 'table-unsure'
  /** PDF: Überschrift geraten (kein Fettdruck vorhanden). */
  | 'heading-unsure'
  /** Nutzungen („einmal pro Langer Rast“ …) nicht sicher gedeutet. */
  | 'uses-unsure'
  /** Heilwirkung (Würfel, Vorrat, Klassenstufe) nicht sicher gedeutet oder ohne Aktionsart. */
  | 'heal-unsure'
  /** Aktionsart nicht sicher gedeutet. */
  | 'activation-unsure'
  /** Ein Regelfeld nicht gefunden – Vorgabe gelassen (z. B. Größe, Trefferwürfel). */
  | 'field-missing'
  /** Ein Regelfeld unsicher gedeutet. */
  | 'field-unsure'
  /** Es gibt schon eine Seite mit gleichem Titel. */
  | 'duplicate'
  /** Keine passende Elternseite (Klasse einer Unterklasse, Gruppe …) gefunden – Ziel ist oben im Bereich. */
  | 'parent-missing'
  /** Feldliste aus dem SRD fehlt in der Kampagne – Werte stehen als Felder in der Seitenleiste. */
  | 'fieldset-missing'
  /** Text, der zu keinem Eintrag gehört (vor dem ersten Titel), ist als eigene Seite erkannt. */
  | 'loose-text'
  /** Abschnitt eines Kapitels (Überschrift höher als die Einträge davor) ist als eigene Seite erkannt. */
  | 'section'
  /** Der Eintrag ist fast nur eine Liste von Namen (Zauber- oder Gegenstandsliste) – kein ganzer Regeltext. */
  | 'list-only'
  /** Markdown: Kommentare (Obsidian `%%…%%`, HTML `<!-- … -->`) – dort verborgen, oft private Notizen – nicht übernommen. */
  | 'comment-dropped'
  /** Unterklasse im Aufbau der Regeln 2014 (Stufe 1/2 gilt ab 3, Merkmal doppelt zu 2024) – nur zur Kenntnis. */
  | 'older-rules';

export interface PasteHint {
  code: PasteHintCode;
  /** Ruhiger deutscher Satz für die Vorschau. */
  text: string;
  /** Worauf sich der Hinweis bezieht (Feld- oder Teilname), leer = der ganze Eintrag. */
  at?: string;
}

export interface PasteDoc {
  source: PasteSource;
  lang: PasteLang;
  langSure: Confidence;
  blocks: PasteBlock[];
  /** Hinweise der Gliederung (PDF-Bereinigung, Tabellen …). */
  hints: PasteHint[];
}

// ---------------------------------------------------------------- 3. Einträge

/** Erkannte Art. `item` = Gegenstand oder magischer Gegenstand; `page` = schlichte Seite ohne Regelbaustein. */
export type PasteKind = 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'spell' | 'item' | 'page';

export const PASTE_KINDS: readonly PasteKind[] = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item', 'page'];

export const PASTE_KIND_NAMES: Record<PasteKind, string> = {
  class: 'Klasse',
  subclass: 'Unterklasse',
  species: 'Spezies',
  background: 'Hintergrund',
  feat: 'Talent',
  spell: 'Zauber',
  item: 'Gegenstand',
  page: 'Seite',
};

/**
 * Ein benannter Teil eines Eintrags: Merkmal einer Unterklasse/Klasse („Level 3: Kindled Fury“ / „Stufe 3: …“),
 * Merkmal einer Spezies („***Darkvision.*** …“), Vorteil eines Talents. `level` nur, wenn gedruckt; `style` sagt,
 * woran er erkannt wurde (Überschrift oder fetter Anfang eines Absatzes). `blocks` ohne die Überschrift; beim fetten
 * Anfang beginnt der erste Absatz mit dem Rest des Satzes (der Name selbst ist entfernt).
 */
export interface PastePart {
  name: string;
  level: number | null;
  style: 'heading' | 'lead';
  blocks: PasteBlock[];
}

export interface PasteEntry {
  /** Kennung innerhalb einer Übernahme (`e0`, `e1` …), stabil für dieselbe Eingabe. */
  key: string;
  kind: PasteKind;
  kindSure: Confidence;
  /** Titel wie gedruckt (ohne Marken, Leerraum geglättet). */
  title: string;
  lang: PasteLang;
  /** Alle Bausteine des Eintrags ohne die Titelzeile. */
  blocks: PasteBlock[];
  /** Was vor dem ersten Teil steht (Einleitung, Spalten-/Kopfzeilen wie „Casting Time: …“). */
  intro: PasteBlock[];
  /** Benannte Teile in Reihenfolge (leer bei Zauber, Gegenstand, Seite). */
  parts: PastePart[];
  /**
   * Gedruckter Hinweis auf eine Elternseite: Unterklasse → Name der Klasse („Barbarian Subclass“ → „Barbarian“,
   * „Unterklasse des Barbaren“ → „Barbar“), sonst null. Die Seite sucht KERN-B (entryToPages).
   */
  parentName: string | null;
  /** 'unsure': die Klasse ist nur aus dem Text geschlossen (Häufigkeit, Geschwister) – das Ziel gilt dann als unsicher. */
  parentSure?: Confidence;
  /**
   * Klasse aus dem Zusammenhang des Einfügens (nicht aus dem Eintrag selbst): eine Überschrift „X Subclasses“ /
   * „X-Unterklassen“ davor oder die ganze Klassenseite im selben Einfügen. Bei der Listen-Überschrift selbst (Art
   * `page`) die Klasse der Liste (Ziel neben den Unterklassen). Bleibt beim Umstellen der Art erhalten.
   */
  listParent?: string;
  /**
   * Zweitnamen, die nicht aus dem Text selbst stammen (Vorspann einer Markdown-Datei `aliases: …`): kommen an die
   * oberste Seite und zählen bei der Doppel-Prüfung mit.
   */
  aliases?: string[];
  hints: PasteHint[];
}

// ---------------------------------------------------------------- 4. Regel-Erkennung

/** Ein erkanntes Feld mit Sicherheit und dem Stück Text, aus dem es stammt (für die Vorschau). */
export interface InferredField {
  /** Pfad im Baustein (`hitDie`, `size`, `effects[2]`, `choices[0]`, `levels`) oder Werte-Schlüssel (`value:range`). */
  path: string;
  /** Deutscher Name des Feldes („Trefferwürfel“, „Nutzungen“). */
  label: string;
  sure: Confidence;
  /** Gedruckter Text, aus dem die Deutung stammt (gekürzt, höchstens 120 Zeichen). */
  quote: string;
}

/** Ein Regelbaustein mit der Herkunft jedes gesetzten Feldes. Nicht Gefundenes bleibt auf `emptyRule` + Hinweis. */
export interface InferredRule {
  rule: RuleBlock;
  fields: InferredField[];
  /** Was frühere Fassungen der Erkennung aus demselben Text falsch schrieben (fürs Nachbessern, siehe pasteRetract). */
  outdated?: Outdated[];
  /** Wirkungen dieser Lesung aus Satzmustern, die frühere Fassungen nicht kannten – dürfen alte Bausteine ergänzen. */
  recent?: Effect[];
}

/** So schrieb eine frühere Fassung (`was`); heute steht dort `now` – fehlt es, fällt die Wirkung bzw. Wahl weg. */
export type Outdated = { was: Effect; now?: Effect } | { wasChoice: Choice; nowChoice: Choice };

/** Regelbaustein eines Teils (immer `variant: 'feature'` mit `levels`). */
export interface InferredPart {
  /** Index in `entry.parts`. */
  part: number;
  rule: InferredRule;
}

/**
 * Schlüssel der Werte-Felder – dieselben wie die Feldlisten des SRD (structure.json, `srdFieldId(key)`), damit die
 * Werte in die vorhandenen Feldlisten passen.
 */
export type PasteValueKey =
  // Zauber
  | 'spell-level' | 'school' | 'casting-time' | 'range' | 'components' | 'duration' | 'concentration' | 'ritual'
  // Gegenstand
  | 'item-category' | 'rarity' | 'attunement' | 'weight' | 'price' | 'effect'
  // Merkmal
  | 'feature-levels'
  // Spezies
  | 'creature-type' | 'size' | 'speed'
  // Hintergrund
  | 'ability-scores' | 'background-skills' | 'tools' | 'starting-equipment'
  // Talent
  | 'feat-category' | 'prerequisite' | 'repeatable'
  // Klasse
  | 'hit-die' | 'primary-ability' | 'saves' | 'class-skills' | 'weapons' | 'armor-training' | 'spellcasting-ability';

/** Ein Wert für den Werte-Block: so, wie gedruckt (Text bleibt in der Sprache der Vorlage), Zahl nur bei Zahlfeldern. */
export interface PasteValue {
  key: PasteValueKey;
  value: StatValue;
  sure: Confidence;
  quote: string;
}

/** Zusatz für Zauber, der nicht in den Werte-Block gehört. */
export interface PasteSpellExtra {
  /** Gedruckte Klassennamen („Wizard“, „Magier“) – entryToPages verlinkt nur, was eindeutig eine Seite ist. */
  classes: string[];
  /** Index des Bausteins in `entry.blocks`, mit dem „Using a Higher-Level Spell Slot“ / „Auf höheren Graden“ beginnt; null = keiner. */
  higherAt: number | null;
  /**
   * Indizes in `entry.blocks`, die als Werte erkannt sind (Kopfzeilen „Casting Time: …“, Grad-Zeile) und deshalb nicht
   * nochmal als Text erscheinen. Alles andere bleibt Text – nichts geht verloren.
   */
  consumed: number[];
}

/** Ergebnis von inferRules: Kopf-Baustein, Teil-Bausteine, Werte und Hinweise. Nichts wird erfunden. */
export interface PasteInference {
  /** Kopf-Baustein (Klasse, Unterklasse, Spezies, Hintergrund, Talent, Gegenstand); null bei Zauber, Seite, Trank,
   * Schriftrolle und Gegenständen ohne Rechenbares. */
  head: InferredRule | null;
  /** Je Teil ein Fähigkeits-Baustein (nur, wenn mindestens Stufe oder eine Wirkung erkannt ist). */
  parts: InferredPart[];
  values: PasteValue[];
  /** Nur bei Zauber. */
  spell: PasteSpellExtra | null;
  /** Indizes in `entry.blocks`, die als Werte verbraucht sind (Gegenstand: Zeile „Wondrous Item, rare (requires attunement)“). */
  consumed: number[];
  hints: PasteHint[];
}

// ---------------------------------------------------------------- 5. Seitenentwürfe und Ziel

/** Feldlisten des SRD, die eine Kampagne haben kann (Seite „Feldlisten (5E)“, Block `srd521-fs-<key>`). */
export type PasteFieldSetKey = 'spell' | 'item' | 'feature' | 'species' | 'background' | 'feat' | 'class';

/** Eine vorhandene Feldliste: Verweis für gebundene Werte-Blöcke und ihre Felder (Kopie wie srdImport). */
export interface PasteFieldSet {
  ref: Ref;
  fields: StatField[];
}

/**
 * Was KERN-B über die Kampagne weiß (aus buildPasteContext(pages)). Nur gelesen, nie verändert.
 * `pages`: alle Seiten (auch im Papierkorb – die zählen weder als Ziel noch als Doppel).
 */
export interface PasteContext {
  pages: readonly Page[];
  fieldSets: Partial<Record<PasteFieldSetKey, PasteFieldSet>>;
  /** Neue Kennungen (UI: makeId; Tests: Zähler). */
  makeId: () => string;
  now: number;
  /**
   * Geöffnet per Rechtsklick auf eine Seite: dieser Bereich und diese Elternseite. Passt der Bereich zur Art des
   * Eintrags (Zauber → spells …, `page` → jeder), ist es der Vorschlag; sonst steht es als zweite Möglichkeit da.
   */
  near?: { area: ShelfArea; parentId: string | null };
}

/** Wohin ein Eintrag kommt: Bereich und Elternseite (null = oben im Bereich). */
export interface PasteTarget {
  area: ShelfArea;
  parentId: string | null;
  /** Anzeige: Pfad der Elternseite („Regelwerk › Klassen › Barbar“). */
  label: string;
  sure: Confidence;
}

/** Eine Seite, wie sie entstehen wird (noch ohne Bereich, Ordnung und Elternseite der obersten). */
export interface PageDraft {
  /** Endgültige Seitenkennung (aus ctx.makeId); Block-Kennungen bauen darauf auf (`<id>-stats`, `<id>-rule`). */
  id: string;
  /** null = oberste Seite des Eintrags (bekommt das Ziel); sonst die Kennung eines anderen Entwurfs. */
  parentDraft: string | null;
  /** Reihenfolge unter Geschwistern desselben Eintrags (Merkmale: Stufe·10 + Index). */
  order: number;
  title: string;
  icon: string;
  /** Text der Hauptseite (TipTap-JSON wie srdImport: Werte-Block oben, Regelbausteine, Stufen, Text, Abschluss-Absatz). */
  content: DocNode;
  /** Seitenleiste (nur, wenn die Feldliste fehlt: Werte als `fields`). */
  blocks: SidebarBlock[];
  /** Arten: passende Vorlagen der Kampagne (SRD-Vorlagen „Zauber“, „Unterklasse“ … wenn vorhanden). */
  kindIds: string[];
  /** Englischer oder deutscher Zweitname, wenn gedruckt; sonst leer. */
  aliases: string[];
}

/** Gleicher Titel schon da: welche Seite. */
export interface PasteDuplicate {
  pageId: string;
  title: string;
  /** Pfad zur Anzeige. */
  where: string;
}

/** Alles zu einem Eintrag, was die Vorschau zeigt und planPasteImport braucht. */
export interface PasteDraftSet {
  entryKey: string;
  kind: PasteKind;
  /** Erster Entwurf = oberste Seite; Unterseiten (Merkmale) folgen. */
  drafts: PageDraft[];
  /** Vorgeschlagenes Ziel (erste Möglichkeit) und weitere sinnvolle Ziele zur Auswahl. */
  target: PasteTarget;
  targetOptions: PasteTarget[];
  duplicate: PasteDuplicate | null;
  inference: PasteInference;
  /** Unterklasse: Name der erkannten Klasse (für „Für alle Unterklassen übernehmen“ – nur Geschwister derselben Klasse). */
  parentName?: string | null;
  /** Hinweise aus Eintrag, Erkennung und Abbildung zusammen (für die linke Liste). */
  hints: PasteHint[];
}

// ---------------------------------------------------------------- 6. Anlegen

/** Was der Spielleiter je Eintrag gewählt hat. Fehlt ein Eintrag in `choices`, gilt der Vorschlag. */
export interface PasteChoice {
  /** false = gar nicht anlegen. Vorgabe true. */
  include?: boolean;
  /** Eigener Titel der obersten Seite. */
  title?: string;
  /** Eigenes Ziel (Bereich und Elternseite). */
  target?: Pick<PasteTarget, 'area' | 'parentId'>;
  /** Bei gleichem Titel: neue Seite anlegen oder überspringen. Vorgabe 'skip' (nie doppelt ohne Wunsch). */
  onDuplicate?: 'new' | 'skip';
}

export interface PastePlan {
  /** Nur NEUE Seiten – ein `ws.put`. Nie eine vorhandene Seite. */
  pages: Page[];
  /** Kennungen aller angelegten Seiten (für undoPasteImport). */
  created: string[];
  /** Übersprungene Einträge (abgewählt oder Doppel). */
  skipped: string[];
  /** Zählung je Art (oberste Seiten). */
  counts: Record<PasteKind, number>;
  /** Kommt etwas in Regelwerk, Zauber oder Gegenstände? Dann danach „Regelwerk neu freigeben“ anbieten. */
  touchesRelease: boolean;
}
