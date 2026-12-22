/** Notizen der Gruppe: ein Feld für den Titel, darunter die Liste; Antippen öffnet das Schreibfeld. Alles speichert sich selbst. */
import './css';
import { Pin } from 'lucide-react';
import { useEffect, useState } from 'react';
import { editNote, GP, newNote, removeNote, type GroupNote } from '../domain/group';
import { RemoveButton } from '../sheet/Inventory';
import { Panel } from '../sheet/parts/Panel';
import { SheetInput } from '../sheet/SheetInput';
import { noteLine, whenText } from './format';
import { QuickAdd, TextNote, useGroupActions, type GroupActions } from './parts';
import type { GroupProps } from './types';

export function GroupNotes(p: GroupProps & { active?: boolean }) {
  const { view, readOnly = false, active = true } = p;
  const [open, setOpen] = useState<string | null>(null);
  const a = useGroupActions(p, !active || open !== null);
  // Anderer Bereich: das Fenster ist zu und geht beim Zurückkommen nicht von selbst wieder auf.
  useEffect(() => {
    if (active) return;
    setOpen(null);
  }, [active]);
  const now = Date.now();
  return (
    <div className="gr-part">
      {!readOnly && <QuickAdd draft="notiz" placeholder="Neue Notiz" onAdd={(title) => a.commit(() => newNote(p.newId(), a.booker(), { title }))} />}
      {view.notes.length === 0 && <p className="gr-empty">Noch keine Notizen. {readOnly ? '' : 'Tippe oben ein, was ihr euch merken wollt – einen Namen, eine Spur, ein Gerücht. Alle am Tisch sehen es und können weiterschreiben.'}</p>}
      <ul className="cs-plain gr-list">
        {view.notes.map((n) => (
          <li key={n.id}>
            <button type="button" className="gr-row" onClick={() => setOpen(n.id)}>
              <span className="gr-row-main">
                <span className="gr-row-title">
                  {n.pinned && <Pin className="gr-pin" size={13} aria-label="Angeheftet" />}
                  {n.label}
                </span>
                <span className="gr-row-sub">{noteLine(n) || (readOnly ? '' : 'Antippen und weiterschreiben')}</span>
              </span>
              <span className="gr-row-end">{whenText(n.at, now)}</span>
            </button>
          </li>
        ))}
      </ul>
      {open !== null && active && <NotePanel p={p} a={a} note={view.notes.find((n) => n.id === open) ?? null} onClose={() => setOpen(null)} />}
      {a.toast}
    </div>
  );
}

function NotePanel({ p, a, note, onClose }: { p: GroupProps; a: GroupActions; note: GroupNote | null; onClose: () => void }) {
  if (!note) {
    return (
      <Panel title="Notiz" onClose={onClose}>
        <p className="cs-muted">Diese Notiz hat jemand entfernt.</p>
      </Panel>
    );
  }
  const { id } = note;
  const ro = p.readOnly ?? false;
  return (
    <Panel title="Notiz" sub={[note.by && `angelegt von ${note.by}`, whenText(note.at, Date.now())].filter(Boolean).join(' · ')} onClose={onClose}>
      <div className="gr-form gr-tall">
        <TextNote note={p.textNote} path={GP.note(id, 'text')} />
        <SheetInput className="cs-field gr-title" value={note.title} label="Titel" placeholder="Titel" readOnly={ro} idleMs={1500} onCommit={(title) => a.commit(() => editNote(id, { title }))} />
        <SheetInput className="cs-field gr-text" value={note.text} label="Text der Notiz" placeholder="Hier schreiben …" multiline readOnly={ro} idleMs={1000} autoFocus={!ro && note.text === ''} onCommit={(text) => a.commit(() => editNote(id, { text }))} />
        {!ro && (
          <div className="gr-end">
            <PinButton on={note.pinned} onToggle={() => a.commit(() => editNote(id, { pinned: !note.pinned }))} />
            <RemoveButton
              label="Notiz entfernen"
              onRemove={() => {
                onClose();
                a.act((g) => removeNote(g, id), `Notiz „${note.label}“ entfernt`);
              }}
            />
          </div>
        )}
      </div>
    </Panel>
  );
}

export function PinButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`cs-btn gr-pin-btn${on ? ' cs-on' : ''}`} aria-pressed={on} onClick={onToggle}>
      <Pin size={15} aria-hidden /> {on ? 'Angeheftet' : 'Oben anheften'}
    </button>
  );
}
