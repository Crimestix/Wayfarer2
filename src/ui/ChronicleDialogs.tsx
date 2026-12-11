/**
 * Fenster der Chronik: eine frühere Session nachtragen und einen Eintrag mit frei gewählter Weltzeit nachtragen
 * (wie in Wayfarer 1). Dazu die Felder für einen Zeitpunkt der Welt.
 */
import { keyLabel } from '../domain/keys';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { primaryEra, type CalendarDef } from '../domain/calendar';
import { MARK_GROUPS, MARKS, isLogMark, markDef, type LogMark } from '../domain/logMarks';
import { displayTitle, makeId } from '../domain/pages';
import { addPastNote, linkEntryPage } from '../domain/sessionLog';
import { addPastSession, pastSessionProblem, sessionLabel, sessionsSorted, suggestPastSession } from '../domain/sessions';
import { backfillTimeProblem, parseRealDate, sessionForTime, timeDraftOf, timeOfDraft, type TimeDraft } from '../domain/timeline';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { PageSearch } from './Home';
import { PageIcon } from './icons';
import { Dialog } from './Menu';
import { storyIcon } from '../domain/story';

/** Tag, Monat, Jahr und Uhrzeit im Kalender der Welt; ohne Kalender der Tag seit Beginn und die Uhrzeit. */
export function WorldTimeFields({ cal, value, onChange }: { cal: CalendarDef | null; value: TimeDraft; onChange: (value: TimeDraft) => void }) {
  const set = (change: Partial<TimeDraft>) => onChange({ ...value, ...change });
  return (
    <div className={`chron-time${cal ? '' : ' plain'}`}>
      <label className="chron-field">
        <span>Tag</span>
        <input className="input small" type="number" min={1} value={value.day} onChange={(e) => set({ day: e.target.value })} />
      </label>
      {cal && (
        <label className="chron-field">
          <span>Monat</span>
          <select className="input small" value={value.month} onChange={(e) => set({ month: Number(e.target.value) })}>
            {cal.months.map((month, i) => <option key={`${i}:${month.name}`} value={i}>{month.name}</option>)}
          </select>
        </label>
      )}
      {cal && (
        <label className="chron-field">
          <span>{`Jahr ${primaryEra(cal).label}`.trim()}</span>
          <input className="input small" type="number" value={value.year} onChange={(e) => set({ year: e.target.value })} />
        </label>
      )}
      <div className="chron-field">
        <span>Uhrzeit</span>
        <span className="chron-time-clock">
          <input className="input small" type="number" min={0} max={23} aria-label="Stunde" value={value.hour} onChange={(e) => set({ hour: e.target.value })} />
          <span className="muted">:</span>
          <input className="input small" type="number" min={0} max={59} aria-label="Minute" value={value.minute} onChange={(e) => set({ minute: e.target.value })} />
        </span>
      </div>
    </div>
  );
}

/** Trägt einen vergangenen Spielabend nach: Nummer, Titel, echtes Datum und Zeitraum in der Welt. */
export function PastSessionDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (sessionId: string) => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const cal = ws.world.calendar;
  const now = ws.world.now;
  const [suggested] = useState(() => suggestPastSession(ws.log, now));
  const [number, setNumber] = useState(String(suggested.number));
  const [title, setTitle] = useState('');
  const [realDate, setRealDate] = useState('');
  const [start, setStart] = useState(() => timeDraftOf(cal, suggested.startAt));
  const [end, setEnd] = useState(() => timeDraftOf(cal, Math.min(now, suggested.startAt + 6 * 60)));
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.select(), []);
  const startAt = timeOfDraft(cal, start);
  const endAt = timeOfDraft(cal, end);
  const real = realDate.trim() !== '' ? parseRealDate(realDate) : '';
  const num = /^\s*\d+\s*$/.test(number) ? Number(number) : Number.NaN;
  const problem = pastSessionProblem(ws.log, { number: num, startAt, endAt }, now) || (real === null ? 'Der Spielabend ist kein gültiges Datum (Tag.Monat.Jahr).' : '');
  const save = () => {
    if (problem !== '' || startAt === null || endAt === null) return;
    const id = makeId();
    ws.setLog(addPastSession(ws.log, { id, number: num, title, realDate: real ?? '', startAt, endAt }, now));
    app.notify({ text: `Session ${num} nachgetragen. Was in diesem Zeitraum schon in der Chronik stand, gehört jetzt dazu.` });
    onCreated(id);
  };
  return (
    <Dialog title="Frühere Session nachtragen" onClose={onClose} width={560} dirty={title.trim() !== '' || realDate.trim() !== ''}>
      <div className="chron-form">
        <div className="chron-form-grid">
          <label className="chron-field">
            <span>Nummer</span>
            <input ref={first} className="input small" inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} />
          </label>
          <label className="chron-field">
            <span>Spielabend</span>
            <input className="input small" value={realDate} onChange={(e) => setRealDate(e.target.value)} />
            <span className="chron-field-hint">Echtes Datum, z. B. 3.11.2026 – oder leer lassen.</span>
          </label>
          <label className="chron-field wide">
            <span>Titel</span>
            <input className="input small" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
        </div>
        <div className="chron-form-section">Beginn in der Welt</div>
        <WorldTimeFields cal={cal} value={start} onChange={setStart} />
        <div className="chron-form-section">Ende in der Welt</div>
        <WorldTimeFields cal={cal} value={end} onChange={setEnd} />
      </div>
      <div className="dialog-actions chron-form-actions">
        <span className="chron-form-problem" role="status">{problem}</span>
        <button type="button" className="btn" onClick={onClose}>Abbrechen</button>
        <button type="button" className="btn primary" disabled={problem !== ''} onClick={save}>Nachtragen</button>
      </div>
    </Dialog>
  );
}

