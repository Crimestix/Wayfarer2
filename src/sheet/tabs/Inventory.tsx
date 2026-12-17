/**
 * Reiter Inventar (Vorbild): getragenes Gewicht und Traglast, Münzen, Suche, Filter Alle/Ausrüstung/Behälter/
 * Einstimmung/Sonstiges, Tabelle Aktiv · Name+Art · Gewicht · Menge · Kosten · Hinweise, Behälter mit eigener Liste,
 * Einstimmung (höchstens 3, darüber nur ein Hinweis). Antippen des Namens öffnet das Gegenstandsfenster mit allen
 * Feldern. Gerechnet wird in domain/sheetPlay (play.inventory); hier wird nur gezeigt und gemeldet.
 */
import './Inventory.css';
import { X } from 'lucide-react';
import { useState } from 'react';
import { itemChanges } from '../../domain/sheet';
import { ATTUNE_MAX, formatKg, itemPlayChanges, type InventoryRow } from '../../domain/sheetPlay';
import { AddItem, Coins, Qty } from '../Inventory';
import type { PartProps, SheetCtx } from '../parts/types';

type InvFilter = 'all' | 'equipment' | 'containers' | 'attunement' | 'other';
const FILTERS: readonly { key: InvFilter; label: string }[] = [
  { key: 'all', label: 'Alle' },
  { key: 'equipment', label: 'Ausrüstung' },
  { key: 'containers', label: 'Behälter' },
  { key: 'attunement', label: 'Einstimmung' },
  { key: 'other', label: 'Sonstiges' },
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

const matches = (r: InventoryRow, q: string): boolean => q === '' || `${r.item.name} ${r.kindLabel} ${r.item.note}`.toLocaleLowerCase('de').includes(q);

const weightText = (r: InventoryRow): string => (r.weight === null && r.totalWeight === 0 ? '–' : formatKg(r.totalWeight));

export function InventoryTab({ s }: PartProps) {
  const { m, play, readOnly } = s;
  const inv = play.inventory;
  const [filter, setFilter] = useState<InvFilter>('all');
  const [query, setQuery] = useState('');
  const q = query.trim().toLocaleLowerCase('de');
  const byId = new Map(inv.rows.map((r) => [r.item.id, r]));
  const shown = inv.rows.filter((r) => inFilter(r, filter) && matches(r, q));
  // Gruppen: am Körper, dann je Behälter mit Inhalt seine eigene Liste. Bei Suche und bei Einstimmung/Sonstiges flach.
  const flat = q !== '' || filter === 'attunement' || filter === 'other';
  const groups: { key: string; title: string; sub: string; rows: InventoryRow[] }[] = [];
  if (flat) groups.push({ key: 'flat', title: '', sub: '', rows: shown });
  else {
    if (filter !== 'containers') groups.push({ key: 'body', title: 'Am Körper', sub: '', rows: shown.filter((r) => r.container === null) });
    for (const c of inv.rows) {
      const kids = shown.filter((r) => r.container === c.item.id);
      if (!kids.length && !(filter === 'containers' && c.isContainer)) continue;
      const where = c.container ? byId.get(c.container)?.item.name : null;
      groups.push({ key: c.item.id, title: c.item.name || 'Behälter', sub: [where ? `in ${where}` : '', `gesamt ${formatKg(c.totalWeight)}`].join(where ? ' · ' : ''), rows: kids });
    }
  }
  const pct = inv.capacity ? Math.min(100, Math.round((inv.carried / inv.capacity) * 100)) : 0;
  const over = inv.capacity !== null && inv.carried > inv.capacity;

  return (
    <div className="cs-inv">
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

      <div className="cs-inv-tools">
        <label className="cs-inv-search">
          <input className="cs-field" type="search" value={query} placeholder="Im Inventar suchen" aria-label="Im Inventar suchen" autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button type="button" className="cs-icon" aria-label="Suche leeren" onClick={() => setQuery('')}>
              <X size={15} aria-hidden />
            </button>
          )}
        </label>
        <div className="cs-seg cs-inv-filters" role="group" aria-label="Filter">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" className={`cs-seg-btn${filter === f.key ? ' cs-on' : ''}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {filter === 'attunement' && (
        <p className={`cs-inv-attune${inv.attuned > ATTUNE_MAX ? ' cs-inv-over' : ''}`}>
          Eingestimmt: {inv.attuned} / {ATTUNE_MAX}
        </p>
      )}

      {inv.rows.length === 0 ? (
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
              <InvTable s={s} rows={g.rows} containerName={(id) => byId.get(id)?.item.name ?? ''} showWhere={flat} />
            )}
          </section>
        ))
      )}

      {!readOnly && <AddItem rules={s.rules} newId={s.newId} onChange={s.commit} />}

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
  const props = r.page ? s.rules?.page(r.page)?.item?.weapon?.properties ?? '' : '';
  // Was der Gegenstand bewirkt („RK +1 · Rettungswürfe +1“) und warum er gerade nicht wirkt – gerechnet in domain/sheetPlay.
  const fx = r.effect;
  const effectNote = fx ? [fx.summary ? (fx.active ? fx.summary : `${fx.summary} (wirkt nicht)`) : '', fx.hint ?? ''].filter(Boolean).join(' · ') : '';
  const note = [effectNote, item.note.trim(), props].filter(Boolean).join(' · ');
  const attunable = r.needsAttunement || item.attuned;
  const sub = [r.kindLabel || (r.page ? '' : 'Eigener Gegenstand'), r.armorText, where ? `in ${where}` : ''].filter(Boolean).join(' · ');
  return (
    <div className={`cs-inv-tr${item.equipped ? ' cs-inv-equipped' : ''}`} role="row">
      <span role="cell" className="cs-inv-c-act">
        <button
          type="button"
          className={`cs-check${item.equipped ? ' cs-on' : ''}`}
          aria-pressed={item.equipped}
          aria-label={`${item.name}: angelegt`}
          title={item.equipped ? 'angelegt' : 'nicht angelegt'}
          disabled={s.readOnly}
          onClick={() => s.commit(itemChanges(item.id, { equipped: !item.equipped }))}
        />
      </span>
      <span role="cell" className="cs-inv-c-name">
        <button type="button" className="cs-link cs-inv-name" onClick={() => s.open({ kind: 'item', id: item.id })}>
          {item.name || 'Ohne Namen'}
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
        </span>
        {(note || r.cost) && <span className="cs-inv-sub cs-inv-note-narrow">{[r.cost, note].filter(Boolean).join(' · ')}</span>}
      </span>
      <span role="cell" className="cs-inv-c-wt">
        {weightText(r)}
      </span>
      <span role="cell" className="cs-inv-c-qty">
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
