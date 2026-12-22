/**
 * Zustände (Vorbild): alle 14 Zustände als Schalter, Erschöpfung Stufe 0–6 mit ihrer Wirkung, jeweils aufklappbar mit
 * dem Regeltext aus dem Regelwerk (Seiten des SRD bzw. des Spielleiters).
 */
import { ChevronDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { otherRunChanges, otherSpellRuns } from '../../domain/running';
import { conditionChanges, CONDITIONS, EXHAUSTION_MAX, EXHAUSTION_PAGE, exhaustionChanges } from '../../domain/sheetPlay';
import { exhaustionEffect } from '../../domain/sheetTop';
import { Panel } from './Panel';
import type { PanelProps } from './types';

export function ConditionsPanel({ s }: PanelProps<'conditions'>) {
  const { play, readOnly } = s;
  const { muted = {}, byRun = {} } = play.conditions;
  const active = new Set([...play.conditions.active, ...CONDITIONS.map((c) => c.key).filter((k) => muted[k] !== undefined)]);
  const others = useMemo(() => (s.rules && s.derived ? otherSpellRuns(s.rules.all()) : []), [s.rules, s.derived]);
  const [open, setOpen] = useState<string | null>(null);
  const toggle = (k: string) => setOpen(open === k ? null : k);
  const ex = play.conditions.exhaustion;
  return (
    <Panel title="Zustände" sub={active.size || ex ? `${active.size + (ex ? 1 : 0)} aktiv` : undefined} onClose={s.close}>
      <ul className="cs-list cs-cond-list">
        {CONDITIONS.map((c) => {
          const on = active.has(c.key);
          const text = open === c.key ? s.ruleText?.(c.page) : null;
          return (
            <li key={c.key} className="cs-cond">
              <div className="cs-row">
                <button type="button" role="switch" className={`cs-switch${on ? ' cs-on' : ''}`} aria-checked={on} aria-label={c.label} disabled={readOnly || byRun[c.key] !== undefined} onClick={() => s.commit(conditionChanges(c.key, !on))} />
                <span className={`cs-row-name${on ? ' cs-cond-on' : ''}`}>
                  {c.label}
                  {on && muted[c.key] !== undefined && <span className="cs-muted cs-small"> · Du bist immun ({muted[c.key]})</span>}
                  {byRun[c.key] !== undefined && <span className="cs-muted cs-small"> · {byRun[c.key]}</span>}
                </span>
                {s.ruleText && (
                  <button type="button" className={`cs-icon cs-fold${open === c.key ? ' cs-open' : ''}`} aria-expanded={open === c.key} aria-label={`Regeltext ${c.label}`} onClick={() => toggle(c.key)}>
                    <ChevronDown size={16} aria-hidden />
                  </button>
                )}
              </div>
              {text && <div className="cs-cond-text">{text}</div>}
            </li>
          );
        })}
      </ul>

      <div className="cs-cond-ex">
        <div className="cs-row">
          <span className="cs-row-name">Erschöpfung</span>
          {s.ruleText && (
            <button type="button" className={`cs-icon cs-fold${open === 'exhaustion' ? ' cs-open' : ''}`} aria-expanded={open === 'exhaustion'} aria-label="Regeltext Erschöpfung" onClick={() => toggle('exhaustion')}>
              <ChevronDown size={16} aria-hidden />
            </button>
          )}
        </div>
        <div className="cs-seg" role="group" aria-label="Erschöpfungsstufe">
          {Array.from({ length: EXHAUSTION_MAX + 1 }, (_, n) => (
            <button key={n} type="button" className={`cs-seg-btn${ex === n ? ' cs-on' : ''}${n === EXHAUSTION_MAX && ex === n ? ' cs-seg-danger' : ''}`} aria-pressed={ex === n} disabled={readOnly} onClick={() => s.commit(exhaustionChanges(n))}>
              {n}
            </button>
          ))}
        </div>
        <p className={`cs-cond-effect${ex >= EXHAUSTION_MAX ? ' cs-danger-text' : ex ? '' : ' cs-muted'}`}>{exhaustionEffect(ex)}</p>
        {open === 'exhaustion' && s.ruleText && <div className="cs-cond-text">{s.ruleText(EXHAUSTION_PAGE)}</div>}
      </div>

      {!readOnly && others.length > 0 && (
        <div className="cs-cond-others">
          <label className="cs-row-name" htmlFor="cs-cond-other">
            Jemand hat dich verzaubert?
          </label>
          <select
            id="cs-cond-other"
            className="cs-field"
            value=""
            onChange={(e) => {
              const x = others.find((o) => o.page === e.target.value);
              if (x) s.commit(otherRunChanges(x.page, x.runs, x.level));
              s.close();
            }}
          >
            <option value="">Zauber wählen …</option>
            {others.map((o) => (
              <option key={o.page} value={o.page}>
                {o.title}
              </option>
            ))}
          </select>
        </div>
      )}
    </Panel>
  );
}
