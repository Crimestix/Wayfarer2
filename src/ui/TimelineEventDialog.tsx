/**
 * Ereignis anlegen und bearbeiten wie in LegendKeeper: ein schmales Fenster, dessen Rahmen die Farbe des
 * Ereignisses trägt, oben eine lebende Vorschau, darunter Symbol und Name, Beginn, Ende, Stil (Farbe, Deckkraft,
 * Bild), Seite und Notiz. Jede Änderung wird sofort gespeichert – es geht nichts verloren; ein eingetipptes Datum
 * gilt, sobald das Feld verlassen, Enter gedrückt oder das Fenster geschlossen wird (nicht schon nach jeder Ziffer,
 * sonst würde „1“ auf dem Weg zu „1210“ den Beginn überholen). Ein neues Ereignis, in das nichts geschrieben wurde,
 * verschwindet beim Schließen wieder.
 */
import { CalendarDays, FilePlus2, Image as ImageIcon, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { keyLabel } from '../domain/keys';
import { displayTitle } from '../domain/pages';
import { sectionOf } from '../domain/tree';
import type { Page } from '../domain/types';
import type { CalendarDef } from '../domain/calendar';
import {
  formatHistoryDate, formatItemWhen, laneOf, TIMELINE_OPACITIES, TIMELINE_PALETTE,
  type PageTimeline, type TimelineItem, type TimelinePrecision,
} from '../domain/timelineTab';
import { CARD_PICTURE, parseHistoryDate } from '../domain/timelineViews';
import { useApp, useWorkspace, type Point } from './context';
import { PagePick } from './EventDialog';
import { IconPicker } from './IconPicker';
import { PageIcon } from './icons';
import { Picture } from './Picture';
import { cardVars, CardText, DatePopover, imageStyle, PRECISION_LABELS, swatchVars, useImageOf } from './TimelineParts';

interface Props {
  cal: CalendarDef;
  timeline: PageTimeline;
  item: TimelineItem;
  /** Seite, auf der die Zeitleiste steht – darunter entstehen neue Seiten. */
  home: Page;
  fresh: boolean;
  onChange: (patch: Partial<Omit<TimelineItem, 'id'>>) => void;
  onRemove: () => void;
  onDiscard: () => void;
  onClose: () => void;
  onOpenPage: (id: string) => void;
  titleOf: (i: TimelineItem) => string;
}

export function TimelineEventDialog(p: Props) {
  const { cal, item } = p;
  const ws = useWorkspace();
  const app = useApp();
  const imageOf = useImageOf();
  const [iconAt, setIconAt] = useState<Point | null>(null);
  const [styleOpen, setStyleOpen] = useState<'color' | 'image' | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const close = () => {
    const untouched = item.title.trim() === '' && item.note.trim() === '' && item.pageId === null && item.image === null;
    if (p.fresh && untouched) p.onDiscard();
    else p.onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.tl-datepop, .icon-picker')) {
        e.preventDefault();
        closeRef.current();
      }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        p.onClose();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [p]);

  const url = imageOf(item);
  const linked = item.pageId ? ws.get(item.pageId) : undefined;
  const laneId = laneOf(p.timeline, item);
  const places = useMemo(() => [...new Set(p.timeline.items.map((i) => i.place?.trim() ?? '').filter((x) => x !== ''))].sort((a, b) => a.localeCompare(b, 'de')), [p.timeline.items]);
  /** Eine leere Seite mit dem Titel des Ereignisses, unter der Seite der Zeitleiste – wie beim Import. */
  const createPage = () => {
    const made = app.createPage({ parentId: p.home.isTemplate ? null : p.home.id, section: p.home.isTemplate ? 'world' : sectionOf(p.home), title: item.title.trim(), open: false });
    p.onChange({ pageId: made.id });
    app.notify({ text: `Seite „${displayTitle(made)}“ angelegt und mit dem Ereignis verbunden.` });
  };

  return createPortal(
    <div className="tl-dialog-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="tl-dialog" style={cardVars(item)} role="dialog" aria-label={p.fresh ? 'Ereignis anlegen' : 'Ereignis bearbeiten'}>
        <div className="tl-dialog-inner">
          <div className="tl-dialog-head">
            <div>
              <h3>{p.fresh ? 'Ereignis anlegen' : 'Ereignis bearbeiten'}</h3>
              {!item.era && p.timeline.lanes.length > 1 ? (
                <select className="tl-dialog-lane" value={laneId ?? ''} onChange={(e) => p.onChange({ laneId: e.target.value })} aria-label="Gruppe">
                  {p.timeline.lanes.map((l, i) => (
                    <option key={l.id} value={l.id}>
                      {l.name || `Gruppe ${i + 1}`}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="tl-dialog-lane static">{item.era ? 'Zeitalter' : p.timeline.lanes[0]?.name || 'Gruppe 1'}</span>
              )}
            </div>
            {!p.fresh && (
              <button type="button" className="icon-btn" title="Ereignis entfernen" onClick={p.onRemove}>
                <Trash2 size={15} />
              </button>
            )}
            <button type="button" className="icon-btn" title="Schließen" onClick={close}>
              <X size={16} />
            </button>
          </div>

          <div className="tl-dialog-preview">
            {item.end === null ? (
              <div className="tl-card point preview" style={{ left: 120, top: 50, height: 40, ...cardVars(item) }}>
                <span className="tl-card-stick" />
                <span className="tl-card-body">
                  <CardText icon={item.icon} title={p.titleOf(item)} when={formatItemWhen(cal, item)} {...(url ? { picture: <Picture url={url} {...CARD_PICTURE.small} className="tl-card-picture" fit={item.image?.source === 'file' ? item.image.fit : 'cover'} /> } : {})} />
                </span>
              </div>
            ) : (
              <div className={`tl-card range preview${url ? ' large has-image' : ''}`} style={{ left: 60, top: url ? 26 : 50, width: 240, height: url ? 88 : 40, ...cardVars(item) }}>
                <span className="tl-card-fill" />
                {url && <span className="tl-card-image" style={imageStyle(url, item.image?.source === 'file' ? item.image.fit : 'cover')} />}
                <span className="tl-card-body" style={{ paddingLeft: 10 }}>
                  <CardText icon={item.icon} title={p.titleOf(item)} when={formatItemWhen(cal, item)} />
                </span>
              </div>
            )}
          </div>

          <div className="tl-dialog-name">
            <button
              type="button"
              className="tl-dialog-iconbtn"
              title="Symbol wählen"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setIconAt({ x: r.left, y: r.bottom + 4 });
              }}
            >
              <PageIcon name={item.icon} size={17} />
            </button>
            <input
              className="input tl-dialog-title"
              placeholder={linked ? p.titleOf(item) : 'Name des Ereignisses'}
              value={item.title}
              autoFocus
              onChange={(e) => p.onChange({ title: e.target.value })}
            />
          </div>

          <div className="tl-dialog-grid">
            <label>Beginn</label>
            <DateField cal={cal} time={item.start} precision={item.precision} onCommit={(start, precision) => p.onChange({ start, precision })} />

            <label>Ende</label>
            <DateField
              cal={cal}
              time={item.end}
              precision={item.precision}
              placeholder="Datum wählen (frei = Zeitpunkt)"
              around={item.start}
              onCommit={(end, precision) => p.onChange({ end, precision })}
              onClear={() => p.onChange({ end: null })}
            />

            <label htmlFor="tl-dialog-place">Ort</label>
            <input id="tl-dialog-place" className="input tl-dialog-place" list="tl-places" value={item.place ?? ''} placeholder="Schauplatz" onChange={(e) => p.onChange({ place: e.target.value })} />
            <datalist id="tl-places">
              {places.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>

            <label>Stil</label>
            <button type="button" className={`tl-dialog-field${styleOpen ? ' open' : ''}`} onClick={() => setStyleOpen(styleOpen ? null : 'color')}>
              <span className={`tl-style-chip${url ? '' : ' fill'}`} style={url ? imageStyle(url) : swatchVars(item.color, item.opacity)} />
              {url ? 'Bild' : 'Farbe'}
              <span className="muted"> · {Math.round(item.opacity * 100)} %</span>
            </button>
            {styleOpen && (
              <div className="tl-style-panel">
                <div className="tl-seg">
                  <button type="button" className={styleOpen === 'color' ? 'active' : ''} onClick={() => setStyleOpen('color')}>
                    Farbe
                  </button>
                  <button type="button" className={styleOpen === 'image' ? 'active' : ''} onClick={() => setStyleOpen('image')}>
                    Bild
                  </button>
                </div>
                {styleOpen === 'color' ? (
                  <>
                    <div className="tl-palette">
                      {TIMELINE_PALETTE.flatMap((row, r) =>
                        row.map((c) => (
                          <button
                            key={`${r}${c}`}
                            type="button"
                            className={`tl-swatch big fill${item.color.toLowerCase() === c ? ' active' : ''}`}
                            style={swatchVars(c, 1)}
                            title={c}
                            onClick={() => p.onChange({ color: c })}
                          />
                        )),
                      )}
                      <label className="tl-swatch big tl-swatch-more" title="Eigene Farbe">
                        +
                        <input type="color" value={item.color} onChange={(e) => p.onChange({ color: e.target.value })} />
                      </label>
                    </div>
                  </>
                ) : (
                  <div className="tl-image-choice">
                    <button type="button" className={`tl-choice${item.image === null ? ' active' : ''}`} onClick={() => p.onChange({ image: null })}>
                      Kein Bild
                    </button>
                    <button
                      type="button"
                      className={`tl-choice${item.image?.source === 'page' ? ' active' : ''}`}
                      disabled={!linked?.banner}
                      title={linked?.banner ? 'Das Banner der verknüpften Seite – nichts wird doppelt gepflegt' : 'Die verknüpfte Seite hat kein Banner'}
                      onClick={() => p.onChange({ image: { source: 'page' } })}
                    >
                      Banner der Seite
                    </button>
                    <button type="button" className={`tl-choice${item.image?.source === 'file' ? ' active' : ''}`} onClick={() => fileInput.current?.click()}>
                      <ImageIcon size={14} /> {item.image?.source === 'file' ? 'Anderes Bild …' : 'Eigenes Bild …'}
                    </button>
                    {item.image?.source === 'file' && (
                      <div className="tl-seg small">
                        {(['cover', 'tile'] as const).map((fit) => (
                          <button
                            key={fit}
                            type="button"
                            className={item.image?.source === 'file' && item.image.fit === fit ? 'active' : ''}
                            onClick={() => item.image?.source === 'file' && p.onChange({ image: { ...item.image, fit } })}
                          >
                            {fit === 'cover' ? 'Füllen' : 'Kacheln'}
                          </button>
                        ))}
                      </div>
                    )}
                    <input
                      ref={fileInput}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        const name = await app.saveImageFile(f);
                        p.onChange({ image: { source: 'file', name, fit: 'cover' } });
                      }}
                    />
                  </div>
                )}
                <div className="tl-opacity-row">
                  <span>Deckkraft</span>
                  {TIMELINE_OPACITIES.map((o) => (
                    <button key={o} type="button" className={`tl-choice${item.opacity === o ? ' active' : ''}`} onClick={() => p.onChange({ opacity: o })}>
                      {Math.round(o * 100)} %
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label>Seite</label>
            <div className="tl-dialog-page">
              <PagePick pageId={item.pageId} placeholder="Seite verknüpfen" onPick={(pageId) => p.onChange({ pageId })} onOpen={p.onOpenPage} />
              {item.pageId === null && item.title.trim() !== '' && (
                <button type="button" className="ghost-btn tl-dialog-newpage" title="Legt eine leere Seite mit diesem Titel an und verbindet sie" onClick={createPage}>
                  <FilePlus2 size={14} /> Seite anlegen
                </button>
              )}
            </div>

            <label>Notiz</label>
            <textarea className="input tl-dialog-note" rows={2} value={item.note} placeholder="Nur für dich" onChange={(e) => p.onChange({ note: e.target.value })} />

            <span />
            <label className="tl-dialog-check" title="Ein Zeitalter steht als Band oben über allen Gruppen">
              <input type="checkbox" checked={item.era} onChange={(e) => p.onChange({ era: e.target.checked, icon: e.target.checked && item.icon === 'calendar' ? 'hourglass' : !e.target.checked && item.icon === 'hourglass' ? 'calendar' : item.icon })} />
              Zeitalter (Band über allen Gruppen)
            </label>
          </div>

          <button type="button" className="tl-dialog-done" onClick={p.onClose}>
            {p.fresh ? 'Ereignis anlegen' : 'Fertig'}
            <span className="tl-dialog-key">{keyLabel('Strg+↵')}</span>
          </button>
        </div>
      </div>
      {iconAt && <IconPicker at={iconAt} current={item.icon} onPick={(icon) => p.onChange({ icon })} onClose={() => setIconAt(null)} />}
    </div>,
    document.body,
  );
}

/**
 * Ein Datum: zum Eintippen („1200“, „März 1201“, „3. März 1201, 08:30“) oder über die Datumswahl. Eingetipptes
 * wird beim Verlassen des Feldes, mit Enter oder beim Schließen des Fensters übernommen.
 */
function DateField({
  cal, time, precision, placeholder, onCommit, onClear, around,
}: {
  cal: CalendarDef;
  time: number | null;
  around?: number;
  precision: TimelinePrecision;
  placeholder?: string;
  onCommit: (time: number, precision: TimelinePrecision) => void;
  onClear?: () => void;
}) {
  const shown = time === null ? '' : formatHistoryDate(cal, time, precision);
  const [draft, setDraft] = useState<string | null>(null);
  const [pickAt, setPickAt] = useState<Point | null>(null);
  const text = draft ?? shown;
  const parsed = draft !== null && draft.trim() !== '' ? parseHistoryDate(cal, draft) : null;
  const invalid = draft !== null && draft.trim() !== '' && parsed === null;
  // Was noch nicht übernommen ist – damit es auch beim Schließen des Fensters (ohne Verlassen des Feldes) gilt.
  const pending = useRef<{ time: number; precision: TimelinePrecision } | null>(null);
  pending.current = parsed;
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(
    () => () => {
      const last = pending.current;
      if (last) commitRef.current(last.time, last.precision);
    },
    [],
  );
  const commit = () => {
    const last = pending.current;
    pending.current = null;
    if (last && (last.time !== time || last.precision !== precision)) onCommit(last.time, last.precision);
    setDraft(null);
  };
  return (
    <div className={`tl-dialog-field date${invalid ? ' invalid' : ''}`} title={invalid ? 'Dieses Datum gibt es im Kalender nicht – z. B. „1200“, „März 1201“ oder „3. März 1201“.' : `Genauigkeit: ${PRECISION_LABELS[precision]}`}>
      <button
        type="button"
        className="icon-btn"
        title="Datum wählen"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPickAt({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <CalendarDays size={15} />
      </button>
      <input
        value={text}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && !e.ctrlKey && !e.metaKey && (e.target as HTMLInputElement).blur()}
      />
      {onClear && time !== null && (
        <button type="button" className="icon-btn" title="Ende entfernen – ein Zeitpunkt" onClick={onClear}>
          <X size={14} />
        </button>
      )}
      {pickAt && (
        <DatePopover
          cal={cal}
          time={time ?? around ?? 0}
          at={pickAt}
          onPick={(t, p) => {
            pending.current = null;
            setDraft(null);
            onCommit(t, p === 'day' && precision === 'time' ? 'time' : p);
            setPickAt(null);
          }}
          onClose={() => setPickAt(null)}
        />
      )}
    </div>
  );
}
