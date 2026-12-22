/**
 * Reiter Notizen: zuerst das freie Feld (`notes`), darunter Organisationen, Verbündete, Feinde (`st/note-*`) und die
 * Vorgeschichte (`st/backstory`).
 */
import './Notes.css';
import { notesChanges, STORY_TEXTS, textChanges } from '../../domain/sheet';
import { NOTE_KINDS, noteChanges, PLAY } from '../../domain/sheetPlay';
import type { PartProps } from '../parts/types';
import { SheetInput } from '../SheetInput';
import { entryText } from './Background';

export function Notes({ s }: PartProps) {
  const backstory = STORY_TEXTS.find((t) => t.key === 'backstory')!;
  const story = s.m.texts.backstory ?? '';
  return (
    <>
      <h3 className="cs-h">Notizen</h3>
      <SheetInput className="cs-field cs-nt-text cs-nt-long" value={s.m.view.notes} label="Notizen" placeholder="Eigene Notizen" multiline readOnly={s.readOnly} idleMs={1000} onCommit={(raw) => s.commit(notesChanges(raw))} />
      {NOTE_KINDS.map((k) => {
        const value = entryText(s, PLAY.note(k.key));
        return (
          <div key={k.key}>
            <h3 className="cs-h">{k.label}</h3>
            <SheetInput
              className="cs-field cs-nt-text"
              value={value}
              label={k.label}
              placeholder={k.placeholder}
              multiline
              readOnly={s.readOnly}
              idleMs={1000}
              onCommit={(raw) => {
                if (value !== raw) s.commit(noteChanges(k.key, raw));
              }}
            />
          </div>
        );
      })}
      <h3 className="cs-h">{backstory.label}</h3>
      <SheetInput
        className="cs-field cs-nt-text cs-nt-long"
        value={story}
        label={backstory.label}
        placeholder={backstory.placeholder}
        multiline
        readOnly={s.readOnly}
        idleMs={1000}
        onCommit={(raw) => {
          if (story !== raw) s.commit(textChanges('backstory', raw));
        }}
      />
    </>
  );
}
