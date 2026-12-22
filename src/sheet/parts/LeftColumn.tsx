/**
 * Linke Spalte (Vorbild): Rettungswürfe als 2×3-Raster (Übungspunkt, Kürzel, Bonus – Antippen würfelt) mit Hinweisen
 * aus Merkmalen, Sinne (drei passive Werte und weitere wie Dunkelsicht), Übungen und Training nach Art (Rüstung,
 * Waffen, Werkzeuge, Sprachen; „Ändern“ öffnet die Felder) und weitere Werte der Feldliste.
 */
import './LeftColumn.css';
import { useState } from 'react';
import { passiveValues, saveRollMode } from '../../domain/sheetRolls';
import { d20Expr, proficiencyGroups, saveNotesFor } from '../../domain/sheetTop';
import { StatGrid } from '../StatGrid';
import { ProfDot, ProfHead, SignMark } from './common';
import type { PartProps } from './types';

export function LeftColumn({ s }: PartProps) {
  const { m, readOnly, play } = s;
  const d = m.derived;
  const { singles } = m;
  const [editProfs, setEditProfs] = useState(false);
  const [editSaves, setEditSaves] = useState(false);
  const allNotes = saveNotesFor(play.saveNotes, 'all');
  const groups = proficiencyGroups(singles.proficiencies?.text ?? '', singles.languages?.text ?? '');
  const others = [singles.size, singles.hitDice, ...m.rest];
  return (
    <div className="cs-left">
      {m.saves.length > 0 && (
        <>
          <ProfHead title="Rettungswürfe" edit={editSaves} onEdit={readOnly ? undefined : setEditSaves} />
          <ul className="cs-saves">
            {m.saves.map((a) => {
              const mode = saveRollMode(play, a);
              const title = [a.save?.hint, ...(a.saveNotes ?? [])].filter(Boolean).join(' · ') || undefined;
              return (
                <li key={a.key} className="cs-save" title={title}>
                  <ProfDot prof={a.saveProf} edit={editSaves && !readOnly} onToggle={s.commit} name={`Rettungswurf ${a.label}`} />
                  <span className="cs-save-name">
                    {a.short}
                    <SignMark mode={mode} />
                  </span>
                  {d20Expr(a.save?.text) ? (
                    <button type="button" className="cs-row-value cs-rollable" data-d20 title={`Rettungswurf ${a.label} würfeln`} onClick={() => s.d20(`Rettungswurf ${a.label}`, a.save?.text, mode)}>
                      {a.save?.text}
                    </button>
                  ) : (
                    <span className="cs-row-value">{a.save?.text || '–'}</span>
                  )}
                </li>
              );
            })}
          </ul>
          {play.saveNotes.length > 0 && (
            <ul className="cs-save-notes">
              {m.saves.flatMap((a) =>
                saveNotesFor(play.saveNotes, a.key)
                  .filter((n) => n.abilities !== 'all' && n.abilities[0] === a.key)
                  .map((n) => (
                    <li key={`${a.key}|${n.source}|${n.text}`}>
                      <span className="cs-save-tag">{n.abilities === 'all' ? '' : n.abilities.map((k) => m.abilities.find((x) => x.key === k)?.short ?? k).join(', ')}</span> {n.text}
                      {n.source && <span className="cs-muted"> · {n.source}</span>}
                    </li>
                  )),
              )}
              {allNotes.map((n) => (
                <li key={`all|${n.source}|${n.text}`}>
                  <span className="cs-save-tag">Alle</span> {n.text}
                  {n.source && <span className="cs-muted"> · {n.source}</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {m.rollNotes.length > 0 && (
        <>
          <h3 className="cs-h">Würfe</h3>
          <ul className="cs-save-notes">
            {m.rollNotes.map((n) => (
              <li key={`${n.label}|${n.text}|${n.source}`}>
                <span className="cs-save-tag">{n.label}</span> {n.text}
                {n.source && <span className="cs-muted"> · {n.source}</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      {(m.senses.length > 0 || (d?.senses.length ?? 0) > 0) && (
        <>
          <h3 className="cs-h">Sinne</h3>
          <ul className="cs-list">
            {passiveValues(m, play).map((x) => (
              <li key={x.key} className="cs-row">
                <span className="cs-row-value cs-sense">{x.text}</span>
                <span className="cs-row-name">
                  {x.label}
                  {x.why && <span className="cs-muted cs-small"> · {x.why}</span>}
                </span>
              </li>
            ))}
            {d?.senses.map((x) => (
              <li key={x} className="cs-row">
                <span className="cs-row-name cs-sense-extra">{x}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {(singles.proficiencies || singles.languages) && (
        <>
          <div className="cs-headrow">
            <h3 className="cs-h">Übungen und Training</h3>
            {!readOnly && (
              <button type="button" className="cs-link cs-small" aria-expanded={editProfs} onClick={() => setEditProfs(!editProfs)}>
                {editProfs ? 'Fertig' : 'Ändern'}
              </button>
            )}
          </div>
          {editProfs ? (
            <StatGrid cells={[singles.proficiencies, singles.languages]} readOnly={readOnly} onCommit={s.setValue} toRule={s.toRule} wide={() => true} />
          ) : groups.length > 0 ? (
            <dl className="cs-profs">
              {groups.map((g) => (
                <div key={g.label} className="cs-prof-group">
                  <dt>{g.label}</dt>
                  <dd>{g.items.join(', ')}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="cs-muted cs-empty">Noch keine eingetragen.</p>
          )}
          {!editProfs && (singles.proficiencies?.rule !== undefined || singles.languages?.rule !== undefined) && <p className="cs-muted cs-small">Eigene Einträge weichen vom Regelwerk ab („Ändern“ zeigt die Regel).</p>}
        </>
      )}

      {others.some((c) => c !== null) && (
        <>
          <h3 className="cs-h">Weitere Werte</h3>
          <StatGrid cells={others} readOnly={readOnly} onCommit={s.setValue} toRule={s.toRule} wide={(c) => c.field.type === 'text' && c.text.length > 24} />
        </>
      )}
    </div>
  );
}
