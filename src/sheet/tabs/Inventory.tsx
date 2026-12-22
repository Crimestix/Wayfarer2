/**
 * Reiter Inventar (Vorbild): getragenes Gewicht und Traglast, Münzen, ein Feld „Suchen oder dazulegen“,
 * Filter Alle/Am Körper/Behälter/Einstimmung/Eigenes, Tabelle Aktiv · Name+Art · Gewicht · Menge · Kosten · Hinweise, Behälter mit eigener Liste,
 * Einstimmung (höchstens 3, darüber nur ein Hinweis). Antippen des Namens öffnet das Gegenstandsfenster mit allen
 * Feldern. Gerechnet wird in domain/sheetPlay (play.inventory); hier wird nur gezeigt und gemeldet.
 */
import './Inventory.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { countable, countedName, itemSuggestions, ownItemMatches, submitItemChanges } from '../../domain/itemSuggest';
import { addItemChanges, itemChanges, type CharChanges } from '../../domain/sheet';
import { P } from '../../domain/charDoc';
import { isPack } from '../../domain/packs';
import { formatKg, itemPlayChanges, type InventoryRow } from '../../domain/sheetPlay';
import { Coins, ItemHits, ItemSearch, Qty } from '../Inventory';
import type { PartProps, SheetCtx } from '../parts/types';

type InvFilter = 'all' | 'equipment' | 'containers' | 'attunement' | 'other';
const FILTERS: readonly { key: InvFilter; label: string }[] = [
  { key: 'all', label: 'Alle' },
  { key: 'equipment', label: 'Am Körper' },
  { key: 'containers', label: 'Behälter' },
  { key: 'attunement', label: 'Einstimmung' },
  { key: 'other', label: 'Eigenes' },
];

/** Was ein Filter zeigt: Ausrüstung = am Körper, Behälter = Behälter und ihr Inhalt, Sonstiges = ohne Seite im Regelwerk. */
const inFilter = (r: InventoryRow, f: InvFilter): boolean => {
  switch (f) {
    case 'all':
      return true;
    case 'equipment':
      return r.container === null;
    case 'containers':
      return r.isContainer || r.container !== null;
    case 'attunement':
      return r.needsAttunement || r.item.attuned;
    case 'other':
      return r.page === null;
  }
};

const weightText = (r: InventoryRow): string => (r.weight === null && r.totalWeight === 0 ? '–' : formatKg(r.totalWeight));

