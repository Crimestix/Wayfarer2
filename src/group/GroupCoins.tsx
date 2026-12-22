/** Gruppenkasse: Betrag, dann „Von mir einlegen“, „Zu mir nehmen“, „Gefunden“, „Ausgegeben“; dazu der eigene Anteil beim Aufteilen. */
import { useState } from 'react';
import { purseText, purseValue } from '../domain/coins';
import { bookCoins, charPurse, defaultParts, equalShare, giveCoins, shareRound, takeCoins, takeShare, type Transfer, type TransferChar } from '../domain/group';
import type { CharEntries } from '../domain/charDoc';
import { Panel } from '../sheet/parts/Panel';
import { FULL_TEXT } from './GroupInventory';
import { CoinFields, NO_AMOUNT, purseFrom, Stepper, type GroupActions } from './parts';
import type { GroupProps } from './types';

const PARTS_KEY = 'weltwerk.gruppe.teiler';
const readParts = (): number | null => {
  try {
    const n = Number(localStorage.getItem(PARTS_KEY));
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
};
const writeParts = (n: number): void => {
  try {
    localStorage.setItem(PARTS_KEY, String(n));
  } catch {
    // Ohne Speicher gilt beim nächsten Mal wieder die Vorgabe.
  }
};

export function GroupCoinsPanel({ p, a, onClose }: { p: GroupProps; a: GroupActions; onClose: () => void }) {
  const [raw, setRaw] = useState<Record<keyof typeof NO_AMOUNT, string>>({ ...NO_AMOUNT });
  const [note, setNote] = useState('');
  const [hint, setHint] = useState('');
  // Selbst gewählt gilt; sonst die Zahl dessen, der diese Teilung begann, dann die zuletzt gemerkte, dann die Spieler am Tisch.
  const [picked, setPicked] = useState<number | null>(null);
  const [fresh, setFresh] = useState(false);
  const amount = purseFrom(raw);
  const some = purseValue(amount) > 0;
  const { char = null, view } = p;
  const mine = char ? charPurse(char.e) : null;
  const running = fresh ? null : shareRound(p.entries ?? {});
  const parts = picked ?? defaultParts(running?.of, readParts(), p.parts);
  const share = equalShare(p.entries ?? {}, parts, p.who, fresh);

  const move = (make: (c: TransferChar, g: CharEntries) => Transfer | null, done: string, fail: string) => {
    const undo = char?.transfer(make) ?? null;
    if (!undo) return setHint(view.room.state === 'full' ? FULL_TEXT : fail);
    onClose();
    a.tell(done, undo);
  };
  const book = (way: 'in' | 'out') => {
    if (!a.act((g) => bookCoins(g, way, amount, a.booker(), note) ?? {}, `${purseText(amount)} ${way === 'in' ? 'in die Kasse gelegt' : 'ausgegeben'}`)) return setHint('So viel ist nicht in der Kasse.');
    onClose();
  };
  return (
    <Panel title="Gruppenkasse" sub={`Darin: ${view.purseText}`} onClose={onClose}>
      <div className="gr-form">
        <CoinFields
          raw={raw}
          onChange={(next) => {
            setRaw(next);
            setHint('');
          }}
        />
        <input className="cs-field gr-why" type="text" value={note} placeholder="Wofür? (freiwillig)" aria-label="Wofür?" autoComplete="off" maxLength={300} onChange={(e) => setNote(e.target.value)} />
        {char && mine && (
          <>
            <h3 className="cs-h gr-h">
              Dein Beutel <span className="cs-muted">{purseText(mine)}</span>
            </h3>
            <div className="cs-inv-coin-acts">
              <button type="button" className="cs-btn" disabled={!some} onClick={() => move((c) => giveCoins(c, amount, a.booker(), note), `${purseText(amount)} aus deinem Beutel eingelegt`, 'So viel hast du nicht im Beutel.')}>
                Von mir einlegen
              </button>
              <button type="button" className="cs-btn" disabled={!some} onClick={() => move((c, g) => takeCoins(c, g, amount, a.booker()), `${purseText(amount)} liegen jetzt in deinem Beutel`, 'So viel ist nicht in der Kasse.')}>
                Zu mir nehmen
              </button>
            </div>
          </>
        )}
        <h3 className="cs-h">{char ? 'Ohne deinen Beutel' : 'Kasse'}</h3>
        <div className="cs-inv-coin-acts">
          <button type="button" className="cs-btn" disabled={!some} onClick={() => book('in')}>
            Gefunden
          </button>
          <button type="button" className="cs-btn" disabled={!some} onClick={() => book('out')}>
            Ausgegeben
          </button>
        </div>
        {hint && (
          <p className="cs-notice" role="status">
            {hint}
          </p>
        )}
        {char && view.purseValue > 0 && (
          <>
            <h3 className="cs-h">Gleich aufteilen</h3>
            <div className="gr-share">
              <span>durch</span>
              <Stepper
                value={parts}
                min={1}
                max={12}
                label="Durch wie viele?"
                onChange={(n) => {
                  setPicked(n);
                  // Die Zahl eines anderen nur übernommen: nicht als eigene merken.
                  if (n !== running?.of) writeParts(n);
                }}
              />
              <span className="gr-share-text">
                Dein Anteil: <strong>{share.text}</strong>
              </span>
            </div>
            {share.round && share.differs && (
              <p className="cs-notice" role="status">
                {share.round.by} hat durch {share.round.of} geteilt, das sind {share.round.eachText} für jeden. Mit einer anderen Zahl wird es ungleich.
              </p>
            )}
            <button type="button" className="cs-btn gr-wide" disabled={purseValue(share.share) === 0} onClick={() => move((c, g) => takeShare(c, g, parts, a.booker(), fresh), `Dein Anteil (${share.text}) liegt in deinem Beutel`, 'Es ist nichts mehr zu teilen.')}>
              Meinen Anteil nehmen
            </button>
            <p className="cs-hint">
              {share.already ? 'Du hast deinen Anteil schon genommen. ' : ''}
              {share.round
                ? `${share.round.by} hat durch ${share.round.of} geteilt. Schon genommen: ${share.round.taken.join(', ')}.`
                : 'Jeder nimmt seinen Anteil selbst. Was nicht aufgeht, bleibt in der Kasse.'}
            </p>
            {share.round && (
              <button
                type="button"
                className="cs-btn gr-wide"
                onClick={() => {
                  setFresh(true);
                  setPicked(null);
                }}
              >
                Was jetzt in der Kasse ist, neu teilen
              </button>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
