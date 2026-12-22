/**
 * Ein Text wurde verdrängt (zwei Geräte ohne Netz, Spielleiter) – der eigene oder der andere: Bescheid geben und ihn auf Wunsch wieder
 * anhängen. Bleibt stehen, bis der Spieler entschieden hat – auch über das Neuladen hinweg.
 */
import { useState } from 'react';
import type { TextConflict as Conflict } from '../../src/domain/charTexts';

export function TextConflict({ conflict, label, onResolve }: { conflict: Conflict; label: string; onResolve: (append: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="notice notice-text" role="status">
      <span>
        {conflict.other
          ? `„${label}“ wurde inzwischen auch an anderer Stelle geschrieben. Dein Text ist neuer und hat den anderen ersetzt.`
          : `„${label}“ wurde an anderer Stelle weitergeschrieben. Dein Text steht deshalb nicht mehr dort.`}
        {open && <span className="notice-mine">{conflict.mine}</span>}
      </span>
      <span className="notice-acts">
        <button type="button" className="text-btn" onClick={() => onResolve(true)}>
          {conflict.other ? 'Anderen Text anhängen' : 'Meinen Text anhängen'}
        </button>
        <button type="button" className="text-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Verbergen' : 'Ansehen'}
        </button>
        <button type="button" className="text-btn" onClick={() => onResolve(false)}>
          Verwerfen
        </button>
      </span>
    </div>
  );
}
