/**
 * Bausteine des Inventars (Teil C): Münzen, ein Feld „Suchen oder dazulegen“ mit den Treffern des Regelwerks, Menge mit − und +, Entfernen mit Rückfrage (zweiter Druck). Was entfernt wird, bleibt in Weltwerk im
 * Verlauf der Figur. Der Reiter (tabs/Inventory.tsx) und das Gegenstandsfenster (tabs/ItemPanel.tsx) setzen sie zusammen.
 */
import { Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ItemSuggestion } from '../domain/itemSuggest';
import { coinChanges, itemChanges, parseAmount, type CharChanges, type SheetModel } from '../domain/sheet';
import { SheetInput } from './SheetInput';

/** Fünf Münzsorten (KM, SM, EM, GM, PM) nebeneinander; „+5“ und „−3“ rechnen auf den heutigen Stand. */
export function Coins({ coins, readOnly, onChange }: { coins: SheetModel['coins']; readOnly?: boolean; onChange: (c: CharChanges) => void }) {
  return (
    <div className="cs-inv-coins" role="group" aria-label="Münzen">
      {coins.map((c) => (
        <label key={c.key} className="cs-inv-coin" title={c.name}>
          <span className="cs-inv-coin-label">{c.label}</span>
          <SheetInput
            className="cs-field cs-num"
            value={c.amount ? String(c.amount) : ''}
            label={c.name}
            inputMode="numeric"
            placeholder="0"
            readOnly={readOnly}
            accept={(raw) => raw.trim() === '' || parseAmount(raw, c.amount) !== null}
            onCommit={(raw) => onChange(coinChanges(c.key, raw, c.amount))}
          />
        </label>
      ))}
    </div>
  );
}

/** Menge mit − und + (große Daumenflächen). */
export function Qty({ id, qty, readOnly, onChange }: { id: string; qty: number; readOnly?: boolean; onChange: (c: CharChanges) => void }) {
  return (
    <div className="cs-inv-qty" role="group" aria-label="Menge">
      {!readOnly && (
        <button type="button" className="cs-icon" aria-label="eins weniger" disabled={qty <= 0} onClick={() => onChange(itemChanges(id, { qty: qty - 1 }))}>
          <Minus size={14} aria-hidden />
        </button>
      )}
      <span className="cs-inv-qty-n">{qty}</span>
      {!readOnly && (
        <button type="button" className="cs-icon" aria-label="eins mehr" onClick={() => onChange(itemChanges(id, { qty: qty + 1 }))}>
          <Plus size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Entfernen: erster Druck fragt, zweiter entfernt (nach 3 s ohne Druck gilt die Frage nicht mehr). */
export function RemoveButton({ onRemove, label = 'Gegenstand entfernen' }: { onRemove: () => void; label?: string }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 3000);
    return () => clearTimeout(t);
  }, [asking]);
  return asking ? (
    <button type="button" className="cs-btn cs-danger" onClick={onRemove}>
      Wirklich entfernen
    </button>
  ) : (
    <button type="button" className="cs-btn" aria-label={label} onClick={() => setAsking(true)}>
      <Trash2 size={15} aria-hidden /> Entfernen
    </button>
  );
}

/**
 * EIN Feld für beides, „Suchen oder dazulegen“: Der Reiter filtert damit die eigenen Sachen, `ItemHits` zeigt darunter
 * die Gegenstände des Regelwerks. Enter nimmt einen genau passenden Gegenstand; kennt das Regelwerk nichts dazu, legt es
 * einen eigenen mit diesem Namen an.
 */
export function ItemSearch({ query, onQuery, onEnter, readOnly }: { query: string; onQuery: (q: string) => void; onEnter: () => void; readOnly?: boolean }) {
  const label = readOnly ? 'Im Inventar suchen' : 'Suchen oder dazulegen';
  return (
    <form
      className="cs-inv-search"
      onSubmit={(e) => {
        e.preventDefault();
        onEnter();
      }}
    >
      <Search className="cs-inv-search-icon" size={15} aria-hidden />
      <input className="cs-field" type="text" value={query} placeholder={label} aria-label={label} enterKeyHint="done" autoComplete="off" onChange={(e) => onQuery(e.target.value)} />
      {query && (
        <button type="button" className="cs-icon" aria-label="Suche leeren" onClick={() => onQuery('')}>
          <X size={15} aria-hidden />
        </button>
      )}
    </form>
  );
}

/** Treffer im Regelwerk und zuletzt „als eigenen Gegenstand“. */
export function ItemHits({ hits, query, onAdd, onOwn }: { hits: readonly ItemSuggestion[]; query: string; onAdd: (hit: ItemSuggestion) => void; onOwn: () => void }) {
  return (
    <section className="cs-inv-add" aria-label="Dazulegen">
      <h3 className="cs-h">Dazulegen</h3>
      <ul className="cs-inv-hits">
        {hits.map((h) => (
          <li key={h.key}>
            <button type="button" className="cs-inv-hit" onClick={() => onAdd(h)}>
              <Plus size={15} aria-hidden />
              <span className="cs-inv-hit-name">{h.title}</span>
              <span className="cs-inv-hit-meta">{h.meta}</span>
            </button>
          </li>
        ))}
        <li>
          <button type="button" className="cs-inv-hit" onClick={onOwn}>
            <Plus size={15} aria-hidden />
            <span className="cs-inv-hit-name">„{query.trim()}“</span>
            <span className="cs-inv-hit-meta">eigener Gegenstand</span>
          </button>
        </li>
      </ul>
    </section>
  );
}
