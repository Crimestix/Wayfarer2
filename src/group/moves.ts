/** Züge zwischen Bogen und Gruppe mit „Rückgängig“ – für den Gastgeber (Spieler-App). Rein bis auf den Aufruf von `run`. */
import type { CharEntries } from '../domain/charDoc';
import { undoTransfer, type Transfer, type TransferChar } from '../domain/group';
import type { CharChanges } from '../domain/sheet';

type Side = TransferChar;

/**
 * Führt den Zug aus (`run` = `transfer` aus useTable). null = nichts geschehen, sonst „Rückgängig“ (ganz oder gar nicht;
 * false = geht nicht mehr). `follow` ergänzt, was am Bogen mitgeht (Höchst-TP nach einem Gegenstand).
 */
export function moveWithUndo(
  run: (make: (char: Side, group: Side) => Transfer | null) => boolean,
  make: (char: TransferChar, group: CharEntries) => Transfer | null,
  follow: (e: CharEntries, changes: CharChanges) => CharChanges = (_e, c) => c,
): (() => boolean) | null {
  const done: { before: { char: CharEntries; group: CharEntries }; t: Transfer }[] = [];
  const ok = run((char, group) => {
    const raw = make(char, group.e);
    if (!raw) return null;
    const t = { char: follow(char.e, raw.char), group: raw.group, ...(raw.given ? { given: raw.given } : {}) };
    done[0] = { before: { char: char.e, group: group.e }, t };
    return t;
  });
  const [last] = done;
  if (!ok || !last) return null;
  return () => run((char, group) => undoTransfer(last.before, last.t, { char: char.e, group: group.e }));
}
