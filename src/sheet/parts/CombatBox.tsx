/**
 * Rechts oben (Vorbild): Initiative (Antippen würfelt), Rüstungsklasse (Schildform), Verteidigungen nach Art mit
 * Herkunft (Resistenzen, Immunitäten, Anfälligkeiten, Zustandsimmunitäten; eigene hinzufügen) und Zustände
 * (Seitenfenster mit allen Zuständen und der Erschöpfung).
 */
import './CombatBox.css';
import { useState } from 'react';
import { CONDITIONS } from '../../domain/sheetPlay';
import { initiativeRollMode } from '../../domain/sheetRolls';
import { d20Expr, defenseGroups, ownDefensesChanges, ownDefensesText } from '../../domain/sheetTop';
import { SheetInput } from '../SheetInput';
import { RuleNote, SignMark, StatTile } from './common';
import type { PartProps } from './types';

export function CombatBox({ s }: PartProps) {
  const { m, readOnly, play } = s;
  const { singles } = m;
  const d = m.derived;
  const initMode = initiativeRollMode(play, m.initiativeAdv);
  const [editOwn, setEditOwn] = useState(false);
  const active = play.conditions.active.map((k) => CONDITIONS.find((c) => c.key === k)?.label ?? k);
  if (play.conditions.exhaustion > 0) active.push(`Erschöpfung ${play.conditions.exhaustion}`);
  const own = ownDefensesText(s.entries);
  const groups = defenseGroups(play.defenses, d?.defenses ?? [], own);
  const ac = singles.ac;
  return (
    <section className="cs-combat" aria-label="Kampfwerte">
      <div className="cs-combat-stats">
        <StatTile
          label="Initiative"
          cell={singles.initiative}
          readOnly={readOnly}
          onCommit={s.setValue}
          toRule={s.toRule}
          mark={<SignMark mode={initMode} />}
          onRoll={d20Expr(singles.initiative?.text) ? () => s.d20('Initiative', singles.initiative?.text, initMode, { initiative: true }) : undefined}
        />
        {ac && (
          <div className="cs-stat cs-ac" title={ac.hint}>
            <span className="cs-ac-shield">
              {ac.editable ? <SheetInput className="cs-stat-value" value={ac.input} label="Rüstungsklasse" readOnly={readOnly} placeholder="–" onCommit={(raw) => s.setValue(ac.field, raw)} /> : <span className="cs-stat-value">{ac.text || '–'}</span>}
            </span>
            <span className="cs-stat-label">{'Rüstungs­klasse'}</span>
            <RuleNote cell={ac} toRule={s.toRule} />
          </div>
        )}
      </div>
      <div className="cs-combat-side">
        <div className="cs-combat-block">
          <div className="cs-combat-headrow">
            <h3 className="cs-h">Verteidigungen</h3>
            {!readOnly && !editOwn && (
              <button type="button" className="cs-link cs-small" onClick={() => setEditOwn(true)}>
                {own ? 'Eigene ändern' : '+ Eigene'}
              </button>
            )}
          </div>
          {groups.length > 0 ? (
            <ul className="cs-plain cs-def">
              {groups.map((g) => (
                <li key={g.label}>
                  <span className="cs-def-kind">{g.label}</span>{' '}
                  {g.items.map((x, i) => (
                    <span key={x.label + x.source} className="cs-def-item" title={x.source ? `aus ${x.source}` : undefined}>
                      {i > 0 && ', '}
                      {x.label}
                      {x.source && <span className="cs-def-src"> ({x.source})</span>}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          ) : (
            !editOwn && <p className="cs-muted">Keine</p>
          )}
          {editOwn && (
            <SheetInput className="cs-field cs-def-own" value={own} label="Eigene Verteidigungen" placeholder="z. B. Resistenz Feuer (Ring), durch Komma getrennt" autoFocus idleMs={1000} onCommit={(raw) => s.commit(ownDefensesChanges(raw))} onDone={() => setEditOwn(false)} />
          )}
        </div>
        <div className="cs-combat-block">
          <h3 className="cs-h">Zustände</h3>
          <button type="button" className={`cs-cond-btn${active.length ? ' cs-cond-some' : ''}`} onClick={() => s.open({ kind: 'conditions' })}>
            {active.length ? active.join(', ') : 'Keine'}
            <span className="cs-muted cs-small"> · {active.length ? 'ändern' : 'hinzufügen'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
