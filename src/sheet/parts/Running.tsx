/**
 * „Läuft gerade“: kleine Zeile über den Reitern mit allem, was eingeschaltet ist (Kampfrausch, Magierrüstung …). Ein
 * Tipp auf × beendet es; bei Zaubern auf ein Ziel sagt „Auf mich“, ob sie der Figur selbst gelten. Zauber, auf die sich
 * die Figur konzentriert, stehen in der Zeile der Konzentration – mit denselben Schaltern (RunControls).
 */
import { X } from 'lucide-react';
import { endRunChanges, runMeChanges, runPickChanges } from '../../domain/running';
import type { RunRow } from '../../domain/sheetPlay';
import type { PartProps, SheetCtx } from './types';

/** Schalter einer laufenden Wirkung: „Auf mich“ und die Wahl (Waffe, Fertigkeit …). */
export function RunControls({ s, row }: { s: SheetCtx; row: RunRow }) {
  return (
    <>
      {row.askMe && (
        <button type="button" className={`cs-run-me${row.me ? ' cs-on' : ''}`} aria-pressed={row.me} disabled={s.readOnly} title="Gilt der Zauber deiner Figur?" onClick={() => s.commit(runMeChanges(row.run, !row.me))}>
          Auf mich
        </button>
      )}
      {row.pick && row.me && (
        <select className="cs-run-pick" aria-label={`${row.title}: ${row.pick.label}`} disabled={s.readOnly} value={row.pick.value} onChange={(e) => s.commit(runPickChanges(row.run, e.target.value))}>
          {row.pick.value === '' && <option value="">{row.pick.label} wählen …</option>}
          {row.pick.options.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </>
  );
}

/** Steht dieser Lauf in der Zeile der Konzentration? */
export const underConcentration = (s: SheetCtx, row: RunRow): boolean => row.run.concentration === true && row.run.entry?.other !== true && s.play.concentration?.page === row.run.page;

export function RunningLine({ s }: PartProps) {
  const rows = (s.play.running ?? []).filter((r) => !underConcentration(s, r));
  if (!rows.length) return null;
  return (
    <div className="cs-running" role="group" aria-label="Läuft gerade">
      <span className="cs-running-head">Läuft</span>
      {rows.map((r) => (
        <span key={r.run.path} className={`cs-run${r.me ? '' : ' cs-run-off'}`}>
          <button
            type="button"
            className="cs-run-name"
            title={[r.when, r.note].filter(Boolean).join(' · ') || undefined}
            onClick={() => s.open(r.run.pick?.what === 'form' ? { kind: 'form', path: r.run.path } : r.run.spell ? { kind: 'spell', page: r.run.page } : { kind: 'feature', page: r.run.page, block: r.run.block })}
          >
            {r.title}
            {r.when && <span className="cs-run-when">{r.when}</span>}
          </button>
          <RunControls s={s} row={r} />
          {!s.readOnly && (
            <button type="button" className="cs-run-end" aria-label={`${r.title} beenden`} title="Beenden" onClick={() => s.endRun(r.title, endRunChanges(r.run, s.play.concentration?.id ?? null))}>
              <X size={16} aria-hidden />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}
