/** Kleine Bausteine der Gruppe: Eingabe einer Zeile, Menge zum Verschieben, Münzfelder, Meldung mit „Rückgängig“. */
import { Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CharEntries } from '../domain/charDoc';
import { undoChanges, type Booker } from '../domain/group';
import type { Purse } from '../domain/coins';
import { COINS, parseAmount, type CharChanges } from '../domain/sheet';
import type { GroupProps } from './types';

/** Entwurf im Reiter gemerkt: ein halb getippter Titel übersteht Neuladen und das Wegräumen durch das Handy. */
function useDraft(key: string): [string, (v: string) => void] {
  const full = `weltwerk.gruppe.entwurf.${key}`;
  const [text, setText] = useState(() => {
    try {
      return sessionStorage.getItem(full) ?? '';
    } catch {
      return '';
    }
  });
  const set = (v: string): void => {
    setText(v);
    try {
      if (v) sessionStorage.setItem(full, v);
      else sessionStorage.removeItem(full);
    } catch {
      // Ohne Speicher bleibt der Entwurf nur im Feld.
    }
  };
  return [text, set];
}

/** Ein Feld, Enter, fertig. `stay` = Schreibmarke bleibt (mehrere Schritte hintereinander). */
export function QuickAdd({ draft, placeholder, onAdd, stay = false }: { draft: string; placeholder: string; onAdd: (text: string) => void; stay?: boolean }) {
  const [text, setText] = useDraft(draft);
  const ready = text.trim() !== '';
  return (
    <form
      className="gr-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onAdd(text.trim());
        setText('');
        if (!stay && document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }}
    >
      <input className="cs-field" type="text" value={text} placeholder={placeholder} aria-label={placeholder} enterKeyHint="done" autoComplete="off" onChange={(e) => setText(e.target.value)} />
      {/* Der Druck nimmt dem Feld die Schreibmarke nicht weg: sonst spränge am Handy die Tastatur unter dem Finger. */}
      <button type="submit" className="cs-btn" disabled={!ready} onPointerDown={(e) => e.preventDefault()}>
        Anlegen
      </button>
    </form>
  );
}

/** Im Fenster eines Textes: Zwei haben zugleich daran geschrieben. */
export function TextNote({ note, path }: { note: GroupProps['textNote']; path: string }) {
  if (!note || note.path !== path) return null;
  if (note.node !== undefined) return <>{note.node}</>;
  return (
    <p className="cs-notice gr-settle" role="status">
      <span>Ihr habt zugleich daran geschrieben. Beide Texte stehen jetzt untereinander.</span>
      <button type="button" className="cs-btn" onClick={note.onSeen}>
        Gut
      </button>
    </p>
  );
}

/** Ganze Zahl aus dem Feld einer Menge; null = (noch) keine. */
const wholeOf = (raw: string): number | null => (/^\s*\d{1,6}\s*$/.test(raw) ? Number(raw) : null);

/** Zahl mit − und + zwischen `min` und `max`; antippen und eintippen geht auch. `live` = gilt schon beim Tippen. */
export function Stepper({ value, min = 0, max = Infinity, label, live = false, onChange }: { value: number; min?: number; max?: number; label: string; live?: boolean; onChange: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const set = (raw: string): void => {
    const n = wholeOf(raw);
    if (n !== null && Math.min(max, Math.max(min, n)) !== value) onChange(Math.min(max, Math.max(min, n)));
  };
  return (
    <span className="cs-inv-qty gr-stepper" role="group" aria-label={label}>
      <button type="button" className="cs-icon" aria-label="eins weniger" disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Minus size={14} aria-hidden />
      </button>
      {value < 0 ? (
        <span className="cs-inv-qty-n">{String(value).replace('-', '−')}</span>
      ) : (
        <input
          className="cs-field cs-num gr-stepper-n"
          type="text"
          inputMode="numeric"
          enterKeyHint="done"
          autoComplete="off"
          aria-label={label}
          value={draft ?? String(value).replace('.', ',')}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setDraft(e.target.value);
            if (live) set(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }}
          onBlur={() => {
            if (draft !== null) set(draft);
            setDraft(null);
          }}
        />
      )}
      <button type="button" className="cs-icon" aria-label="eins mehr" disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Plus size={14} aria-hidden />
      </button>
    </span>
  );
}

