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
import type { Purse } from '../../domain/coins';
import type { CharacterFieldSet } from '../../domain/playerProtocol';
import type { RulesLookup } from '../../domain/rulesPackage';
import type { CharChanges, RollMode, SheetModel } from '../../domain/sheet';
import type { CastOption, SpellItem } from '../../domain/sheetActions';
import type { AttackRow, D20Roll, RollResult, SheetPlay, Tracker } from '../../domain/sheetPlay';
import type { GainKind } from '../../domain/sheetRolls';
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
  | { kind: 'resource'; key: string; title: string }
  /** Tiergestalt wählen bzw. ansehen (tabs/FormPanel): Pfad der laufenden Wirkung. */
  | { kind: 'form'; path: string };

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
  /** `more.gain`: Heilung bzw. temporäre TP – die Meldung bietet „Auf mich“; `spend`: verbraucht eine Nutzung (mit
   * „Rückgängig“); `note`: kurzer Zusatz (Rettungswurf). */
  roll: (label: string, expr: string, dieMin?: number, more?: { gain?: GainKind | null; spend?: Tracker; note?: string }) => RollResult | null;
  /** W20 + gezeigter Bonus („+5“), wie die Wurfart es sagt (Vorteil, Nachteil, scheitert); Erschöpfung zieht ab. */
  /** `initiative`: die Meldung bietet an, was dabei aufgefüllt werden kann. */
  d20: (name: string, bonus: string | null | undefined, mode?: RollMode, more?: { initiative?: true }) => D20Roll | null;
  /** Angriffswurf: wie `d20`, dazu „Kritisch“ mit dem Knopf für den Schaden mit doppelten Würfeln. `ammo`: das
   * Geschoss ist verbraucht (mit „Rückgängig“). */
  attack: (name: string, bonus: string | null, mode?: RollMode, more?: { critFrom?: number; damage?: string | null; dieMin?: number; ammo?: AttackRow['ammo'] }) => D20Roll | null;
  /** Schaden eines Angriffs: war der letzte Angriffswurf kritisch (oder `crit`), zählen die Würfel doppelt. */
  attackDamage: (name: string, expr: string, more?: { dieMin?: number; crit?: boolean }) => RollResult | null;
  /** Zauber wirken: Platz bzw. Nutzung verbrauchen, Konzentration merken, einschalten, was er laufen lässt, kurz melden
   * (mit „Rückgängig“). `me` = gilt der Figur selbst (bei Zaubern auf ein Ziel). */
  cast: (opt: CastOption, spell: Pick<SpellItem, 'row' | 'ownId'>, me?: boolean) => void;
  /** Speichern und kurz melden, mit „Rückgängig“. */
  done(text: string, changes: CharChanges): void;
  /** Etwas Laufendes oder die Konzentration beenden: speichert und bietet „Rückgängig“ an. */
  endRun(title: string, changes: CharChanges): void;
  /** Alles, was mit diesen Änderungen gespeichert wird (samt dem, was dabei endet) – für ein genaues „Rückgängig“. */
  settle: (changes: CharChanges) => CharChanges;
  /** Vorteil bzw. Nachteil, den der Spieler für den nächsten Wurf gewählt hat, in die Wurfart rechnen – danach ist er
   * verbraucht. Nur beim Würfeln aufrufen; `d20` und `attack` tun es selbst. Knöpfe, die einen W20 werfen, tragen
   * `data-d20` (langes Drücken: mit Vorteil oder Nachteil). */
  ownMode: (mode: RollMode | undefined) => RollMode | undefined;
  /** Schaden nehmen: TP senken und bei Konzentration den Rettungswurf anbieten. */
  damage: (amount: number, crit?: boolean) => void;
  /** Neuer Gegenstand (`changes` legt `id` an): speichern, kurz melden mit „Rückgängig“ und – kostet er etwas – „Bezahlen“. */
  addItem: (changes: CharChanges, item: { id: string; name: string; qty: number }) => void;
  /** Ausrüstungspaket auspacken (domain/packs), mit „Rückgängig“. */
  unpack: (id: string) => void;
  /** Gerade dazugekommen: Das Inventar zeigt die Zeile und hebt sie kurz hervor. */
  fresh: string | null;
  /** „In die Gruppe legen“ (nur, wenn der Gastgeber eine Gruppe gibt): meldet sich selbst, mit „Rückgängig“. false = ging nicht. */
  toGroup?: { item: (id: string, qty: number, name: string) => boolean; coins: (purse: Purse) => boolean };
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
