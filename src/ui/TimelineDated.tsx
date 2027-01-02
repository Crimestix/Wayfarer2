/**
 * „Automatisch dazu“: Seiten mit einem Datum in ihren Feldern und Ereignisse des Kalenders stehen mit in der Zeitleiste,
 * ohne kopiert zu werden. Dazu „In die Zeitleiste …“ im Menü einer Seite. Gerechnet wird in domain/timelineQuick.
 */
import { CalendarDays, ExternalLink, Pin } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CalendarDef } from '../domain/calendar';
import { displayTitle, makeId } from '../domain/pages';
import { storyIcon } from '../domain/story';
import { derivedItems, derivedOffer, derivedSource, isDerivedId, keepDerived, pageWhen, parseWhen, timelineTabs, type DerivedItem } from '../domain/timelineQuick';
import { addItem, formatItemWhen, newItem, removeItem, timelineCalendar, updateTimeline, type PageTimeline } from '../domain/timelineTab';
import type { Page } from '../domain/types';
import { readLocal, useApp, useWorkspace, writeLocal, type Point } from './context';
import { PageIcon } from './icons';
import { Dialog, Menu } from './Menu';
import { revealCards } from './timelineImportOps';
import './timelineQuick.css';

/** Das Abgeleitete dieser Zeitleiste und die Zeitleiste, wie sie gezeigt wird. Abgelehnt kostet nichts. */
export function useDated(page: Page, timeline: PageTimeline, cal: CalendarDef): { shown: PageTimeline; derived: DerivedItem[]; offer: string } {
  const ws = useWorkspace();
  const pages = ws.all();
  const now = ws.world.calendar ? ws.world.now : null;
  const derived = useMemo(
    () =>
      timeline.showDated === false
        ? []
        : derivedItems(cal, { pages, events: ws.world.calendar ? ws.events : [], now, homeId: page.id, titleOf: (id) => { const p = ws.get(id); return p ? displayTitle(p) : null; } }, timeline),
    [timeline, cal, pages, ws, ws.events, ws.world.calendar, now, page.id],
  );
  const shown = useMemo(() => (timeline.showDated && derived.length > 0 ? { ...timeline, items: [...timeline.items, ...derived.map((d) => d.item)] } : timeline), [timeline, derived]);
  return { shown, derived, offer: timeline.showDated === undefined ? derivedOffer(derived) : '' };
}

/** Das ruhige Angebot über der Zeitleiste; einmal beantwortet, kommt es nicht wieder. */
export function DatedOffer({ text, onAnswer }: { text: string; onAnswer: (show: boolean) => void }) {
  return (
    <div className="tl-dated-offer">
      <span>{text}.</span>
      <button type="button" className="ghost-btn" onClick={() => onAnswer(true)}>
        Anzeigen
      </button>
      <button type="button" className="ghost-btn" title="Später jederzeit unter „Ansicht“" onClick={() => onAnswer(false)}>
        Nein danke
      </button>
    </div>
  );
}

/** Menü einer abgeleiteten Karte: festhalten oder dorthin gehen, wo das Datum steht. */
export function DatedMenu({ at, derived, change, onKept, onClose }: { at: Point; derived: DerivedItem; change: (fn: (t: PageTimeline) => PageTimeline) => void; onKept: (id: string) => void; onClose: () => void }) {
  const app = useApp();
  const pageId = derived.item.pageId;
  return (
    <Menu
      at={at}
      onClose={onClose}
      entries={[
        { heading: derivedSource(derived) },
        {
          label: 'Festhalten',
          note: 'Macht eine eigene Karte daraus',
          icon: <Pin size={14} />,
          onSelect: () => {
            const id = makeId();
            change((t) => keepDerived(t, derived, id));
            onKept(id);
            app.notify({ text: `„${derived.item.title}“ ist jetzt eine eigene Karte.`, undo: () => change((t) => removeItem(t, id)) });
          },
        },
        ...(pageId ? [{ label: 'Seite öffnen', icon: <ExternalLink size={14} />, onSelect: () => app.openPage(pageId) }] : []),
        ...(derived.from.kind === 'event' && app.openCalendar ? [{ label: 'Kalender öffnen', icon: <CalendarDays size={14} />, onSelect: () => app.openCalendar?.() }] : []),
      ]}
    />
  );
}

