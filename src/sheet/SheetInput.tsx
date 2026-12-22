/**
 * Eingabefeld des Bogens: tippt man, bleibt der Entwurf lokal; gespeichert wird beim Verlassen, mit Enter, nach einer
 * Pause (`idleMs`) und spätestens beim Verschwinden des Feldes – nie geht Geschriebenes verloren. Kommt von außen ein
 * neuer Wert, übernimmt das Feld ihn, solange nichts Ungespeichertes darin steht; wer nichts tippt, speichert auch
 * nichts (Regeln rein in domain/draftField). Escape nimmt den Entwurf zurück –
 * außer in einem Seitenfenster: dort schließt Escape das Fenster, und das Geschriebene wird vorher gespeichert.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { textRoom } from '../domain/charTexts';
import { draftFlush, draftReceived, draftReset, draftTyped, fieldDraft, type FieldDraft } from '../domain/draftField';

/**
 * Kam beim Tippen von außen ein neuer Wert, den das Speichern jetzt ersetzt, läuft `commit` hierüber: Die Spieler-App
 * merkt sich den ersetzten Text und bietet ihn an. Ohne Anbieter (Weltwerk: Eingehendes wartet dort, bis das Feld
 * verlassen ist, und Verdrängtes steht im Verlauf) wird einfach gespeichert.
 */
export const UnseenText = createContext<((unseen: string, commit: () => void) => void) | null>(null);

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
  const field = useRef<FieldDraft>(fieldDraft(value));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onUnseen = useContext(UnseenText);
  const latest = useRef({ value, onCommit, accept, onUnseen });
  latest.current = { value, onCommit, accept, onUnseen };

  const show = useCallback((next: FieldDraft) => {
    field.current = next;
    setDraft(next.draft);
  }, []);

  // Kommt von außen Text dazu, während die Schreibmarke im Feld steht, bleibt sie an ihrer Stelle (sonst spränge sie ans Ende).
  const input = useRef<HTMLTextAreaElement | null>(null);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current !== null) input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [draft]);

  useEffect(() => {
    const el = input.current;
    const next = draftReceived(field.current, value);
    if (el && document.activeElement === el && next.draft !== field.current.draft) {
      const at = el.selectionStart;
      if (next.draft.slice(0, at) === field.current.draft.slice(0, at)) caret.current = at;
    }
    show(next);
  }, [value, show]);

  const flush = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const { value: now, onCommit: save, accept: ok, onUnseen: report } = latest.current;
    const { next, commit, unseen } = draftFlush(draftReceived(field.current, now), ok);
    show(next);
    if (commit === null) return;
    if (unseen !== null && report) report(unseen, () => save(commit));
    else save(commit);
  }, [show]);

  // Beim Verschwinden (Reiter gewechselt, Seite geschlossen) wird gespeichert.
  useEffect(() => () => flush(), [flush]);

  const change = (next: string) => {
    show(draftTyped(field.current, next));
    if (idleMs !== undefined) {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(flush, idleMs);
    }
  };

  const blur = () => {
    flush();
    onDone?.();
  };

  const key = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && e.currentTarget.closest('[role="dialog"]')) {
      // Im Seitenfenster schließt Escape das Fenster: vorher speichern (Verlassen speichert), nie Geschriebenes verlieren.
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      show(draftReset(field.current));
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
    onBlur: blur,
    onKeyDown: key,
    spellCheck: multiline === true,
    autoFocus,
  };
  const room = multiline ? textRoom(draft) : 'ok';
  return multiline ? (
    <>
      <textarea {...common} ref={input} onChange={(e) => change(e.target.value)} rows={textRows(draft)} />
      {room !== 'ok' && (
        <span className="cs-hint" role="status">
          {room === 'over' ? 'Zu lang für den Tisch: Dieser Text bleibt nur auf diesem Gerät. Kürze ihn oder teile ihn auf mehrere Felder auf.' : 'Dieser Text ist fast so lang, wie der Tisch annimmt.'}
        </span>
      )}
    </>
  ) : (
    <input {...common} type="text" inputMode={inputMode} enterKeyHint="done" autoComplete="off" onChange={(e) => change(e.target.value)} />
  );
}

/** Höhe eines mehrzeiligen Feldes: so hoch wie der Text (grob 40 Zeichen je Zeile auf dem Handy), 2 bis 10 Zeilen. */
function textRows(text: string): number {
  const lines = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 40)), 0);
  return Math.min(10, Math.max(2, lines + 1));
}
