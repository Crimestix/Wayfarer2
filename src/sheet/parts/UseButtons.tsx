/**
 * Knöpfe zum Einsetzen einer Aktion – dieselben in der Zeile unter „Aktionen“ und im Fenster des Merkmals: „Einsetzen“
 * (verbraucht und schaltet ein, was dann läuft), „Beenden“, „Verwandeln …“. Gerechnet wird in domain/sheetResources.
 */
import { endRunChanges } from '../../domain/running';
import type { ActionRow } from '../../domain/sheetPlay';
import { optionUsePlan } from '../../domain/sheetResources';
import type { SheetCtx } from './types';

export type UsableRow = Pick<ActionRow, 'title' | 'uses' | 'cost' | 'run' | 'fills' | 'heal'>;

/** Hat die Aktion hier einen Knopf? (Mit Heilung oder temporären TP verbraucht deren Fenster.) */
export const usable = (r: UsableRow): boolean => r.run !== undefined || (!r.heal && !!r.cost && r.uses !== null);

/** `name` = Titel davor, wenn mehrere nebeneinanderstehen; `then` = danach (Fenster schließen). */
export function UseButtons({ s, r, name, then }: { s: SheetCtx; r: UsableRow; name?: boolean; then?: () => void }) {
  if (!usable(r)) return null;
  // In der Zeile klein (die Tippfläche ist größer), im Fenster ein gewöhnlicher Knopf.
  const cls = then ? 'cs-btn' : 'cs-btn cs-act-heal';
  const label = (what: string) => (name ? `${r.title}: ${what}` : what);
  const use = () => {
    const plan = optionUsePlan(r);
    s.done([r.run ? `${r.title} läuft.` : `${r.title}: ${r.cost} verbraucht.`, ...plan.hints].join(' '), plan.changes);
    then?.();
  };
  if (r.run?.pick?.what === 'form')
    return (
      <button type="button" className={cls} onClick={() => s.open({ kind: 'form', path: r.run!.path })}>
        {label(r.run.entry ? 'Gestalt …' : 'Verwandeln …')}
      </button>
    );
  if (s.readOnly) return null;
  if (r.run?.entry)
    return (
      <button
        type="button"
        className={`${cls} cs-act-runs`}
        onClick={() => {
          s.endRun(r.run!.title, endRunChanges(r.run!, s.play.concentration?.id ?? null));
          then?.();
        }}
      >
        {label('Beenden')}
      </button>
    );
  return (
    <button type="button" className={cls} title={r.cost ? `Verbraucht ${r.cost}` : undefined} onClick={use}>
      {label('Einsetzen')}
    </button>
  );
}
