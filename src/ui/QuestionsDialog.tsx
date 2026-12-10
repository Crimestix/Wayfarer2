import { Plus } from 'lucide-react';
import { useState } from 'react';
import { deletionCheck, deletionText, getQuestion } from '../domain/questions';
import { useApp, useWorkspace } from './context';
import { Dialog } from './Menu';
import { QuestionCard } from './QuestionCard';
import { addQuestion, deleteQuestion } from './questionOps';

/** Alle Fragen der Geschichte: anlegen, beantworten, Notiz, wo sie stehen; löschen nur hier. */
export function QuestionsDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const [draft, setDraft] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const asking = getQuestion(ws.story, confirm);
  // Auch Stellen auf Seiten im Papierkorb zählen: Kommt die Seite zurück, soll die Frage noch da sein.
  const askingText = asking ? deletionText(deletionCheck(ws.all(), asking.id)) : null;

  const create = () => {
    if (addQuestion(app, draft)) setDraft('');
  };
  const remove = (id: string) => {
    if (deletionText(deletionCheck(ws.all(), id)) === null) deleteQuestion(app, id);
    else setConfirm(id);
  };

  return (
    <Dialog title="Fragen" onClose={onClose} width={640}>
      <div className="questions-new">
        <input
          className="input"
          value={draft}
          placeholder="Neue Frage – Enter legt sie an"
          spellCheck
          lang="de"
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              create();
            }
          }}
        />
        <button type="button" className="btn" disabled={draft.trim() === ''} onClick={create}>
          <Plus size={14} /> Anlegen
        </button>
      </div>
      {ws.story.questions.length === 0 && (
        <p className="questions-empty">Noch keine Fragen. Im Text legt „/Frage“ eine an – sie kann dann an vielen Stellen stehen.</p>
      )}
      <div className="questions-list">
        {ws.story.questions.map((q) => {
          const uses = ws.questionUses(q.id);
          return (
            <div key={q.id} className="questions-item">
              <QuestionCard question={q} uses={uses} pageId={null} showOpen onDelete={() => remove(q.id)} onOpenPage={onClose} />
              {asking?.id === q.id && (
                <div className="questions-confirm">
                  <p className="dialog-text">{askingText}</p>
                  <div className="dialog-actions">
                    <button type="button" className="btn" onClick={() => setConfirm(null)}>Behalten</button>
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => {
                        setConfirm(null);
                        deleteQuestion(app, q.id);
                      }}
                    >
                      Löschen
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