/** „In die Gruppe legen“ bzw. „Zu mir nehmen“: ab zwei Stück mit Menge und „Alle“. */
export function MoveItems({ have, label, onMove }: { have: number; label: string; onMove: (n: number) => void }) {
  const [want, setWant] = useState(1);
  const n = Math.min(Math.max(1, want), Math.max(1, have));
  if (have < 1) return null;
  return (
    <div className="gr-move">
      <button type="button" className="cs-btn gr-main" aria-label={have > 1 ? `${label}: ${n}` : label} onClick={() => onMove(n)}>
        {label}
      </button>
      {have > 1 && (
        <>
          <span className="gr-move-n">Wie viele?</span>
          <Stepper value={n} min={1} max={have} label="Wie viele?" live onChange={setWant} />
          <button type="button" className="cs-btn" disabled={n === have} onClick={() => setWant(have)}>
            Alle {have}
          </button>
        </>
      )}
    </div>
  );
}

export const NO_AMOUNT: Readonly<Record<keyof Purse, string>> = { cp: '', sp: '', ep: '', gp: '', pp: '' };

/** Eingetippte Beträge als Beutel; Unlesbares zählt 0. */
export const purseFrom = (raw: Readonly<Record<keyof Purse, string>>): Purse => {
  const n = (k: keyof Purse): number => parseAmount(raw[k]) ?? 0;
  return { cp: n('cp'), sp: n('sp'), ep: n('ep'), gp: n('gp'), pp: n('pp') };
};

/** Fünf Felder für einen Betrag. */
export function CoinFields({ raw, onChange }: { raw: Readonly<Record<keyof Purse, string>>; onChange: (raw: Record<keyof Purse, string>) => void }) {
  return (
    <div className="cs-inv-coins">
      {COINS.map((c) => (
        <label key={c.key} className="cs-inv-coin" title={c.name}>
          <span className="cs-inv-coin-label">{c.label}</span>
          <input className="cs-field cs-num" type="text" inputMode="numeric" autoComplete="off" placeholder="0" aria-label={`Betrag ${c.name}`} value={raw[c.key]} onChange={(e) => onChange({ ...raw, [c.key]: e.target.value })} />
        </label>
      ))}
    </div>
  );
}

const TOAST_MS = 12_000;

export interface GroupActions {
  /** Ändern ohne Meldung. */
  commit: GroupProps['commit'];
  /** Ändern, kurz melden und „Rückgängig“ anbieten. false = es gab nichts zu ändern. */
  act: (make: (group: CharEntries) => CharChanges, text: string) => boolean;
  /** Nur melden, auf Wunsch mit „Rückgängig“ (false = geht nicht mehr). */
  tell: (text: string, undo?: () => boolean) => void;
  booker: () => Booker;
  /** Die Meldung; einmal in die Oberfläche setzen. */
  toast: ReactNode;
}

/** `quiet` = gerade nicht zu sehen oder ein Fenster ist offen: die Meldung geht weg, sonst läge sie über fremden Knöpfen. */
export function useGroupActions({ commit, who, newId, device }: Pick<GroupProps, 'commit' | 'who' | 'newId' | 'device'>, quiet: boolean): GroupActions {
  const [note, setNote] = useState<{ n: number; text: string; undo?: () => boolean } | null>(null);
  useEffect(() => {
    if (quiet) setNote(null);
  }, [quiet]);
  const tell = useCallback((text: string, undo?: () => boolean) => setNote((old) => ({ n: (old?.n ?? 0) + 1, text, ...(undo ? { undo } : {}) })), []);
  useEffect(() => {
    if (!note) return undefined;
    const t = setTimeout(() => setNote(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [note]);
  const act: GroupActions['act'] = (make, text) => {
    const done: { before: CharEntries; changes: CharChanges }[] = [];
    commit((g) => {
      const changes = make(g);
      done[0] = { before: g, changes };
      return changes;
    });
    const [last] = done;
    if (!last || Object.keys(last.changes).length === 0) return false;
    tell(text, () => {
      let some = false;
      commit((now) => {
        const back = undoChanges(last.before, last.changes, now);
        some = Object.keys(back).length > 0;
        return back;
      });
      return some;
    });
    return true;
  };
  const booker = (): Booker => ({ who, id: newId, now: Date.now(), ...(device !== undefined ? { device } : {}) });
  const toast =
    note &&
    createPortal(
      <div className="cs-sheet cs-panel-root cs-roll-root">
        <div key={note.n} className="cs-roll gr-toast" role="status">
          <span>{note.text}</span>
          {note.undo && (
            <button
              type="button"
              className="cs-btn cs-roll-act"
              onClick={() => {
                const back = note.undo?.();
                if (back) setNote(null);
                else tell('Das geht nicht mehr – es hat sich inzwischen etwas geändert.');
              }}
            >
              Rückgängig
            </button>
          )}
        </div>
      </div>,
      document.body,
    );
  return { commit, act, tell, booker, toast };
}
