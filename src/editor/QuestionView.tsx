import type { Editor } from '@tiptap/core';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { filterQuestions, getQuestion, questionTitle, placeCount, usesText } from '../domain/questions';
import { useApp, useWorkspace } from '../ui/context';
import { QuestionCard, QuestionIcon } from '../ui/QuestionCard';
import { addQuestion } from '../ui/questionOps';

export interface QuestionOptions {
  /** Die Seite, deren Text den Baustein enthält (für die Zeile in der Mitschrift). */
  pageId: string | null;
}

/** Wird beim Einfügen über „/“ gesetzt: die Auswahl des eben eingefügten Bausteins bekommt den Fokus. */
let focusNextPicker = false;
export const requestPickerFocus = (): void => {
  focusNextPicker = true;
};

/** Schreibmarke in den Text neben dem Baustein an `pos` setzen (davor oder dahinter); fehlt dort ein Absatz, kommt einer. */
function caretBeside(editor: Editor, pos: number, side: 'before' | 'after'): void {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  if (side === 'before') {
    const prev = editor.state.doc.resolve(pos).nodeBefore;
    if (prev?.isTextblock) editor.chain().focus().setTextSelection(pos - 1).run();
    else editor.chain().focus().insertContentAt(pos, { type: 'paragraph' }).setTextSelection(pos + 1).run();
    return;
  }
  const end = pos + node.nodeSize;
  const next = editor.state.doc.resolve(end).nodeAfter;
  if (next?.isTextblock) editor.chain().focus().setTextSelection(end + 1).run();
  else editor.chain().focus().insertContentAt(end, { type: 'paragraph' }).setTextSelection(end + 1).run();
}

/** Baustein entfernen und die Schreibmarke an seine Stelle setzen. */
function removeAndReturn(editor: Editor, pos: number): void {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
  const next = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size)).nodeAfter;
  if (next?.isTextblock) editor.chain().focus().setTextSelection(pos + 1).run();
  else editor.chain().focus().insertContentAt(pos, { type: 'paragraph' }).setTextSelection(pos + 1).run();
}

/** Frage im Text: zeigt und ändert den gemeinsamen Eintrag. Ohne Eintrag: Auswahl oder Hinweis, nie nichts. */
export function QuestionView({ node, editor, getPos, extension, deleteNode, updateAttributes, selected }: NodeViewProps) {
  const raw = node.attrs['questionId'];
  const id = typeof raw === 'string' && raw !== '' ? raw : null;
  const rawDraft = node.attrs['draft'];
  const draft = typeof rawDraft === 'string' ? rawDraft : '';
  const { pageId } = extension.options as QuestionOptions;
  const pos = () => {
    const p = getPos();
    return typeof p === 'number' ? p : null;
  };
  const leave = (side: 'before' | 'after') => {
    const p = pos();
    if (p !== null) caretBeside(editor, p, side);
  };
  const remove = () => {
    const p = pos();
    if (p !== null) removeAndReturn(editor, p);
    else deleteNode();
  };
  return (
    <NodeViewWrapper className={`question-node${selected ? ' selected' : ''}`}>
      <span className="question-icon" contentEditable={false} data-drag-handle="" title="Frage">
        <QuestionIcon size={16} strokeWidth={1.75} />
      </span>
      <div className="question-body" contentEditable={false}>
        {id === null ? (
          <QuestionPicker
            draft={draft}
            onDraft={(text) => updateAttributes({ draft: text })}
            onPick={(qid) => {
              updateAttributes({ questionId: qid, draft: '' });
              // Danach geht es im Text weiter, gleich hinter der Frage.
              leave('after');
            }}
            onLeave={leave}
            onRemove={remove}
          />
        ) : (
          <QuestionAt id={id} pageId={pageId} onRemove={remove} />
        )}
      </div>
    </NodeViewWrapper>
  );
}

function QuestionAt({ id, pageId, onRemove }: { id: string; pageId: string | null; onRemove: () => void }) {
  const ws = useWorkspace();
  const question = getQuestion(ws.story, id);
  if (!question) {
    return (
      <div className="question-missing">
        <span>Diese Frage gibt es nicht mehr.</span>
        <button type="button" className="ghost-btn" onClick={onRemove}>
          Aus dem Text nehmen
        </button>
      </div>
    );
  }
  return <QuestionCard question={question} uses={ws.questionUses(id)} pageId={pageId} />;
}

/**
 * Neue Frage tippen (Enter legt sie an) oder eine vorhandene wählen. Der angefangene Text steht sofort im Baustein
 * selbst und wird mit dem Text gesichert – er geht beim Wegklicken, Seitenwechsel oder Schließen nicht verloren.
 * Esc führt zurück in den Text (ein leerer Baustein geht dabei weg); Pfeil hoch/runter am Rand der Liste ebenso.
 */
function QuestionPicker({
  draft,
  onDraft,
  onPick,
  onLeave,
  onRemove,
}: {
  draft: string;
  onDraft: (text: string) => void;
  onPick: (id: string) => void;
  onLeave: (side: 'before' | 'after') => void;
  onRemove: () => void;
}) {
  const app = useApp();
  const ws = useWorkspace();
  const [query, setQuery] = useState(draft);
  /** -1 = „neue Frage anlegen“, sonst Stelle in der Liste. */
  const [index, setIndex] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const found = filterQuestions(ws.story, query).slice(0, 8);

  useEffect(() => {
    if (!focusNextPicker) return;
    focusNextPicker = false;
    input.current?.focus();
  }, []);
  // Ändert sich der Entwurf im Text von außen (Rückgängig), folgt das Feld.
  useEffect(() => {
    if (draft !== query && document.activeElement !== input.current) setQuery(draft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const create = () => {
    const qid = addQuestion(app, query);
    if (qid) onPick(qid);
  };

  return (
    <div className="question-picker">
      <input
        ref={input}
        className="question-picker-input"
        value={query}
        placeholder="Neue Frage eingeben – Enter legt sie an, Esc zurück in den Text"
        spellCheck
        lang="de"
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(-1);
          onDraft(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (index >= found.length - 1) onLeave('after');
            else setIndex(index + 1);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (index <= -1) onLeave('before');
            else setIndex(index - 1);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const chosen = index >= 0 ? found[index] : undefined;
            if (chosen) onPick(chosen.id);
            else create();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            // Ein leerer Baustein geht; ein angefangener bleibt mit seinem Text stehen.
            if (query.trim() === '') onRemove();
            else onLeave('after');
          }
        }}
      />
      {found.length > 0 && (
        <div className="question-picker-list">
          <div className="question-picker-head">Vorhandene Fragen</div>
          {found.map((q, i) => (
            <button
              key={q.id}
              type="button"
              className={`question-picker-item${i === index ? ' active' : ''}`}
              onMouseEnter={() => setIndex(i)}
              onClick={() => onPick(q.id)}
            >
              <span className="question-picker-text">{questionTitle(q)}</span>
              <span className="muted">{usesText(placeCount(ws.questionUses(q.id)))}</span>
            </button>
          ))}
        </div>
      )}
      <div className="question-picker-foot">
        <button type="button" className="ghost-btn" disabled={query.trim() === ''} onClick={create}>
          <Plus size={13} /> Als neue Frage anlegen
        </button>
        <span className="question-spacer" />
        <button type="button" className="ghost-btn" onClick={onRemove}>
          Entfernen
        </button>
      </div>
    </div>
  );
}
