/**
 * „Vorhandene Szene hierher legen“: eine Seite der Geschichte suchen und an diesen Pin legen. Szenen stehen zuerst, der
 * Spielstand und ein bisheriger Ort stehen dabei. Gerechnet wird in `domain/scenes`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { displayTitle } from '../domain/pages';
import { stageCandidates, stageHint } from '../domain/scenes';
import { playStateLabel, storyIcon } from '../domain/story';
import type { Page, PinRef } from '../domain/types';
import { useWorkspace, type Point } from './context';
import { PageIcon } from './icons';
import { Floating } from './MapPrompts';
import { PlayMark } from './StoryMarks';

/**
 * Suchfeld mit Treffern (ohne Suchwort: die ersten Seiten der Geschichte). Pfeiltasten wählen (die gewählte Zeile
 * bleibt sichtbar), Enter nimmt, Escape schließt (wenn `onCancel` da ist – schwebend erledigt das die Fläche).
 */
export function StageSearch({ pin, onPick, onCancel, autoFocus = false }: { pin: PinRef; onPick: (page: Page) => void; onCancel?: () => void; autoFocus?: boolean }) {
  const ws = useWorkspace();
  const all = ws.all();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const found = useMemo(() => stageCandidates(all, query), [all, query]);
  const current = Math.min(active, Math.max(0, found.length - 1));
  const get = (id: string) => ws.get(id);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [current, found]);
  return (
    <div className="home-add">
      <input
        className="input small"
        placeholder="Seite der Geschichte suchen …"
        value={query}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && onCancel) {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
            return;
          }
          if (found.length === 0) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const p = found[current];
            if (p) onPick(p);
          }
        }}
      />
      {found.length > 0 ? (
        <div className="home-add-results" ref={list}>
          {found.map((p, i) => (
            <button key={p.id} type="button" className={i === current ? 'active' : undefined} title={playStateLabel(p.playState)} onMouseEnter={() => setActive(i)} onClick={() => onPick(p)}>
              <PageIcon name={storyIcon(p)} size={14} />
              <span>{displayTitle(p)}</span>
              <PlayMark state={p.playState} />
              <span className="muted small">{stageHint(p, pin, get) ?? ''}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="muted small stage-none">{query.trim() ? 'Nichts gefunden.' : 'In der Geschichte gibt es noch keine Seite.'}</p>
      )}
    </div>
  );
}

/** Dieselbe Suche als schwebende Fläche an der Stelle des Rechtsklick-Menüs. */
export function StagePrompt({ at, title, pin, onPick, onClose }: { at: Point; title: string; pin: PinRef; onPick: (page: Page) => void; onClose: () => void }) {
  return (
    <Floating at={at} onClose={onClose} className="pin-picker stage-picker">
      <div className="menu-heading">{title}</div>
      <div className="map-prompt-search">
        <StageSearch
          autoFocus
          pin={pin}
          onPick={(p) => {
            onClose();
            onPick(p);
          }}
        />
      </div>
    </Floating>
  );
}
