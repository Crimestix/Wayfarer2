/**
 * Zustände (Vorbild): alle 14 Zustände als Schalter, Erschöpfung Stufe 0–6 mit ihrer Wirkung, jeweils aufklappbar mit
 * dem Regeltext aus dem Regelwerk (Seiten des SRD bzw. des Spielleiters).
 */
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { conditionChanges, CONDITIONS, EXHAUSTION_MAX, EXHAUSTION_PAGE, exhaustionChanges } from '../../domain/sheetPlay';
import { exhaustionEffect } from '../../domain/sheetTop';
import { Panel } from './Panel';
import type { PanelProps } from './types';

export function ConditionsPanel({ s }: PanelProps<'conditions'>) {
  const { play, readOnly } = s;
  const active = new Set(play.conditions.active);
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
                <button type="button" role="switch" className={`cs-switch${on ? ' cs-on' : ''}`} aria-checked={on} aria-label={c.label} disabled={readOnly} onClick={() => s.commit(conditionChanges(c.key, !on))} />
                <span className={`cs-row-name${on ? ' cs-cond-on' : ''}`}>{c.label}</span>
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
    </Panel>
  );
}