export function InventoryTab({ s }: PartProps) {
  const { m, play, readOnly } = s;
  const inv = play.inventory;
  const [filter, setFilter] = useState<InvFilter>('all');
  const [query, setQuery] = useState('');
  // „20 Fackeln“: gesucht wird „Fackeln“, dazugelegt werden 20 (wie im Inventar der Gruppe).
  const { qty, name: q } = countedName(query);
  const byId = new Map(inv.rows.map((r) => [r.item.id, r]));
  const shown = inv.rows.filter((r) => (q ? ownItemMatches(r, q) : inFilter(r, filter)));
  const hits = useMemo(() => (readOnly ? [] : itemSuggestions(s.rules, q)), [readOnly, s.rules, q]);
  const add = (make: (id: string) => CharChanges, name: string) => {
    const id = s.newId();
    const c = make(id);
    if (!Object.keys(c).length) return;
    s.addItem(qty > 1 ? { ...c, [P.item(id, 'qty')]: qty } : c, { id, name, qty });
    setQuery('');
    // Tastatur zu, damit die neue Zeile zu sehen ist.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  // Neues ist immer zu sehen: Blendet der Filter es aus, gilt wieder „Alle“.
  const fresh = s.fresh === null ? undefined : byId.get(s.fresh);
  const hidden = fresh !== undefined && !inFilter(fresh, filter);
  useEffect(() => {
    if (hidden) setFilter('all');
  }, [hidden]);
  // Gruppen: am Körper, dann je Behälter mit Inhalt seine eigene Liste. Bei Suche und bei Einstimmung/Sonstiges flach.
  const flat = q !== '' || filter === 'attunement' || filter === 'other';
  const groups: { key: string; title: string; sub: string; rows: InventoryRow[] }[] = [];
  if (flat) groups.push({ key: 'flat', title: '', sub: '', rows: shown });
  else {
    if (filter !== 'containers') groups.push({ key: 'body', title: 'Am Körper', sub: '', rows: shown.filter((r) => r.container === null) });
    for (const c of inv.rows) {
      const kids = shown.filter((r) => r.container === c.item.id);
      if (!kids.length && !(filter === 'containers' && c.isContainer)) continue;
      const where = c.container ? byId.get(c.container)?.name : null;
      groups.push({ key: c.item.id, title: c.name || 'Behälter', sub: [where ? `in ${where}` : '', c.fixedWeight ? `wiegt immer ${formatKg(c.totalWeight)}` : `gesamt ${formatKg(c.totalWeight)}`].join(where ? ' · ' : ''), rows: kids });
    }
  }
  const pct = inv.capacity ? Math.min(100, Math.round((inv.carried / inv.capacity) * 100)) : 0;
  const over = inv.capacity !== null && inv.carried > inv.capacity;

  return (
    <div className="cs-inv">
      <ItemSearch query={query} onQuery={setQuery} readOnly={readOnly} onEnter={() => !readOnly && q && (shown.length === 0 || qty > 1) && add((id) => submitItemChanges(hits, q, id), hits.find((h) => h.exact)?.title ?? q)} />
      {!q && (
        <>
          <div className="cs-inv-load">
            <div className="cs-inv-load-line">
              <span>
                Getragen <strong>{formatKg(inv.carried)}</strong>
              </span>
              {inv.capacity !== null && <span className="cs-muted">Traglast {formatKg(inv.capacity)}</span>}
            </div>
            {inv.capacity !== null && (
              <div className={`cs-inv-bar${over ? ' cs-inv-over' : ''}`} role="meter" aria-label="Getragenes Gewicht" aria-valuemin={0} aria-valuemax={inv.capacity} aria-valuenow={inv.carried}>
                <span style={{ width: `${pct}%` }} />
              </div>
            )}
          </div>

          <Coins coins={m.coins} readOnly={readOnly} onChange={s.commit} />
          {!readOnly && (
            <button type="button" className="cs-btn cs-inv-coin-open" onClick={() => s.open({ kind: 'coins' })}>
              Einnehmen oder ausgeben
            </button>
          )}
          <div className="cs-seg cs-inv-filters" role="group" aria-label="Filter">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" className={`cs-seg-btn${filter === f.key ? ' cs-on' : ''}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
        </>
      )}

      {!q && filter === 'attunement' && (
        <p className={`cs-inv-attune${inv.attuned > inv.attuneMax ? ' cs-inv-over' : ''}`}>
          Eingestimmt: {inv.attuned} / {inv.attuneMax}
        </p>
      )}

      {q && !readOnly && shown.length === 0 ? null : inv.rows.length === 0 ? (
        <p className="cs-muted cs-empty">Noch nichts im Gepäck.</p>
      ) : shown.length === 0 && !(filter === 'containers' && groups.length) ? (
        <p className="cs-muted cs-empty">Nichts gefunden.</p>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="cs-inv-group" aria-label={g.title || 'Gegenstände'}>
            {g.title && (
              <h3 className="cs-h cs-inv-group-h">
                {g.title}
                {g.sub && <span className="cs-inv-group-sub">{g.sub}</span>}
              </h3>
            )}
            {g.rows.length === 0 ? (
              <p className="cs-muted cs-empty">{g.key === 'body' ? 'Nichts am Körper.' : 'Leer.'}</p>
            ) : (
              <InvTable s={s} rows={g.rows} containerName={(id) => byId.get(id)?.name ?? ''} showWhere={flat} />
            )}
          </section>
        ))
      )}

      {q && !readOnly && <ItemHits hits={qty > 1 ? hits.map((h) => ({ ...h, title: `${qty} × ${h.title}` })) : hits} query={qty > 1 ? `${qty} × ${q}` : q} onAdd={(h) => add(h.add, hits.find((x) => x.key === h.key)?.title ?? h.title)} onOwn={() => add((id) => addItemChanges(id, q), q)} />}

      {inv.hints.length > 0 && (
        <ul className="cs-inv-hints" aria-label="Hinweise zum Inventar">
          {inv.hints.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function InvTable({ s, rows, containerName, showWhere }: { s: SheetCtx; rows: InventoryRow[]; containerName: (id: string) => string; showWhere: boolean }) {
  return (
    <div className="cs-inv-table" role="table" aria-label="Gegenstände">
      <div className="cs-inv-tr cs-inv-head" role="row">
        <span role="columnheader" className="cs-inv-c-act">
          Aktiv
        </span>
        <span role="columnheader">Name</span>
        <span role="columnheader" className="cs-inv-c-wt">
          Gewicht
        </span>
        <span role="columnheader" className="cs-inv-c-qty">
          Menge
        </span>
        <span role="columnheader" className="cs-inv-c-cost">
          Kosten
        </span>
        <span role="columnheader" className="cs-inv-c-note">
          Hinweise
        </span>
      </div>
      {rows.map((r) => (
        <InvRow key={r.item.id} s={s} r={r} where={showWhere && r.container ? containerName(r.container) : ''} />
      ))}
    </div>
  );
}

function InvRow({ s, r, where }: { s: SheetCtx; r: InventoryRow; where: string }) {
  const { item } = r;
  const line = useRef<HTMLDivElement>(null);
  const fresh = s.fresh === item.id;
  useEffect(() => {
    // Unten macht der Bogen Platz für die Meldung (`cs-toast-room`) – sonst läge sie am Ende der Liste darüber.
    if (fresh) line.current?.scrollIntoView({ block: 'center' });
  }, [fresh]);
  const props = r.page ? s.rules?.page(r.page)?.item?.weapon?.properties ?? '' : '';
  // Was der Gegenstand bewirkt („RK +1 · Rettungswürfe +1“) und warum er gerade nicht wirkt – gerechnet in domain/sheetPlay.
  const fx = r.effect;
  const effectNote = fx ? [fx.summary ? (fx.double ? `${fx.summary} (gilt nicht doppelt)` : fx.active ? fx.summary : `${fx.summary} (wirkt nicht)`) : '', fx.hint ?? ''].filter(Boolean).join(' · ') : '';
  const note = [effectNote, item.note.trim(), props].filter(Boolean).join(' · ');
  const attunable = r.needsAttunement || item.attuned;
  const sub = [r.kindLabel || (r.page ? '' : 'Eigener Gegenstand'), r.armorText, where ? `in ${where}` : ''].filter(Boolean).join(' · ');
  return (
    <div ref={line} className={`cs-inv-tr${item.equipped ? ' cs-inv-equipped' : ''}${fresh ? ' cs-inv-fresh' : ''}`} role="row">
      <span role="cell" className="cs-inv-c-act">
        <button
          type="button"
          className={`cs-check${item.equipped ? ' cs-on' : ''}`}
          aria-pressed={item.equipped}
          aria-label={`${r.name}: angelegt`}
          title={item.equipped ? 'angelegt' : 'nicht angelegt'}
          disabled={s.readOnly}
          onClick={() => s.commit(itemChanges(item.id, { equipped: !item.equipped }))}
        />
      </span>
      <span role="cell" className="cs-inv-c-name">
        <button type="button" className="cs-link cs-inv-name" onClick={() => s.open({ kind: 'item', id: item.id })}>
          {r.name || 'Ohne Namen'}
        </button>
        <span className="cs-inv-sub">
          {sub}
          {attunable && (
            <button
              type="button"
              className={`cs-inv-att${item.attuned ? ' cs-on' : ''}`}
              aria-pressed={item.attuned}
              disabled={s.readOnly}
              title={item.attuned ? 'Einstimmung aufheben' : 'Einstimmen'}
              onClick={() => s.commit(itemPlayChanges(item.id, { attuned: !item.attuned }))}
            >
              {item.attuned ? 'eingestimmt' : 'Einstimmung'}
            </button>
          )}
          {!s.readOnly && isPack(item) && (
            <button type="button" className="cs-inv-att" aria-label={`${r.name} auspacken`} onClick={() => s.unpack(item.id)}>
              auspacken
            </button>
          )}
        </span>
        {(note || r.cost || r.totalWeight > 0) && <span className="cs-inv-sub cs-inv-note-narrow">{[weightText(r) === '–' ? '' : weightText(r), r.cost, note].filter(Boolean).join(' · ')}</span>}
      </span>
      <span role="cell" className="cs-inv-c-wt">
        {weightText(r)}
      </span>
      <span role="cell" className={`cs-inv-c-qty${countable(r, s.rules) ? '' : ' cs-inv-single'}`}>
        <Qty id={item.id} qty={item.qty} readOnly={s.readOnly} onChange={s.commit} />
      </span>
      <span role="cell" className="cs-inv-c-cost">
        {r.cost || '–'}
      </span>
      <span role="cell" className="cs-inv-c-note">
        {note}
      </span>
    </div>
  );
}
