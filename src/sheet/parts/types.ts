/**
 * Was jeder Teil des Bogens bekommt (ein Objekt `s`, vom Bogen einmal je Darstellung gebaut) und welche Seitenfenster es
 * gibt. Gerechnet wird nicht hier, sondern in domain/sheet und domain/sheetPlay; die Teile zeigen nur und melden
 * Änderungen über `s.commit`.
 *
 * Vertrag (docs/charakterbau.md, „Bogen: Abgleich und Vertrag“): diese Datei gehört dem Gerüst. Neues hier nur nach
 * Absprache – jeder Teil-Agent darf sie lesen, nicht ändern.
 */
import type { ReactNode } from 'react';
import type { CharEntries } from '../../domain/charDoc';
import type { SheetDerived } from '../../domain/character';
import type { CharacterFieldSet } from '../../domain/playerProtocol';
import type { RulesLookup } from '../../domain/rulesPackage';
import type { CharChanges, RollMode, SheetModel } from '../../domain/sheet';
import type { CastOption, SpellItem } from '../../domain/sheetActions';
import type { D20Roll, RollResult, SheetPlay } from '../../domain/sheetPlay';
import type { StatField } from '../../domain/stats';

/** Seitenfenster (breit: rechts; Handy: Blatt von unten). Eins zur Zeit. */
export type PanelRequest =
  | { kind: 'hp' }
  /** Münzen einnehmen oder ausgeben (tabs/CoinsPanel). */
  | { kind: 'coins' }
  | { kind: 'rest'; rest: 'short' | 'long' }
  | { kind: 'conditions' }
  | { kind: 'attack'; index: number }
  | { kind: 'spell'; page: string }
  | { kind: 'item'; id: string }
  | { kind: 'feature'; page: string; block: string | null }
  /** Nur Regeltext einer Seite (Grundaktion, Zustand, Eigenschaft einer Waffe …). */
  | { kind: 'rule'; page: string; title: string }
  /** Zauber wählen bzw. vorbereiten (Zauberwahl wie im Bau; tabs/SpellbookPanel, UI-B). `classPage` = nur diese Gruppe. */
  | { kind: 'spellbook'; classPage?: string }
  /** Heilen über eine Aktion mit Heilwirkung (tabs/HealPanel): Seite und Titel der Aktion. */
  | { kind: 'heal'; page: string; title: string }
  /** Vorrat zurückholen bzw. umwandeln (tabs/ResourcePanel): Schlüssel der Zeile in `play.resources`. */
  | { kind: 'resource'; key: string; title: string };

export interface SheetCtx {
  m: SheetModel;
  play: SheetPlay;
  fieldSet: CharacterFieldSet | null;
  entries: CharEntries;
  derived: SheetDerived | null;
  rules: RulesLookup | null;
  readOnly: boolean;
  /** Änderungen melden (leere Bündel werden verschluckt). */
  commit: (changes: CharChanges) => void;
  /** Eigenen Wert eines Feldes eintragen (valueChanges mit Ableitung). */
  setValue: (field: StatField, raw: string) => void;
  /** Eigenen Wert entfernen – folgt wieder dem Regelwerk; fehlt bei readOnly. */
  toRule?: (field: StatField) => void;
  newId: () => string;
  imageUrl?: (hash: string) => string | null;
  onPickImage?: () => void;
  onBuild?: () => void;
  /** „Aufstieg auf Stufe N“ öffnen (Gastgeber); fehlt = kein Knopf. `levelUpTo` = N. */
  onLevelUp?: () => void;
  levelUpTo?: number;
  /** Text des Knopfs (domain/levelUpButton), breit und kurz fürs Handy; fehlt = „Aufstieg auf Stufe N“. */
  levelUpLabel?: { text: string; short: string };
  missingHint?: string;
  /** Seitenfenster öffnen bzw. schließen. */
  open: (panel: PanelRequest) => void;
  close: () => void;
  /** Regeltext einer Seite (vom Gastgeber gezeichnet); fehlt = kein Text, nur Werte. */
  /** `section`: nur der Abschnitt mit dieser Überschrift (Merkmal einer Spezies ohne eigene Seite). */
  ruleText?: (pageId: string, section?: string) => ReactNode;
  /** Würfeln: zeigt ein kleines Ergebnis im Bogen (kein Protokoll). `expr` wie „W20+5“ oder „1W8+3“. */
  /** `dieMin`: jeder Würfel zählt mindestens so viel. */
  roll: (label: string, expr: string, dieMin?: number) => RollResult | null;
  /** W20 + gezeigter Bonus („+5“), wie die Wurfart es sagt (Vorteil, Nachteil, scheitert); Erschöpfung zieht ab. */
  d20: (name: string, bonus: string | null | undefined, mode?: RollMode) => D20Roll | null;
  /** Angriffswurf: wie `d20`, dazu „Kritisch“ mit dem Knopf für den Schaden mit doppelten Würfeln. */
  attack: (name: string, bonus: string | null, mode?: RollMode, more?: { critFrom?: number; damage?: string | null; dieMin?: number }) => D20Roll | null;
  /** Schaden eines Angriffs: war der letzte Angriffswurf kritisch (oder `crit`), zählen die Würfel doppelt. */
  attackDamage: (name: string, expr: string, more?: { dieMin?: number; crit?: boolean }) => RollResult | null;
  /** Zauber wirken: Platz bzw. Nutzung verbrauchen, Konzentration merken, kurz melden (mit „Rückgängig“). */
  cast: (opt: CastOption, spell: Pick<SpellItem, 'row' | 'ownId'>) => void;
  /** Schaden nehmen: TP senken und bei Konzentration den Rettungswurf anbieten. */
  damage: (amount: number, crit?: boolean) => void;
  /** Zufall für Würfe, die selbst rechnen (Todesrettungswurf, Trefferwürfel, Ladungen); Vorgabe Math.random. */
  rand: () => number;
}

/** Props jedes Teils. */
export interface PartProps {
  s: SheetCtx;
}

/** Props eines Seitenfensters. */
export interface PanelProps<K extends PanelRequest['kind']> {
  s: SheetCtx;
  req: Extract<PanelRequest, { kind: K }>;
}
