/**
 * Baustein „Begegnung“ im Text: Wesen mit Anzahl. Beim Vorbereiten Gruppen, am Tisch jedes Wesen einzeln mit eigenen
 * Lebenspunkten (von der Seite des Wesens). Rechnen tut domain/encounter.
 */
import { Minus, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { AREA_INFO } from '../domain/areas';
import { lifeOfPage } from '../domain/desk';
import {
  addGroup, adjustFoe, encounterCandidates, encounterSummary, encounterTouched, foeDown, foeHp, foeLabel, foesOf, foeState, groupTouched, offerNewFoe, parseCountQuery, removeGroup,
  resetEncounter, restoreFoes, setCount, toggleDown, undoReset, type Encounter, type Foe, type FoeGroup,
} from '../domain/encounter';
import { displayTitle, makeId } from '../domain/pages';
import { storyIcon } from '../domain/story';
import { sectionOf } from '../domain/tree';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from '../ui/context';
import { PageIcon } from '../ui/icons';
import { MeterView } from '../ui/Meter';
import { fieldSetsOf } from './fieldSets';
import { changeInlineBlock } from './inlineWrite';

/** Wird beim Einfügen über „/“ gesetzt: die Eingabe der eben eingefügten Begegnung bekommt den Fokus. */
let focusNextEncounter = false;
export const requestEncounterFocus = (): void => {
  focusNextEncounter = true;
};

/** Ein Wesen der Begegnung als Verweis: Klick öffnet (am Tisch in der Vorschau), Strg/⌘- oder Mittelklick daneben. */
function FoeName({ page, label }: { page: Page | undefined; label: string }) {
  const app = useApp();
  const usable = page && page.deletedAt === null;
  if (!usable) return <span className="enc-name enc-missing" title="Seite gibt es nicht mehr">{label}</span>;
  return (
    <button
      type="button"
      className="enc-name"
      title={`${label} – Seite öffnen`}
      onClick={(e: MouseEvent) => app.openPage(page.id, app.playing && (e.ctrlKey || e.metaKey) ? { beside: true } : undefined)}
      onAuxClick={(e) => {
        if (e.button !== 1 || !app.playing) return;
        e.preventDefault();
        app.openPage(page.id, { beside: true });
      }}
    >
      <PageIcon name={storyIcon(page)} size={13} />
      <span className="enc-label">{label}</span>
    </button>
  );
}

/**
 * Eine Begegnung. `set` fehlt in einer Einbettung (nur ansehen). `at`: wo der Block steht – „Rückgängig“ wirkt dann
 * auf den jetzigen Stand der Seite, auch wenn der Editor inzwischen zu ist.
 */
export function EncounterBlock({ enc, set, at }: { enc: Encounter; set?: (e: Encounter) => void; at?: { pageId: string; blockId: string } }) {
  const app = useApp();
  const ws = useWorkspace();
  const latest = useRef({ enc, set });
  latest.current = { enc, set };
  const sets = fieldSetsOf(ws);
  const view = enc.view ?? (app.playing ? 'each' : 'groups');
  const titleOf = (id: string) => {
    const p = ws.get(id);
    return p ? displayTitle(p) : 'Seite fehlt';
  };
  const lifeOf = (g: FoeGroup) => lifeOfPage(ws.get(g.page), sets);

  /** „Rückgängig“ nimmt nur diese eine Änderung zurück – auf dem jetzigen Stand, späterer Schaden bleibt. */
  const undo = (fix: (cur: Encounter) => Encounter) => () => {
    if (at) {
      changeInlineBlock(ws, at.pageId, at.blockId, (b) => (b.kind === 'encounter' ? { ...b, enc: fix(b.enc) } : null));
      return;
    }
    latest.current.set?.(fix(latest.current.enc));
  };
  const changeCount = (g: FoeGroup, count: number) => {
    if (!set) return;
    const r = setCount(enc, g.id, count, makeId);
    set(r.enc);
    if (r.removedTouched > 0) {
      const text = `${r.removedTouched === 1 ? 'Ein Wesen' : `${r.removedTouched} Wesen`} mit Schaden entfernt.`;
      app.notify({ text, undo: undo((cur) => restoreFoes(cur, g, r.removed)) });
    }
  };
  const remove = (g: FoeGroup) => {
    if (!set) return;
    const index = enc.groups.findIndex((x) => x.id === g.id);
    const foes = foesOf(enc, g.id);
    set(removeGroup(enc, g.id));
    // Mitten im Kampf darf ein Fehlklick keine eingetragenen Lebenspunkte kosten.
    if (groupTouched(enc, g.id)) app.notify({ text: `„${titleOf(g.page)}“ aus der Begegnung genommen.`, undo: undo((cur) => restoreFoes(cur, g, foes, index)) });
  };
  const reset = () => {
    if (!set) return;
    const before = enc;
    set(resetEncounter(enc));
    app.notify({ text: 'Begegnung zurückgesetzt – alle Wesen unversehrt.', undo: undo((cur) => undoReset(cur, before)) });
  };

  return (
    <div className="enc">
      <div className="enc-head">
        <b>Begegnung</b>
        {enc.groups.length > 0 && <span className="enc-summary">{encounterSummary(enc, titleOf)}</span>}
        {enc.groups.length > 0 && (
          <span className="enc-view" role="group" aria-label="Ansicht">
            <button type="button" aria-pressed={view === 'groups'} onClick={() => set?.({ ...enc, view: 'groups' })}>
              Gruppen
            </button>
            <button type="button" aria-pressed={view === 'each'} onClick={() => set?.({ ...enc, view: 'each' })}>
              Einzeln
            </button>
          </span>
        )}
      </div>
      {view === 'groups'
        ? enc.groups.map((g) => {
            const life = lifeOf(g);
            return (
              <div className="enc-group" key={g.id}>
                {set ? (
                  <span className="enc-count">
                    <button type="button" title="Eins weniger" disabled={g.count <= 1} onClick={() => changeCount(g, g.count - 1)}>
                      <Minus size={12} />
                    </button>
                    <span>{g.count}</span>
                    <button type="button" title="Eins mehr" onClick={() => changeCount(g, g.count + 1)}>
                      <Plus size={12} />
                    </button>
                  </span>
                ) : (
                  <span className="enc-count">{g.count} ×</span>
                )}
                <FoeName page={ws.get(g.page)} label={titleOf(g.page)} />
                {life && <small>{`${life.name} ${life.max}`}</small>}
                {set && (
                  <button type="button" className="enc-remove" title="Aus der Begegnung nehmen" onClick={() => remove(g)}>
                    <X size={13} />
                  </button>
                )}
              </div>
            );
          })
        : enc.groups.map((g) => {
            const life = lifeOf(g);
            const foes = foesOf(enc, g.id);
            return (
              <div className="enc-each" key={g.id}>
                {foes.map((f) => (
                  <FoeRow
                    key={f.id}
                    foe={f}
                    label={foeLabel(titleOf(g.page), f.n, g.count)}
                    page={ws.get(g.page)}
                    max={life?.max ?? null}
                    lifeName={life?.name || 'Lebenspunkte'}
                    enc={enc}
                    set={set}
                  />
                ))}
                {!life && (
                  <small className="enc-nolife">
                    Keine Lebenspunkte auf der Seite von <FoeName page={ws.get(g.page)} label={titleOf(g.page)} />
                  </small>
                )}
              </div>
            );
          })}
      {set && <AddFoe add={(pageId, count) => set(addGroup(enc, pageId, count, makeId))} />}
      {set && encounterTouched(enc) && (
        <div className="enc-foot">
          <button type="button" onClick={reset}>
            Zurücksetzen
          </button>
        </div>
      )}
    </div>
  );
}

function FoeRow(props: { foe: Foe; label: string; page: Page | undefined; max: number | null; lifeName: string; enc: Encounter; set?: (e: Encounter) => void }) {
  const { foe, label, page, max, lifeName, enc, set } = props;
  const hp = foeHp(foe, max === null ? null : { max });
  const state = foeState(hp, max, foe.down === true);
  const down = foeDown(foe, hp);
  // Bei 0 zählt das Wesen von selbst als besiegt; der Haken zeigt das nur an (Lebenspunkte dazu holen es zurück).
  const derived = down && foe.down !== true;
  const apply = (input: string) => {
    const next = set ? adjustFoe(enc, foe.id, input, max === null ? null : { max }) : null;
    if (next && set) set(next);
  };
  return (
    <div className={`enc-foe enc-${state}`}>
      <FoeName page={page} label={label} />
      {max !== null && hp !== null ? <MeterView style="bar" value={hp} max={max} onSet={() => {}} /> : <span className="enc-hp">{hp ?? '–'}</span>}
      {set && (
        <input
          className="enc-adjust"
          data-enc=""
          placeholder={max === null && hp === null ? 'Zahl' : '-5'}
          title="„-5“ zieht ab, „+3“ zählt dazu, „12“ setzt"
          aria-label={`${lifeName} von ${label}`}
          onKeyDown={(e) => {
            if (e.key === 'Tab' && !e.shiftKey) {
              // Tab springt zum nächsten Wesen (übernommen wird beim Verlassen).
              const all = [...(e.currentTarget.closest('.enc')?.querySelectorAll<HTMLInputElement>('input[data-enc]') ?? [])];
              const next = all[all.indexOf(e.currentTarget) + 1];
              if (next) {
                e.preventDefault();
                next.focus();
              }
              return;
            }
            if (e.key !== 'Enter') return;
            e.preventDefault();
            apply(e.currentTarget.value);
            e.currentTarget.value = '';
          }}
          onBlur={(e) => {
            if (e.target.value.trim() !== '') apply(e.target.value);
            e.target.value = '';
          }}
        />
      )}
      {set ? (
        <label className="enc-defeat" title={derived ? `0 ${lifeName} – zählt als besiegt` : undefined}>
          <input type="checkbox" checked={down} disabled={derived} onChange={() => set(toggleDown(enc, foe.id))} /> besiegt
        </label>
      ) : (
        down && <small>besiegt</small>
      )}
    </div>
  );
}

/** „Wesen hinzufügen …“ – Suche wie bei „@“, eine Zahl davor für mehrere; ohne Treffer gleich im Bestiarium anlegen. */
function AddFoe({ add }: { add: (pageId: string, count: number) => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!focusNextEncounter) return;
    focusNextEncounter = false;
    ref.current?.focus();
  }, []);
  const { count, query } = parseCountQuery(text);
  // Auch mit geschlossener Liste suchen, sobald etwas getippt ist: sonst legt „Enter“ ein neues Wesen an, obwohl
  // es das schon gibt (die Liste kann zu sein, wenn der Fokus vor dem ersten Zeichnen kam).
  const hits = open || query ? encounterCandidates(ws.all(), query, 8, fieldSetsOf(ws)) : [];
  const offerNew = offerNewFoe(hits, query);
  const total = hits.length + (offerNew ? 1 : 0);
  const pick = (i: number) => {
    const p = hits[i];
    if (p) add(p.id, count);
    else if (offerNew) {
      // Geschichte zuerst: das Wesen entsteht an Ort und Stelle, geöffnet wird nichts.
      const created = app.createPage({ parentId: null, section: 'bestiary', title: query, open: false });
      add(created.id, count);
    } else return;
    setText('');
    setActive(0);
  };
  return (
    <div className="enc-add">
      <input
        ref={ref}
        value={text}
        placeholder="Wesen hinzufügen … (eine Zahl davor für mehrere)"
        aria-label="Wesen hinzufügen"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && total) {
            e.preventDefault();
            setActive((active + 1) % total);
          } else if (e.key === 'ArrowUp' && total) {
            e.preventDefault();
            setActive((active - 1 + total) % total);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            pick(active);
          } else if (e.key === 'Escape') {
            setText('');
            setOpen(false);
          }
        }}
      />
      {open && total > 0 && (
        <div className="enc-hits" role="listbox">
          {hits.map((p, i) => {
            const section = sectionOf(p);
            return (
              <button
                type="button"
                role="option"
                key={p.id}
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(i)}
              >
                <PageIcon name={storyIcon(p)} size={14} />
                <span>{count > 1 ? `${count} × ${displayTitle(p)}` : displayTitle(p)}</span>
                {section !== 'world' && <small>{AREA_INFO[section].name}</small>}
              </button>
            );
          })}
          {offerNew && (
            <button
              type="button"
              role="option"
              aria-selected={active === hits.length}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(hits.length)}
              onClick={() => pick(hits.length)}
            >
              <Plus size={14} />
              <span>„{query}“ im Bestiarium anlegen</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