export interface BackfillRequest {
  /** Session, zu der nachgetragen wird; ohne Angabe richtet sie sich nach dem Zeitpunkt. */
  sessionId?: string;
  /** Vorgeschlagener Zeitpunkt; ohne Angabe jetzt. */
  at?: number;
}

/**
 * Etwas Vergangenes mit frei wählbarem Zeitpunkt in die Chronik schreiben – eine eigene Zeile wie am Spieltisch:
 * Text, Art und die Seiten, die sie betrifft.
 */
export function BackfillDialog({ request, onClose, onAdded }: { request: BackfillRequest; onClose: () => void; onAdded: (entryId: string) => void }) {
  const ws = useWorkspace();
  const cal = ws.world.calendar;
  const now = ws.world.now;
  const [text, setText] = useState('');
  const [mark, setMark] = useState<LogMark | null>(null);
  const [time, setTime] = useState(() => timeDraftOf(cal, request.at ?? now));
  /** 'auto' = die Session, in deren Weltzeit der Zeitpunkt fällt. */
  const [session, setSession] = useState<string>(request.sessionId ?? 'auto');
  const [pageIds, setPageIds] = useState<string[]>([]);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);

  const at = timeOfDraft(cal, time);
  const problem = backfillTimeProblem(at, now);
  const sessions = sessionsSorted(ws.log).reverse();
  const autoId = at !== null ? sessionForTime(ws.log, at, now) : null;
  const autoSession = sessions.find((s) => s.id === autoId);
  const sessionId = session === 'auto' ? autoId : session === 'none' ? null : session;
  const pages = pageIds.map((id) => ws.get(id)).filter((p): p is Page => p !== undefined && p.deletedAt === null);
  const canSave = text.trim() !== '' && problem === '' && at !== null;
  const earlier = at !== null && at < now;

  const save = () => {
    if (!canSave || at === null) return;
    const id = makeId();
    let log = addPastNote(ws.log, { id, time: at, at: Date.now(), placeId: at === now ? ws.world.placeId : null }, text, { mark, sessionId });
    for (const p of pages) log = linkEntryPage(log, id, { pageId: p.id, names: [displayTitle(p), ...p.aliases] });
    ws.setLog(log);
    onAdded(id);
  };

  return (
    <Dialog title="Eintrag nachtragen" onClose={onClose} width={560} dirty={text.trim() !== '' || pageIds.length > 0}>
      <div className="chron-form">
        <label className="chron-field">
          <span>Was ist geschehen?</span>
          <textarea
            ref={field}
            className="input tlog-form-text"
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                save();
              }
            }}
          />
          <span className="chron-field-hint">{keyLabel('Strg+Eingabe speichert.')}</span>
        </label>
        <label className="chron-field">
          <span>Art</span>
          <select className="input small" value={mark ?? ''} onChange={(e) => setMark(isLogMark(e.target.value) ? e.target.value : null)}>
            <option value="">Notiz</option>
            {MARK_GROUPS.map((g) => (
              <optgroup key={g.id} label={g.label}>
                {MARKS.filter((m) => m.group === g.id).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </optgroup>
            ))}
          </select>
          {mark !== null && <span className="chron-field-hint">{markDef(mark).hint}</span>}
        </label>
        <div className="chron-form-section">Zeitpunkt in der Welt</div>
        <WorldTimeFields cal={cal} value={time} onChange={setTime} />
        <label className="chron-field">
          <span>Session</span>
          <select className="input small" value={session} onChange={(e) => setSession(e.target.value)}>
            <option value="auto">Nach dem Zeitpunkt{autoSession ? ` – ${sessionLabel(autoSession)}` : at !== null ? ' – ohne Session' : ''}</option>
            {sessions.map((s) => <option key={s.id} value={s.id}>{sessionLabel(s)}</option>)}
            <option value="none">Ohne Session</option>
          </select>
          <span className="chron-field-hint">Richtet sich nach dem Zeitpunkt, solange du nichts wählst.</span>
        </label>
        <div className="chron-field">
          <span>Betrifft</span>
          {pages.length > 0 && (
            <div className="tlog-refs">
              {pages.map((p) => (
                <span key={p.id} className="tlog-page draft">
                  <PageIcon name={storyIcon(p)} size={13} /> {displayTitle(p)}
                  <button type="button" title="Verknüpfung lösen" aria-label={`Verknüpfung mit ${displayTitle(p)} lösen`} onClick={() => setPageIds(pageIds.filter((id) => id !== p.id))}><X size={12} /></button>
                </span>
              ))}
            </div>
          )}
          <PageSearch placeholder="Seite verknüpfen …" exclude={pageIds} onPick={(p) => setPageIds([...pageIds, p.id])} />
        </div>
      </div>
      <div className="dialog-actions chron-form-actions">
        <span className="chron-form-problem" role="status">{problem}</span>
        <button type="button" className="btn" onClick={onClose}>Abbrechen</button>
        <button type="button" className="btn primary" disabled={!canSave} onClick={save}>{earlier ? 'Nachtragen' : 'Festhalten'}</button>
      </div>
    </Dialog>
  );
}
