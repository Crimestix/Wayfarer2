/**
 * „Wartet bei …“: Ort oder Person suchen, „Überall“ oder einen Pin auf einer Karte wählen. Gerechnet wird in
 * `domain/waits` (`waitCandidates`).
 */
import { Infinity as InfinityIcon, MapPin } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { displayTitle } from '../domain/pages';
import { storyIcon } from '../domain/story';
import type { Page } from '../domain/types';
import { waitCandidates, type Wait } from '../domain/waits';
import { useWorkspace, type Point } from './context';
import { PageIcon } from './icons';
import { Floating } from './MapPrompts';
import { PinPicker } from './PinPicker';

export function WaitPicker({ at, current, onPick, onClose }: { at: Point; current: Wait | null; onPick: (wait: Wait | null) => void; onClose: () => void }) {
  const ws = useWorkspace();
  const all = ws.all();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pins, setPins] = useState(false);
  const found = useMemo(() => waitCandidates(all, query), [all, query]);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [active, found]);
  const pick = (wait: Wait | null) => {
    onClose();
    onPick(wait);
  };
  const under = (p: Page) => {
    const parent = ws.get(p.parentId);
    return parent && parent.deletedAt === null ? displayTitle(parent) : '';
  };
  if (pins) return <PinPicker at={at} current={current?.kind === 'pin' ? current.pin : null} title="Pin auf einer Karte" onPick={(pin) => onPick({ kind: 'pin', pin })} onClose={onClose} />;
  const selected = Math.min(active, Math.max(0, found.length - 1));
  return (
    <Floating at={at} onClose={onClose} className="pin-picker">
      <div className="menu-heading">Wartet bei …</div>
      <input
        autoFocus
        className="input small pin-picker-input"
        placeholder="Ort oder Person suchen …"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (found.length === 0) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((selected + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            const p = found[selected];
            if (p) pick({ kind: 'page', pageId: p.id });
          }
        }}
      />
      <div className="pin-picker-list" ref={list}>
        {found.length === 0 && <div className="menu-heading">{query.trim() ? 'Nichts gefunden' : 'Noch keine Orte oder Personen'}</div>}
        {found.map((p, i) => (
          <button key={p.id} type="button" className={`menu-item${i === selected ? ' active' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => pick({ kind: 'page', pageId: p.id })}>
            <span className="menu-icon"><PageIcon name={storyIcon(p)} size={14} /></span>
            <span className="menu-label">{displayTitle(p)} <span className="muted">{under(p)}</span></span>
            {current?.kind === 'page' && current.pageId === p.id && <span className="menu-hint">✓</span>}
          </button>
        ))}
      </div>
      <div className="menu-sep" />
      <button type="button" className="menu-item" onClick={() => pick(null)}>
        <span className="menu-icon"><InfinityIcon size={14} /></span>
        <span className="menu-label">Überall</span>
        {current === null && <span className="menu-hint">✓</span>}
      </button>
      <button type="button" className="menu-item" onClick={() => setPins(true)}>
        <span className="menu-icon"><MapPin size={14} /></span>
        <span className="menu-label">Pin auf einer Karte …</span>
        {current?.kind === 'pin' && <span className="menu-hint">✓</span>}
      </button>
    </Floating>
  );
}
