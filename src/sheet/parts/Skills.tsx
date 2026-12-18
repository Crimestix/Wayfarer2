/**
 * Mittlere Spalte (Vorbild): Fertigkeiten mit den Spalten Übung (leer / halb / geübt / Expertise) · Attribut · Name ·
 * Bonus. Antippen des Bonus würfelt W20 + Bonus (Erschöpfung zieht ab).
 */
import './Skills.css';
import { rollAdvantage } from '../../domain/sheet';
import { d20Expr, rollLabel } from '../../domain/sheetTop';
import { AdvMark } from './common';
import { ProfDot } from './common';
import type { PartProps } from './types';

export function Skills({ s }: PartProps) {
  const { m, readOnly } = s;
  const pen = s.play.conditions.d20Penalty;
  if (m.skills.length === 0) return <p className="cs-muted cs-empty">Keine Fertigkeiten in der Feldliste.</p>;
  return (
    <div className="cs-skills">
      <h3 className="cs-h">Fertigkeiten</h3>
      <div className="cs-skill-head" aria-hidden>
        <span>Übung</span>
        <span>Attr.</span>
        <span className="cs-skill-head-name">Fertigkeit</span>
        <span>Bonus</span>
      </div>
      <ul className="cs-list">
        {m.skills.map((r) => {
          const expr = d20Expr(r.value?.text, pen);
          const { adv, suffix } = rollAdvantage(r.adv, s.play.conditions.active, 'check');
          return (
            <li key={r.key} className="cs-row cs-skill" title={r.value?.hint}>
              <ProfDot prof={r.prof} readOnly={readOnly} onToggle={s.commit} name={r.name} />
              <span className="cs-row-ability">{r.ability}</span>
              <span className="cs-row-name">
                {r.name}
                <AdvMark marks={r.adv} />
                {r.notes && <span className="cs-roll-note" title={r.notes.join('\n')} aria-label={r.notes.join('; ')}>*</span>}
              </span>
              {expr ? (
                <button type="button" className="cs-row-value cs-rollable cs-skill-value" title={`${r.name} würfeln`} onClick={() => s.roll(rollLabel(`${r.name}${suffix}`, pen), expr, adv)}>
                  {r.value?.text}
                </button>
              ) : (
                <span className="cs-row-value cs-skill-value">{r.value?.text || '–'}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
