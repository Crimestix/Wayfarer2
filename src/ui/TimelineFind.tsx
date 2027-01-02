/**
 * „Finden“ und der Filter nach Ort im Kopf der Zeitleiste. Enter oder ein Klick springt zum Treffer und macht die Liste
 * zu, damit er zu sehen ist; noch einmal Enter springt zum nächsten, die Pfeiltasten öffnen die Liste wieder. Gerechnet wird in domain/timelineFind.
 */
import { MapPin, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CalendarDef } from '../domain/calendar';
import { findIndex, findItems, timelinePlaces } from '../domain/timelineFind';
import type { TimelineItem } from '../domain/timelineTab';
import type { Point } from './context';
import { PageIcon } from './icons';
import { Menu } from './Menu';
import './timelineFind.css';

const SHOWN = 40;

interface Props {
  cal: CalendarDef;
  /** Alles in der Zeitleiste – auch, was gerade ausgeblendet ist. */
  items: TimelineItem[];
  titleOf: (i: TimelineItem) => string;
  onFind: (item: TimelineItem) => void;
  places: ReadonlySet<string>;
  onPlaces: (places: Set<string>) => void;
}

export function TimelineFind({ cal, items, titleOf, onFind, places, onPlaces }: Props) {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState<Point | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // Erst beim Suchen gerechnet – wer nur schaut, zahlt nichts.
  const index = useMemo(() => (focused ? findIndex(cal, items, titleOf) : []), [focused, cal, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useMemo(() => findItems(index, query), [index, query]);
  const all = useMemo(() => timelinePlaces(items), [items]);
  const count = Math.min(hits.length, SHOWN);
  const at = Math.min(active, Math.max(0, count - 1));
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [at, open]);
  const go = (n: number) => {
    const hit = hits[n];
    if (!hit) return;
    setActive(n);
    setOpen(false);
    onFind(hit.item);
  };

  const chosen = all.filter((p) => places.has(p.key));
  const toggle = (key: string) => {
    const next = new Set(places);
    if (!next.delete(key)) next.add(key);
    onPlaces(next);
  };
  const searching = focused && open && query.trim() !== '';

  return (
    <div className="tl-find">
      <div
        className="tl-find"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
        }}
      >
        <label className={`tl-find-field${query ? ' filled' : ''}`} title="Ereignis finden: Titel, Ort oder Jahr">
          <Search size={15} />
          <input
            value={query}
            placeholder="Finden"
            aria-label="Ereignis finden"
            onFocus={() => {
              setFocused(true);
              setOpen(true);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                if (open) setActive(Math.max(0, Math.min(count - 1, at + (e.key === 'ArrowDown' ? 1 : -1))));
                setOpen(true);
              } else if (e.key === 'Enter') go(open || count === 0 ? at : (at + 1) % count);
              else if (e.key === 'Escape' && query) setQuery('');
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          />
          {query && (
            <button type="button" className="icon-btn" title="Leeren" onClick={() => setQuery('')}>
              <X size={13} />
            </button>
          )}
        </label>
        {searching && (
          <div className="tl-find-list" ref={list}>
            {hits.slice(0, SHOWN).map((h, i) => (
              <button
                key={h.item.id}
                type="button"
                tabIndex={-1}
                className={`tl-find-row${i === at ? ' active' : ''}`}
                // Der Fokus bleibt im Feld: der nächste Treffer ist nur einen Klick oder Pfeil entfernt.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(i)}
              >
                <PageIcon name={h.item.icon} size={15} />
                <span className="tl-card-text">
                  <span className="tl-find-title">{h.title}</span>
                  <span className="tl-find-when">
                    {h.when}
                    {h.item.place && ` · ${h.item.place}`}
                  </span>
                </span>
              </button>
            ))}
            {hits.length === 0 && <div className="tl-find-note">Nichts gefunden.</div>}
            {hits.length > SHOWN && <div className="tl-find-note">und {(hits.length - SHOWN).toLocaleString('de-DE')} weitere</div>}
          </div>
        )}
      </div>
      {(all.length > 0 || places.size > 0) && (
        <button
          type="button"
          className={`tl-head-btn tl-places${places.size > 0 ? ' on' : ''}`}
          title="Nur Ereignisse an diesen Orten zeigen"
          aria-haspopup="menu"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.right, y: r.bottom + 4 });
          }}
        >
          <MapPin size={15} /> <span>{places.size === 0 ? 'Ort' : chosen.length === 1 ? chosen[0]?.name : `${places.size} Orte`}</span>
        </button>
      )}
      {menu && (
        <Menu
          at={menu}
          align="right"
          className="tl-long-menu"
          onClose={() => setMenu(null)}
          entries={[
            { label: 'Alle Orte', checked: places.size === 0, onSelect: () => onPlaces(new Set()) },
            'separator',
            ...all.map((p) => ({ label: p.name, hint: p.count.toLocaleString('de-DE'), checked: places.has(p.key), keepOpen: true, onSelect: () => toggle(p.key) })),
          ]}
        />
      )}
    </div>
  );
}
