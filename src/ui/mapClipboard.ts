/**
 * Ablage für kopierte Kartenobjekte (Strg+C / „Kopieren“) – eine für alle Karten, damit sich auch von einer Karte
 * auf eine andere einfügen lässt. Nur im Speicher des Programms: nach einem Neustart ist sie leer.
 *
 * Die Ablage merkt sich, aus welcher Kampagne sie stammt: in derselben Kampagne behalten eingefügte Objekte ihre
 * Verknüpfungen, in einer anderen kommen sie ohne (mit Name und Symbol, wie sie zu sehen waren) – dort gibt es die
 * Seiten nicht.
 */
import type { MapClip } from '../domain/mapClip';

interface Stored {
  /** Die Kampagne (ihr Workspace), schwach gehalten – sie bleibt nach dem Wechsel nicht im Speicher. */
  owner: WeakRef<object>;
  linked: MapClip;
  unlinked: MapClip;
}

let stored: Stored | null = null;

export const mapClipboard = {
  /** Die Ablage für diese Kampagne – oder null, wenn nichts kopiert ist. */
  get: (owner: object): MapClip | null => {
    if (!stored) return null;
    return stored.owner.deref() === owner ? stored.linked : stored.unlinked;
  },
  set: (owner: object, linked: MapClip, unlinked: MapClip): void => {
    stored = { owner: new WeakRef(owner), linked, unlinked };
  },
};
