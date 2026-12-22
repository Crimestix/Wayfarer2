/**
 * Oberste Zeile (Vorbild): sechs Attribute (Modifikator groß – Antippen würfelt W20 + Mod –, Wert klein und
 * beschreibbar), Übungsbonus, Bewegung (Gehen und weitere Arten, Erschöpfung zieht ab), Heldische Inspiration und der
 * TP-Kasten (bei 0 TP die Todesrettungswürfe).
 */
import './TopRow.css';
import { useState } from 'react';
import { inspirationChanges, type AbilityRow } from '../../domain/sheet';
import { splitHpHints } from '../../domain/levelUpButton';
import { abilityRollMode } from '../../domain/sheetRolls';
import { d20Expr, hpToRuleChanges, speedLines } from '../../domain/sheetTop';
import { HpBox } from '../HpControl';
import { SheetInput } from '../SheetInput';
import { RuleNote, SignMark, StatTile } from './common';
import type { PartProps } from './types';

/** `brief` = ohne die sechs Attribute (Fenster der Figur am Spieltisch). */
export function TopRow({ s, brief = false }: PartProps & { brief?: boolean }) {
  const { m, readOnly } = s;
  const { singles } = m;
  const hpHint = splitHpHints(m.derived?.hints ?? []).hp;
  return (
    <div className="cs-top">
      {!brief && m.abilities.some((a) => a.score || a.mod) && (
        <section className="cs-abilities" aria-label="Attribute">
          {m.abilities.map((a) => (
            <AbilityTile key={a.key} row={a} s={s} />
          ))}
        </section>
      )}

      <div className="cs-top-rest">
        <section className="cs-stats" aria-label="Kennzahlen">
          <StatTile label={'Übungs­bonus'} cell={singles.pb} readOnly={readOnly} onCommit={s.setValue} toRule={s.toRule} />
          <SpeedTile s={s} />
          <div className="cs-stat cs-stat-insp">
            <button
              type="button"
              className={`cs-insp${m.inspiration ? ' cs-on' : ''}`}
              aria-pressed={m.inspiration}
              aria-label="Heldische Inspiration"
              disabled={readOnly}
              onClick={() => s.commit(inspirationChanges(!m.inspiration))}
            />
            <span className="cs-stat-label">Heldische Inspiration</span>
          </div>
        </section>

        {m.hp && <HpBox s={s} />}
      </div>
      {hpHint && (
        <p className="cs-rule-line cs-hp-missing">
          {hpHint}
          {s.onLevelUp && !readOnly && (
            <button type="button" className="cs-link" onClick={s.onLevelUp}>
              Jetzt würfeln
            </button>
          )}
        </p>
      )}
      {m.hp?.rule !== undefined && (
        <p className="cs-rule-line">
          Regel: höchstens {m.hp.rule} TP{' '}
          {!readOnly && (
            <button type="button" className="cs-link" title="Die eigene Höchstzahl weicht ab – auf den Regelwert setzen" onClick={() => m.hp && s.commit(hpToRuleChanges(m.hp))}>
              Übernehmen
            </button>
          )}
        </p>
      )}
    </div>
  );
}

function AbilityTile({ row, s }: { row: AbilityRow; s: PartProps['s'] }) {
  const score = row.score;
  const mode = abilityRollMode(s.play, row);
  return (
    <div className="cs-ability" title={row.score?.hint ?? row.mod?.hint}>
      <span className="cs-ability-label">
        <span className="cs-long">{row.label}</span>
        <span className="cs-short" aria-hidden>
          {row.short}
        </span>
        <SignMark mode={mode} />
      </span>
      {d20Expr(row.mod?.text) ? (
        <button type="button" className="cs-ability-mod cs-rollable" data-d20 title={`${row.label} würfeln`} aria-label={`${row.label} ${row.mod?.text ?? ''} – würfeln`} onClick={() => s.d20(row.label, row.mod?.text, mode)}>
          {row.mod?.text}
        </button>
      ) : (
        <span className="cs-ability-mod">{row.mod?.text || '–'}</span>
      )}
      {score &&
        (score.editable ? (
          <SheetInput className="cs-ability-score" value={score.input} label={row.label} inputMode="numeric" readOnly={s.readOnly} onCommit={(raw) => s.setValue(score.field, raw)} />
        ) : (
          <span className="cs-ability-score">{score.text || '–'}</span>
        ))}
      <RuleNote cell={score} toRule={s.toRule} />
    </div>
  );
}

/** Bewegung: Gehen groß, weitere Arten klein darunter; Antippen schreibt in das Feld (eigener Wert). */
function SpeedTile({ s }: PartProps) {
  const cell = s.m.singles.speed;
  const [edit, setEdit] = useState(false);
  // Gepackt, Festgesetzt …: Bewegungsrate 0, gleich welcher Art.
  const stuck = s.play.conditions.speedZero ?? [];
  const lines = speedLines(cell?.text ?? '', s.play.speeds, stuck.length ? Infinity : s.play.conditions.speedPenalty);
  if (!cell && lines.length === 0) return null;
  const main = lines[0];
  const more = lines.slice(1);
  const canEdit = cell?.editable && !s.readOnly;
  return (
    <div className="cs-stat cs-stat-speed" title={cell?.hint}>
      {edit && cell ? (
        <SheetInput className="cs-stat-value" value={cell.input} label="Bewegung" autoFocus placeholder="9 m, Fliegen 9 m" onCommit={(raw) => s.setValue(cell.field, raw)} onDone={() => setEdit(false)} />
      ) : canEdit ? (
        <button type="button" className="cs-stat-value cs-link-value" title="Bewegung ändern" onClick={() => setEdit(true)}>
          {main?.text || '–'}
        </button>
      ) : (
        <span className="cs-stat-value">{main?.text || '–'}</span>
      )}
      <span className="cs-stat-label">{main && main.label && main.label !== 'Gehen' ? main.label : 'Bewegung'}</span>
      {more.length > 0 && (
        <span className="cs-speed-more">
          {more.map((x) => (
            <span key={x.label + x.text}>
              {x.label} {x.text}
            </span>
          ))}
        </span>
      )}
      {stuck.length > 0 && <span className="cs-speed-pen">{stuck.join(', ')}</span>}
      {!stuck.length && s.play.conditions.speedPenalty > 0 && <span className="cs-speed-pen">Erschöpfung −{String(s.play.conditions.speedPenalty).replace('.', ',')} m</span>}
      <RuleNote cell={cell} toRule={s.toRule} />
    </div>
  );
}
