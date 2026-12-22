/**
 * Die Figuren eines Spielers: wechseln, neue anlegen, weglegen und zurückholen. Gelöscht wird nichts – weggelegt ist nur
 * ein Eintrag der Figur (domain/figures).
 */
import { newFigureBlock, splitFigures } from '../../src/domain/figures';
import { charName } from '../../src/domain/playerTable';
import { useBackClose } from '../../src/sheet/backClose';
import type { LocalChar } from '../charStore';

export function Figures({ chars, current, onPick, onNew, onArchive, onClose }: { chars: readonly LocalChar[]; current: string | null; onPick: (id: string) => void; onNew: () => void; onArchive: (id: string, on: boolean) => void; onClose: () => void }) {
  useBackClose(onClose);
  const { active, away } = splitFigures(chars);
  const block = newFigureBlock(chars.length);
  const name = (c: LocalChar) => charName(c.e) || 'Ohne Namen';
  return (
    <div className="rt-overlay" role="dialog" aria-modal="true" aria-label="Deine Figuren" onClick={onClose}>
      <div className="rt-sheet" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Deine Figuren</h2>
          <button type="button" className="text-btn" onClick={onClose}>
            Schließen
          </button>
        </header>
        <ul className="fig-list">
          {active.map((c) => (
            <li key={c.id}>
              <button type="button" className={c.id === current ? 'fig-name on' : 'fig-name'} aria-current={c.id === current} onClick={() => onPick(c.id)}>
                {name(c)}
              </button>
              <button type="button" className="text-btn" onClick={() => onArchive(c.id, true)} aria-label={`${name(c)} weglegen`}>
                Weglegen
              </button>
            </li>
          ))}
        </ul>
        {away.length > 0 && (
          <>
            <h3 className="bw-h">Weggelegt</h3>
            <ul className="fig-list">
              {away.map((c) => (
                <li key={c.id}>
                  <span className="fig-name quiet">{name(c)}</span>
                  <button type="button" className="text-btn" onClick={() => onArchive(c.id, false)} aria-label={`${name(c)} zurückholen`}>
                    Zurückholen
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {block ? (
          <p className="quiet">{block}</p>
        ) : (
          <button type="button" className="main-btn" onClick={onNew}>
            Neue Figur
          </button>
        )}
      </div>
    </div>
  );
}
