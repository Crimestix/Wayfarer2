import { Check, CircleDot, Split, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { registerFlusher } from '../editor/flush';
import { DEFAULT_KIND_NAMES } from '../domain/questions';
import { BRANCHING_CHOICES, KIND_ICONS, kindName, PLAY_STATES, playStateLabel, STORY_KINDS, storyKindOf, suggestedChildKind } from '../domain/story';
import { DEFAULT_ICON, type Page, type PlayState, type StoryKind } from '../domain/types';
import { useApp, useWorkspace, type AppApi, type NewPageRequest, type Point } from './context';
import { PageIcon } from './icons';
import { Dialog, type MenuEntry } from './Menu';
import { changeBranching, changePlayState, changeStoryKind, renameStoryKind } from './storyOps';

/** Kleines Zeichen für einen gesetzten Spielstand; ohne Stand nichts. */
export function PlayMark({ state, size = 12 }: { state: PlayState | null; size?: number }) {
  if (state === null) return null;
  const label = playStateLabel(state);
  const icon = state === 'played' ? <Check size={size} /> : state === 'skipped' ? <X size={size} /> : <CircleDot size={size} />;
  return (
    <span className={`play-mark play-${state}`} title={label} aria-label={label}>
      {icon}
    </span>
  );
}

/** Zeichen vor einer Unterseite, deren Elternseite die Unterseiten zur freien Wahl stellt. */
export function ForkMark() {
  return (
    <span className="fork-mark" title="Zur freien Wahl" aria-label="Zur freien Wahl">
      <Split size={12} />
    </span>
  );
}

/** Menüeinträge „Spielstand“ und – bei Seiten mit Unterseiten – die Wahl der Reihenfolge. */
export function storyMenuEntries(app: AppApi, page: Page, hasChildren: boolean): MenuEntry[] {
  const entries: MenuEntry[] = [
    { heading: 'Spielstand' },
    ...PLAY_STATES.map((s) => ({ label: s.label, checked: page.playState === s.state, onSelect: () => changePlayState(app, page.id, s.state) })),
  ];
  if (hasChildren) {
    entries.push(
      'separator',
      ...BRANCHING_CHOICES.map((c) => ({ label: c.label, checked: page.branching === c.branching, onSelect: () => changeBranching(app, page.id, c.branching) })),
    );
  }
  return entries;
}

/**
 * Einträge zum Anlegen in der Geschichte: je angebotene Art „<Name> anlegen“ (die natürlichste zuerst), zuletzt
 * „Seite ohne Art“. `parent`: die Elternseite; null = oberste Ebene der Geschichte.
 */
export function newStoryEntries(app: AppApi, parent: Page | null, at: Point, extra: Partial<NewPageRequest> = {}): MenuEntry[] {
  const names = app.ws.story.kindNames;
  const make = (storyKind: StoryKind | null) => app.requestNewPage({ ...extra, parentId: parent?.id ?? null, section: 'story', at, storyKind });
  return [
    ...suggestedChildKind(parent ? storyKindOf(parent) : null).map((k) => ({
      label: `${kindName(names, k)} anlegen`,
      icon: <PageIcon name={KIND_ICONS[k]} size={15} />,
      onSelect: () => make(k),
    })),
    { label: 'Seite ohne Art', icon: <PageIcon name={DEFAULT_ICON} size={15} />, onSelect: () => make(null) },
  ];
}

/** Art einer Seite der Geschichte wählen: Akt, Kapitel, Szene oder keine – die gewählte angehakt. */
export function kindChoiceEntries(app: AppApi, page: Page): MenuEntry[] {
  const names = app.ws.story.kindNames;
  return [
    { heading: 'Art' },
    ...STORY_KINDS.map((k) => ({
      label: kindName(names, k),
      icon: <PageIcon name={KIND_ICONS[k]} size={15} />,
      checked: page.storyKind === k,
      onSelect: () => changeStoryKind(app, page.id, k),
    })),
    { label: 'Keine Art', checked: page.storyKind === null, onSelect: () => changeStoryKind(app, page.id, null) },
    'separator',
    { label: 'Namen der Arten …', onSelect: () => app.openStoryKindNames() },
  ];
}

/** Namen der Arten ändern; jede Eingabe gilt sofort. Leer heißt: wieder die Vorgabe. */
export function StoryKindNamesDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  return (
    <Dialog title="Namen der Arten" onClose={onClose} width={420}>
      <p className="dialog-text">So heißen die Arten im Baum, in den Menüs und auf den Seiten. Ein leeres Feld nimmt wieder den ursprünglichen Namen.</p>
      <div className="kind-names">
        {STORY_KINDS.map((k) => (
          <label key={k} className="kind-names-row">
            <PageIcon name={KIND_ICONS[k]} size={15} />
            <input
              className="input"
              value={ws.story.kindNames[k]}
              placeholder={DEFAULT_KIND_NAMES[k]}
              spellCheck={false}
              aria-label={`Name für ${DEFAULT_KIND_NAMES[k]}`}
              onChange={(e) => renameStoryKind(app, k, e.target.value)}
            />
          </label>
        ))}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn primary" onClick={onClose}>Fertig</button>
      </div>
    </Dialog>
  );
}

/**
 * Titel einer neuen Unterseite, gleich im „Inhalt“ oder in der Gliederung getippt. Enter legt sie an und bleibt für die nächste bereit;
 * Esc oder ein leeres Feld beim Verlassen legt nichts an. Verlassen mit Text legt die Seite an – nichts geht verloren.
 */
export function NewChildInput({ placeholder, onCreate, onDone }: { placeholder: string; onCreate: (title: string) => void; onDone: () => void }) {
  const [value, setValue] = useState('');
  const finished = useRef(false);
  // Der getippte Titel auch außerhalb von React: beim Schließen des Fensters (oder vor einem Seitenwechsel) legt
  // `flushEditors()` die Seite noch an. Vor dem Anlegen geleert, damit ein erneutes Übernehmen nichts doppelt anlegt.
  const pending = useRef('');
  const onCreateRef = useRef(onCreate);
  onCreateRef.current = onCreate;
  const commit = () => {
    const title = pending.current.trim();
    pending.current = '';
    setValue('');
    if (title !== '') onCreateRef.current(title);
    return title !== '';
  };
  useEffect(() => {
    const off = registerFlusher(() => {
      commit();
    });
    return () => {
      off();
      commit();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <input
      autoFocus
      className="input small story-contents-new"
      value={value}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(e) => {
        pending.current = e.target.value;
        setValue(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finished.current = true;
          // Esc nach Getipptem: lieber anlegen als verwerfen.
          commit();
          onDone();
        }
      }}
      onBlur={() => {
        if (finished.current) return;
        finished.current = true;
        commit();
        onDone();
      }}
    />
  );
}