/** Wo eine Karte gerade auf dem Bildschirm steht – für das Menü, wenn sie ohne Rechtsklick geöffnet wird. */
export function pointOfCard(id: string): Point {
  const el = document.querySelector(`[data-id="${CSS.escape(id)}"], [data-entry="${CSS.escape(id)}"] .tl-entry-card`);
  const r = el?.getBoundingClientRect();
  return r ? { x: Math.max(8, r.left + 12), y: Math.min(r.bottom + 4, window.innerHeight - 160) } : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

export { isDerivedId };

const LAST_TIMELINE = 'wf2:ui:last-timeline';

/** „In die Zeitleiste …“: das Datum der Seite steht schon da, sonst wird es getippt; Enter trägt ein. */
export function TimelinePlaceDialog({ page, onClose }: { page: Page; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const cal = timelineCalendar(ws.world.calendar);
  const now = ws.world.calendar ? ws.world.now : null;
  const tabs = timelineTabs(ws.all());
  const [tabId, setTabId] = useState(() => {
    const last = readLocal<string | null>(LAST_TIMELINE, null);
    return tabs.find((t) => t.tabId === last)?.tabId ?? tabs[0]?.tabId ?? null;
  });
  const target = tabs.find((t) => t.tabId === tabId);
  const [own] = useState(() => pageWhen(cal, page, now));
  const [ownText] = useState(() => (own ? formatItemWhen(cal, own.when) : ''));
  const [text, setText] = useState(ownText);
  const when = own && text === ownText ? own.when : parseWhen(cal, text, now);
  const there = target?.timeline.items.filter((i) => i.pageId === page.id) ?? [];
  const show = () => target && revealCards(app, target.page.id, target.tabId, there.map((i) => i.id));

  const enter = () => {
    if (!target || !when) return;
    const id = makeId();
    const at = { pageId: target.page.id, tabId: target.tabId };
    const write = (fn: (t: PageTimeline) => PageTimeline) => ws.update(at.pageId, (p) => updateTimeline(p, at.tabId, fn), { immediate: true });
    write((t) => addItem(t, newItem(id, when.start, { title: displayTitle(page), end: when.end, precision: when.precision, pageId: page.id })));
    writeLocal(LAST_TIMELINE, target.tabId);
    onClose();
    app.notify({
      text: `„${displayTitle(page)}“ steht jetzt in „${displayTitle(target.page)}“: ${formatItemWhen(cal, when)}.`,
      undo: () => write((t) => removeItem(t, id)),
      action: { label: 'Zeigen', run: () => revealCards(app, at.pageId, at.tabId, [id]) },
    });
  };

  return (
    <Dialog title={`„${displayTitle(page)}“ in die Zeitleiste`} onClose={onClose} width={460}>
      {!target ? (
        <>
          <p className="dialog-text">Es gibt noch keine Zeitleiste. Lege an einer Seite über das „+“ neben den Reitern eine an.</p>
          <div className="dialog-actions">
            <button type="button" className="btn primary" onClick={onClose}>
              Schließen
            </button>
          </div>
        </>
      ) : (
        <form
          className="tl-place"
          // Das Fenster hängt am Baum: dessen Tasten (Enter öffnet, Entf löscht) dürfen hier nicht ankommen. Esc schließt.
          onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            enter();
          }}
        >
          {tabs.length > 1 && (
            <select className="input" value={target.tabId} aria-label="Zeitleiste" onChange={(e) => setTabId(e.target.value)}>
              {tabs.map((t) => (
                <option key={t.tabId} value={t.tabId}>
                  {displayTitle(t.page)} › {t.name || 'Zeitleiste'}
                </option>
              ))}
            </select>
          )}
          <input className="input" autoFocus value={text} placeholder="Jahr, Datum oder Zeitraum, z. B. „1204 bis 1210“" aria-label="Datum" onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} />
          <div className="tl-place-info">
            {text.trim() === '' ? (
              'Wann war das?'
            ) : when ? (
              <>
                {formatItemWhen(cal, when)}
                {own && text === ownText && <span className="muted"> aus dem Feld „{own.field}“</span>}
              </>
            ) : (
              'Dieses Datum gibt es im Kalender nicht.'
            )}
          </div>
          {there.length > 0 && (
            <div className="tl-place-info">
              <PageIcon name={storyIcon(page)} size={13} /> Steht dort schon: {there.map((i) => formatItemWhen(cal, i)).join(', ')}
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  onClose();
                  show();
                }}
              >
                Zeigen
              </button>
            </div>
          )}
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="submit" className="btn primary" disabled={!when}>
              Eintragen
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
