/** Questboard der Gruppe: „Neue Quest“ (Titel genügt), Liste nach Stand, Antippen zeigt Stand, Schritte und Einzelheiten. */
import './css';
import { Pin, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { addStep, editQuest, editStep, GP, newQuest, QUEST_STATES, removeQuest, removeStep, type GroupQuest, type QuestStep } from '../domain/group';
import { RemoveButton } from '../sheet/Inventory';
import { Panel } from '../sheet/parts/Panel';
import { SheetInput } from '../sheet/SheetInput';
import { questLine, whenText } from './format';
import { PinButton } from './GroupNotes';
import { QuickAdd, TextNote, useGroupActions, type GroupActions } from './parts';
import type { GroupProps } from './types';

export function GroupQuests(p: GroupProps & { active?: boolean }) {
  const { view, readOnly = false, active = true } = p;
  const [open, setOpen] = useState<string | null>(null);
  const a = useGroupActions(p, !active || open !== null);
  // Anderer Bereich: das Fenster ist zu und geht beim Zurückkommen nicht von selbst wieder auf.
  useEffect(() => {
    if (active) return;
    setOpen(null);
  }, [active]);
  const list = (quests: readonly GroupQuest[]) => (
    <ul className="cs-plain gr-list">
      {quests.map((q) => (
        <li key={q.id}>
          <button type="button" className="gr-row" onClick={() => setOpen(q.id)}>
            <span className="gr-row-main">
              <span className="gr-row-title">
                {q.pinned && <Pin className="gr-pin" size={13} aria-label="Angeheftet" />}
                {q.label}
              </span>
              <span className="gr-row-sub">{questLine(q) || (readOnly || q.steps.length ? '' : 'Antippen für Schritte und Einzelheiten')}</span>
            </span>
            {q.steps.length > 0 && (
              <span className="gr-row-end">
                {q.doneSteps} von {q.steps.length}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="gr-part">
      {!readOnly && <QuickAdd draft="quest" placeholder="Neue Quest" onAdd={(title) => a.commit(() => newQuest(p.newId(), title, a.booker()))} />}
      {view.quests.length === 0 && <p className="gr-empty">Noch keine Quests. {readOnly ? '' : 'Gib oben einen Titel ein – Schritte, Auftraggeber und Belohnung kommen dazu, wann ihr wollt.'}</p>}
      {view.questGroups.map((g) =>
        g.state === 'done' || g.state === 'failed' ? (
          <details key={g.state} className="gr-fold">
            <summary>
              {g.label} ({g.quests.length})
            </summary>
            {list(g.quests)}
          </details>
        ) : (
          <section key={g.state} aria-label={g.label}>
            <h3 className="cs-h">{g.label}</h3>
            {list(g.quests)}
          </section>
        ),
      )}
      {open !== null && active && <QuestPanel p={p} a={a} quest={view.quests.find((q) => q.id === open) ?? null} onClose={() => setOpen(null)} />}
      {a.toast}
    </div>
  );
}

function QuestPanel({ p, a, quest, onClose }: { p: GroupProps; a: GroupActions; quest: GroupQuest | null; onClose: () => void }) {
  if (!quest) {
    return (
      <Panel title="Quest" onClose={onClose}>
        <p className="cs-muted">Diese Quest hat jemand entfernt.</p>
      </Panel>
    );
  }
  const { id } = quest;
  const ro = p.readOnly ?? false;
  return (
    <Panel title="Quest" sub={[quest.by && `angelegt von ${quest.by}`, whenText(quest.at, Date.now())].filter(Boolean).join(' · ')} onClose={onClose}>
      <div className="gr-form gr-tall">
        <SheetInput className="cs-field gr-title" value={quest.title} label="Titel" placeholder="Titel" readOnly={ro} accept={(t) => t.trim() !== ''} onCommit={(title) => a.commit(() => editQuest(id, { title }))} />
        <div className="cs-seg gr-states" role="group" aria-label="Stand">
          {QUEST_STATES.map((s) => (
            <button key={s.key} type="button" className={`cs-seg-btn${quest.state === s.key ? ' cs-on' : ''}`} aria-pressed={quest.state === s.key} disabled={ro} onClick={() => a.commit(() => editQuest(id, { state: s.key }))}>
              {s.label}
            </button>
          ))}
        </div>

        <h3 className="cs-h">Schritte</h3>
        {quest.steps.length > 0 && (
          <ul className="cs-plain gr-steps">
            {quest.steps.map((s) => (
              <Step key={s.id} quest={id} step={s} readOnly={ro} a={a} />
            ))}
          </ul>
        )}
        {ro ? quest.steps.length === 0 && <p className="cs-muted cs-empty">Keine Schritte.</p> : <QuickAdd draft={`schritt.${id}`} placeholder="Nächster Schritt" stay onAdd={(text) => a.commit(() => addStep(id, p.newId(), text, a.booker()))} />}

        <TextNote note={p.textNote} path={GP.quest(id, 'text')} />
        <label className="cs-inv-form-col">
          <span>Worum geht es?</span>
          <SheetInput className="cs-field gr-text gr-text-short" value={quest.text} label="Worum geht es?" placeholder="Was wisst ihr darüber?" multiline readOnly={ro} idleMs={1000} onCommit={(text) => a.commit(() => editQuest(id, { text }))} />
        </label>
        <Line label="Auftraggeber" value={quest.giver} placeholder="Von wem?" readOnly={ro} onCommit={(giver) => a.commit(() => editQuest(id, { giver }))} />
        <Line label="Ort" value={quest.place} placeholder="Wohin?" readOnly={ro} onCommit={(place) => a.commit(() => editQuest(id, { place }))} />
        <Line label="Belohnung" value={quest.reward} placeholder="Was gibt es dafür?" readOnly={ro} onCommit={(reward) => a.commit(() => editQuest(id, { reward }))} />

        {!ro && (
          <div className="gr-end">
            <PinButton on={quest.pinned} onToggle={() => a.commit(() => editQuest(id, { pinned: !quest.pinned }))} />
            <RemoveButton
              label="Quest entfernen"
              onRemove={() => {
                onClose();
                a.act((g) => removeQuest(g, id), `Quest „${quest.label}“ entfernt`);
              }}
            />
          </div>
        )}
      </div>
    </Panel>
  );
}

/** Zeile „Beschriftung · Feld“. */
export function Line({ label, value, placeholder, readOnly, onCommit }: { label: string; value: string; placeholder: string; readOnly: boolean; onCommit: (v: string) => void }) {
  return (
    <label className="cs-inv-form-row">
      <span>{label}</span>
      <SheetInput className="cs-field" value={value} label={label} placeholder={placeholder} readOnly={readOnly} idleMs={1500} onCommit={onCommit} />
    </label>
  );
}

/** Ein Schritt: Kästchen hakt ab, Antippen des Textes ändert ihn. */
function Step({ quest, step, readOnly, a }: { quest: string; step: QuestStep; readOnly: boolean; a: GroupActions }) {
  const [editing, setEditing] = useState(false);
  return (
    <li className={`gr-step${step.done ? ' gr-done' : ''}`}>
      <button type="button" className={`cs-check${step.done ? ' cs-on' : ''}`} aria-pressed={step.done} aria-label={`${step.text}: erledigt`} disabled={readOnly} onClick={() => a.commit(() => editStep(quest, step.id, { done: !step.done }))} />
      {editing && !readOnly ? (
        <SheetInput className="cs-field" value={step.text} label="Schritt" autoFocus accept={(t) => t.trim() !== ''} onCommit={(text) => a.commit(() => editStep(quest, step.id, { text }))} onDone={() => setEditing(false)} />
      ) : (
        <button type="button" className="cs-link gr-step-text" disabled={readOnly} onClick={() => setEditing(true)}>
          {step.text}
        </button>
      )}
      {!readOnly && (
        <button type="button" className="cs-icon gr-step-x" aria-label={`Schritt „${step.text}“ entfernen`} onClick={() => a.act((g) => removeStep(g, quest, step.id), 'Schritt entfernt')}>
          <X size={15} aria-hidden />
        </button>
      )}
    </li>
  );
}
