import { CircleQuestionMark, CornerDownRight, Trash } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { displayTitle } from '../domain/pages';
import { ANSWERS, toggledAnswer, placeCount, usesText, type Question, type QuestionUse } from '../domain/questions';
import { registerFlusher } from '../editor/flush';
import { useApp, type Point } from './context';
import { PageIcon } from './icons';
import { Menu } from './Menu';
import { changeAnswer, changeQuestionNote, changeQuestionText } from './questionOps';
import { storyIcon } from '../domain/story';

/**
 * Entwurf eines Textfelds, das einen gemeinsamen Eintrag ändert: übernommen wird kurz nach dem Tippen, beim
 * Verlassen und vor jedem Seitenwechsel. Ändert jemand anderes den Eintrag, folgt das Feld, solange hier nichts
 * Ungespeichertes steht.
 */
function useDraft(value: string, commit: (v: string) => void): [string, (v: string) => void, () => void] {
  const [draft, setDraftState] = useState(value);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const v = pending.current;
    if (v === null) return;
    pending.current = null;
    commitRef.current(v);
  };
  const setDraft = (v: string) => {
    setDraftState(v);
    pending.current = v;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 400);
  };
  useEffect(() => {
    if (pending.current === null) setDraftState(value);
  }, [value]);
  useEffect(() => {
    const off = registerFlusher(flush);
    return () => {
      flush();
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [draft, setDraft, flush];
}

/** Textfeld, das mit seinem Inhalt in die Höhe wächst. */
function GrowingText(props: { value: string; onChange: (v: string) => void; onBlur: () => void; placeholder: string; className: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      className={props.className}
      value={props.value}
      placeholder={props.placeholder}
      spellCheck
      lang="de"
      autoFocus={props.autoFocus}
      onChange={(e) => props.onChange(e.target.value)}
      onBlur={props.onBlur}
    />
  );
}

/**
 * Eine Frage: Text, Antwort (Ja / Nein / Anders, noch einmal = wieder offen), „Was folgt daraus?“ und wo sie steht.
 * Dieselbe Ansicht im Text und in der Übersicht – alle Stellen ändern denselben Eintrag.
 * `pageId`: die Seite, auf der geantwortet wird (für die Zeile in der Mitschrift).
 */
export function QuestionCard({
  question,
  uses,
  pageId,
  showOpen = false,
  onDelete,
  onOpenPage,
}: {
  question: Question;
  uses: QuestionUse[];
  pageId: string | null;
  /** „Offen“ als eigene Schaltfläche zeigen (in der Übersicht). */
  showOpen?: boolean;
  onDelete?: () => void;
  /** Nach dem Öffnen einer Seite aus der Liste der Stellen (die Übersicht schließt sich dann). */
  onOpenPage?: () => void;
}) {
  const app = useApp();
  const [text, setText, flushText] = useDraft(question.text, (v) => changeQuestionText(app, question.id, v));
  const [note, setNoteDraft, flushNote] = useDraft(question.note, (v) => changeQuestionNote(app, question.id, v));
  const [noteOpen, setNoteOpen] = useState(question.note.trim() !== '');
  const [usesAt, setUsesAt] = useState<Point | null>(null);
  const count = placeCount(uses);
  const answers = showOpen ? ANSWERS : ANSWERS.filter((a) => a.answer !== 'open');

  return (
    <div className={`question-card answer-${question.answer}`}>
      <div className="question-main">
        <GrowingText className="question-text" value={text} onChange={setText} onBlur={flushText} placeholder="Frage ohne Text" />
        <div className="question-answers" role="group" aria-label="Antwort">
          {answers.map((a) => (
            <button
              key={a.answer}
              type="button"
              className={`question-answer${question.answer === a.answer ? ' on' : ''}`}
              aria-pressed={question.answer === a.answer}
              title={question.answer === a.answer && a.answer !== 'open' ? 'Noch einmal klicken: wieder offen' : undefined}
              onClick={() => changeAnswer(app, question.id, showOpen ? a.answer : toggledAnswer(question.answer, a.answer), pageId)}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
      <div className="question-foot">
        <button type="button" className={`question-link${noteOpen ? ' open' : ''}`} onClick={() => setNoteOpen(!noteOpen)} title={noteOpen ? 'Notiz zuklappen' : 'Notiz zeigen'}>
          <CornerDownRight size={13} /> {note.trim() && !noteOpen ? note.trim().split('\n')[0] : 'Was folgt daraus?'}
        </button>
        <span className="question-spacer" />
        <button
          type="button"
          className="question-link"
          disabled={count === 0}
          title={count > 0 ? 'Wo die Frage steht' : undefined}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setUsesAt({ x: r.left, y: r.bottom + 4 });
          }}
        >
          {usesText(count)}
        </button>
        {onDelete && (
          <button type="button" className="icon-btn question-delete" title="Frage löschen" onClick={onDelete}>
            <Trash size={13} />
          </button>
        )}
      </div>
      {noteOpen && <GrowingText className="question-note" value={note} onChange={setNoteDraft} onBlur={flushNote} placeholder="Was folgt daraus?" autoFocus={question.note === ''} />}
      {usesAt && (
        <Menu
          at={usesAt}
          onClose={() => setUsesAt(null)}
          entries={uses.map((u) => {
            const tab = u.tabId === null ? null : u.page.tabs.find((t) => t.id === u.tabId);
            return {
              label: `${displayTitle(u.page)}${tab ? ` › ${tab.name}` : ''}${u.count > 1 ? ` (${u.count}×)` : ''}`,
              icon: <PageIcon name={storyIcon(u.page)} size={14} />,
              onSelect: () => {
                onOpenPage?.();
                app.openPage(u.page.id, { tabId: u.tabId });
              },
            };
          })}
        />
      )}
    </div>
  );
}

/** Kleines Fragezeichen-Symbol der Fragen. */
export const QuestionIcon = CircleQuestionMark;
