/** Münzen einnehmen oder ausgeben: ein Betrag je Sorte, zwei Knöpfe. Gerechnet und gewechselt wird in domain/coins. */
import { useState } from 'react';
import { addCoins, purseChanges, purseOf, purseText, purseValue, spendCoins, type Purse } from '../../domain/coins';
import { parseAmount } from '../../domain/sheet';
import { Panel } from '../parts/Panel';
import type { SheetCtx } from '../parts/types';

const NONE: Record<keyof Purse, string> = { cp: '', sp: '', ep: '', gp: '', pp: '' };

export function CoinsPanel({ s }: { s: SheetCtx }) {
  const [raw, setRaw] = useState(NONE);
  const have = purseOf(s.m.coins);
  const amount = purseOf(s.m.coins.map((c) => ({ ...c, amount: parseAmount(raw[c.key]) ?? 0 })));
  const some = purseValue(amount) > 0;
  const plus = addCoins(have, amount);
  const minus = spendCoins(have, amount);
  const done = (next: Purse) => {
    s.commit(purseChanges(have, next));
    s.close();
  };
  return (
    <Panel title="Münzen" sub={`Im Beutel: ${purseText(have)}`} onClose={s.close}>
      <div className="cs-inv-coins">
        {s.m.coins.map((c) => (
          <label key={c.key} className="cs-inv-coin" title={c.name}>
            <span className="cs-inv-coin-label">{c.label}</span>
            <input className="cs-field cs-num" type="text" inputMode="numeric" autoComplete="off" placeholder="0" aria-label={`Betrag ${c.name}`} value={raw[c.key]} onChange={(e) => setRaw({ ...raw, [c.key]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="cs-inv-coin-acts">
        <button type="button" className="cs-btn" disabled={!some} onClick={() => done(plus)}>
          Einnehmen
        </button>
        <button type="button" className="cs-btn" disabled={!some || !minus} onClick={() => minus && done(minus)}>
          Ausgeben
        </button>
        {s.toGroup && (
          <button type="button" className="cs-btn cs-inv-coin-group" disabled={!some || !minus} onClick={() => s.toGroup?.coins(amount)}>
            In die Gruppe legen
          </button>
        )}
      </div>
      {some && (
        <p className="cs-muted cs-inv-coin-after" aria-live="polite">
          Nach dem Einnehmen: {purseText(plus)}
          <br />
          {minus ? `Nach dem Ausgeben: ${purseText(minus)}` : 'Zum Ausgeben reicht es nicht.'}
        </p>
      )}
    </Panel>
  );
}
