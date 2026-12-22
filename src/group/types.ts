/**
 * Schnittstelle der gemeinsamen Teile der Gruppe (Spieler-App und Weltwerk). Die Teile zeigen `view` und melden
 * Änderungen; gerechnet wird in domain/group, gestempelt, gespeichert und gesendet beim Gastgeber.
 *
 * Einbau: `<GroupPanel … />` zeigt alles (Inventar, Quests, Notizen mit Umschalter); `GroupInventory`, `GroupQuests` und
 * `GroupNotes` gehen auch einzeln (dieselben Props), dann in einer Hülle `<div className="cs-sheet gr">`.
 */
import type { ReactNode } from 'react';
import type { CharEntries } from '../domain/charDoc';
import type { GroupView, Transfer, TransferChar } from '../domain/group';
import type { RulesLookup } from '../domain/rulesPackage';
import type { CharChanges } from '../domain/sheet';

export type GroupSection = 'inventory' | 'quests' | 'notes';

/** Die eigene Figur (nur Spieler-App): macht „Zu mir nehmen“ und „Einlegen“ aus dem eigenen Beutel möglich. */
export interface GroupChar {
  name: string;
  /** Stand des Bogens (für „In deinem Beutel: …“). */
  e: CharEntries;
  /**
   * Zug zwischen Bogen und Gruppe auf dem neuesten Stand beider, zusammen gespeichert (`moveWithUndo` hilft dabei).
   * null = nichts geschehen; sonst „Rückgängig“ (false = geht nicht mehr).
   */
  transfer: (make: (char: TransferChar, group: CharEntries) => Transfer | null) => (() => boolean) | null;
}

/** Zwei schrieben zugleich an diesem Text (Pfad). Mit `node` entscheidet der Spieler, sonst stehen beide schon untereinander. */
export type GroupTextNote = { path: string } & ({ node: ReactNode; onSeen?: undefined } | { onSeen: () => void; node?: undefined });

export interface GroupProps {
  /** `groupView(entries, rules)` – der Gastgeber merkt es sich (useMemo). */
  view: GroupView;
  /** Der Stand dazu (für „Gleich aufteilen“ und „Zusammenlegen“; fehlt = beides wird nicht angeboten). */
  entries?: CharEntries;
  /** Name in Buchungen: Figur, sonst Spieler bzw. „Spielleitung“. */
  who: string;
  /** Neue Kennung: Buchstaben und Ziffern, höchstens 40 Zeichen. */
  newId: () => string;
  /**
   * Änderung an der Gruppe. Die Funktion bekommt den **neuesten** Stand und wird genau einmal und sofort aufgerufen;
   * leere Bündel übergeht der Gastgeber.
   */
  commit: (make: (group: CharEntries) => CharChanges) => void;
  rules?: RulesLookup | null;
  readOnly?: boolean;
  /** Gerät (`Stamp.by`): schnelle − und + werden eine Buchung. */
  device?: string;
  char?: GroupChar | null;
  /** Hinweis im Fenster des Textes, an dem gerade zwei schrieben. */
  textNote?: GroupTextNote | null;
  /** Durch wie viele „Gleich aufteilen“ teilt, solange auf diesem Gerät nichts gewählt ist: Spieler am Tisch (sonst 4). */
  parts?: number;
  /** Regeltext einer Seite (wie am Bogen); fehlt = keiner. */
  ruleText?: (page: string) => ReactNode;
}

export interface GroupPanelProps extends GroupProps {
  /** Offener Teil beim ersten Zeigen (danach auf dem Gerät gemerkt, wenn `remember`). */
  section?: GroupSection;
  /** Schlüssel im Gerätespeicher für den zuletzt offenen Teil; fehlt = nicht merken. */
  remember?: string;
  /** false = gerade nicht zu sehen (anderer Bereich): offene Fenster schließen sich, Geschriebenes wird gespeichert. */
  active?: boolean;
}
