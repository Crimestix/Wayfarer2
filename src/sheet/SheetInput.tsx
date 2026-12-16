/**
 * Eingabefeld des Bogens: tippt man, bleibt der Entwurf lokal; gespeichert wird beim Verlassen, mit Enter, nach einer
 * Pause (`idleMs`) und spätestens beim Verschwinden des Feldes – nie geht Geschriebenes verloren. Kommt von außen ein
 * neuer Wert, übernimmt das Feld ihn nur, solange man nicht gerade darin schreibt. Escape nimmt den Entwurf zurück –
 * außer in einem Seitenfenster: dort schließt Escape das Fenster, und das Geschriebene wird vorher gespeichert.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';

export interface SheetInputProps {
  value: string;
  onCommit: (value: string) => void;
  /** Name für Bildschirmleser (sichtbare Beschriftung steht daneben). */
  label: string;
  className?: string;
  placeholder?: string;
  inputMode?: 'text' | 'numeric' | 'decimal';
  multiline?: boolean;
  readOnly?: boolean;
  /** Nach so vielen ms ohne Tippen speichern (Texte); ohne = erst beim Verlassen. */
  idleMs?: number;
  /** Unbrauchbare Eingaben (false) werden nicht weitergegeben; das Feld zeigt wieder den Wert. */
  accept?: (value: string) => boolean;
  /** Beim Erscheinen gleich hineinschreiben (Wert antippen → Feld). */
  autoFocus?: boolean;
  /** Nach dem Verlassen (gespeichert ist dann schon). */
  onDone?: () => void;
}

export function SheetInput({ value, onCommit, label, className, placeholder, inputMode, multiline, readOnly, idleMs, accept, autoFocus, onDone }: SheetInputProps) {
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ draft, value, onCommit, accept });
  latest.current = { draft, value, onCommit, accept };

  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);

  const flush = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const cur = latest.current;
    if (cur.draft !== cur.value && cur.accept && !cur.accept(cur.draft)) {
      latest.current = { ...cur, draft: cur.value };
      setDraft(cur.value);
      return;
    }
    if (cur.draft !== cur.value) {
      cur.onCommit(cur.draft);
      // Bis der neue Wert von außen zurückkommt, gilt der Entwurf als gespeichert (kein zweites Speichern).
      latest.current = { ...cur, value: cur.draft };
    }
  }, []);

  // Beim Verschwinden (Reiter gewechselt, Seite geschlossen) wird gespeichert.
  useEffect(() => () => flush(), [flush]);

  const change = (next: string) => {
    editing.current = true;
    setDraft(next);
    latest.current = { ...latest.current, draft: next };
    if (idleMs !== undefined) {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(flush, idleMs);
    }
  };

  const blur = () => {
    flush();
    editing.current = false;
    onDone?.();
  };

  const key = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && e.currentTarget.closest('[role="dialog"]')) {
      // Im Seitenfenster schließt Escape das Fenster: vorher speichern (Verlassen speichert), nie Geschriebenes verlieren.
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      latest.current = { ...latest.current, draft: latest.current.value };
      setDraft(latest.current.value);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      e.currentTarget.blur();
    } else if (e.key === 'Enter' && !multiline) {
      e.currentTarget.blur();
    }
  };

  if (readOnly) {
    return multiline ? <div className={`${className ?? ''} cs-readonly cs-multiline`}>{value}</div> : <span className={`${className ?? ''} cs-readonly`}>{value || '–'}</span>;
  }
  const common = {
    className,
    value: draft,
    placeholder,
    'aria-label': label,
    onFocus: () => {
      editing.current = true;
    },
    onBlur: blur,
    onKeyDown: key,
    spellCheck: multiline === true,
    autoFocus,
  };
  return multiline ? (
    <textarea {...common} onChange={(e) => change(e.target.value)} rows={textRows(draft)} />
  ) : (
    <input {...common} type="text" inputMode={inputMode} enterKeyHint="done" autoComplete="off" onChange={(e) => change(e.target.value)} />
  );
}

/** Höhe eines mehrzeiligen Feldes: so hoch wie der Text (grob 40 Zeichen je Zeile auf dem Handy), 2 bis 10 Zeilen. */
function textRows(text: string): number {
  const lines = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 40)), 0);
  return Math.min(10, Math.max(2, lines + 1));
}
