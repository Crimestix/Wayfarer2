/**
 * Trefferpunkte: aktuell / höchstens, temporäre TP, Schaden und Heilung mit einer Zahl, bei 0 TP die
 * Todesrettungswürfe. Gerechnet wird in domain/sheet; hier wird nur gezeigt und weitergereicht.
 */
import { useState } from 'react';
import { damageChanges, deathChanges, healChanges, hpSetChanges, parseAmount, tempHpChanges, type CharChanges, type HpState } from '../domain/sheet';
import { SheetInput } from './SheetInput';

const isAmount = (raw: string): boolean => parseAmount(raw) !== null;

export interface HpControlProps {
  hp: HpState;
  deathOk: number;
  deathFail: number;
  readOnly?: boolean;
  onChange: (changes: CharChanges) => void;
}

export function HpControl({ hp, deathOk, deathFail, readOnly, onChange }: HpControlProps) {
  const [amount, setAmount] = useState('');
  const n = parseAmount(amount);
  const name = hp.field.name.trim() || 'Trefferpunkte';

  const act = (changes: CharChanges) => {
    if (Object.keys(changes).length) onChange(changes);
    setAmount('');
  };
  const setNum = (key: 'cur' | 'max') => (raw: string) => {
    const v = parseAmount(raw);
    if (v !== null) onChange(hpSetChanges(hp, { [key]: v }));
  };

  if (!hp.set) {
    return (
      <section className="cs-hp" aria-label={name}>
        <div className="cs-hp-title">{name}</div>
        {readOnly ? (
          <div className="cs-muted">noch nicht eingetragen</div>
        ) : (
          <label className="cs-hp-first">
            <span>Höchste TP</span>
            <SheetInput className="cs-field cs-num" value="" label="Höchste Trefferpunkte" inputMode="numeric" placeholder="z. B. 12" accept={isAmount} onCommit={setNum('max')} />
          </label>
        )}
      </section>
    );
  }

  const down = hp.cur <= 0;
  return (
    <section className={`cs-hp${down ? ' cs-down' : ''}`} aria-label={name}>
      <div className="cs-hp-top">
        <div className="cs-hp-title">{name}</div>
        <div className="cs-hp-values">
          <SheetInput className="cs-hp-cur" value={String(hp.cur)} label="Aktuelle Trefferpunkte" inputMode="numeric" readOnly={readOnly} accept={isAmount} onCommit={setNum('cur')} />
          <span className="cs-hp-sep">/</span>
          <SheetInput className="cs-hp-max" value={String(hp.max)} label="Höchste Trefferpunkte" inputMode="numeric" readOnly={readOnly} accept={isAmount} onCommit={setNum('max')} />
          {hp.temp > 0 && (
            <span className="cs-hp-temp" title="Temporäre Trefferpunkte">
              +{hp.temp} temp.
            </span>
          )}
        </div>
      </div>
      {!readOnly && (
        <div className="cs-hp-actions">
          <input
            className="cs-field cs-num cs-hp-amount"
            type="text"
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            aria-label="Menge"
            placeholder="Menge"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <button type="button" className="cs-btn" disabled={n === null || n === 0} onClick={() => n !== null && act(damageChanges(hp, n))}>
            Schaden
          </button>
          <button type="button" className="cs-btn" disabled={n === null || n === 0} onClick={() => n !== null && act(healChanges(hp, n, { ok: deathOk, fail: deathFail }))}>
            Heilen
          </button>
          <button type="button" className="cs-btn" disabled={n === null} onClick={() => n !== null && act(tempHpChanges(n))} title="Temporäre TP setzen (0 entfernt sie)">
            Temp. TP
          </button>
        </div>
      )}
      {(down || deathOk > 0 || deathFail > 0) && (
        <div className="cs-death">
          <DeathRow label="Erfolge" count={deathOk} readOnly={readOnly} onSet={(v) => onChange(deathChanges('ok', v))} />
          <DeathRow label="Fehlschläge" count={deathFail} danger readOnly={readOnly} onSet={(v) => onChange(deathChanges('fail', v))} />
        </div>
      )}
    </section>
  );
}

function DeathRow({ label, count, danger, readOnly, onSet }: { label: string; count: number; danger?: boolean; readOnly?: boolean; onSet: (n: number) => void }) {
  return (
    <div className="cs-death-row" role="group" aria-label={`Todesrettungswürfe: ${label}`}>
      <span className="cs-death-label">{label}</span>
      {[0, 1, 2].map((i) => (
        <button
          key={i}
          type="button"
          className={`cs-pip${i < count ? (danger ? ' cs-on-danger' : ' cs-on') : ''}`}
          aria-label={`${label} ${i + 1}`}
          aria-pressed={i < count}
          disabled={readOnly}
          onClick={() => onSet(count === i + 1 ? i : i + 1)}
        />
      ))}
    </div>
  );
}
