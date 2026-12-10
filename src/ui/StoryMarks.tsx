import { Check, CircleDot, Split, X } from 'lucide-react';
import { BRANCHING_CHOICES, PLAY_STATES, playStateLabel } from '../domain/story';
import type { Page, PlayState } from '../domain/types';
import type { AppApi } from './context';
import type { MenuEntry } from './Menu';
import { changeBranching, changePlayState } from './storyOps';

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
