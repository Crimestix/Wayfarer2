/**
 * Einfaches Inventar: Name, Menge, angelegt – dazu die Münzen. Entfernen fragt einmal nach (zweiter Druck), und was
 * entfernt wird, bleibt in Weltwerk im Verlauf der Figur.
 */
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CharEntries, InventoryItem } from '../domain/charDoc';
import { addItemChanges, coinChanges, itemChanges, parseAmount, removeItemChanges, type CharChanges, type SheetModel } from '../domain/sheet';
import { SheetInput } from './SheetInput';

export interface InventoryProps {
  items: readonly InventoryItem[];
  coins: SheetModel['coins'];
  entries: CharEntries;
  readOnly?: boolean;
  newId: () => string;
  onChange: (changes: CharChanges) => void;
}

const isAmountOrEmpty = (raw: string): boolean => raw.trim() === '' || parseAmount(raw) !== null;

export function Inventory({ items, coins, entries, readOnly, newId, onChange }: InventoryProps) {
  const [name, setName] = useState('');
  const commit = (c: CharChanges) => {
    if (Object.keys(c).length) onChange(c);
  };
  const add = () => {
    const c = addItemChanges(newId(), name);
    if (Object.keys(c).length) {
      onChange(c);
      setName('');
    }
  };

  return (
    <div className="cs-inventory">
      <div className="cs-coins" role="group" aria-label="Münzen">
        {coins.map((c) => (
          <label key={c.key} className="cs-coin" title={c.name}>
            <span>{c.label}</span>
            <SheetInput
              className="cs-field cs-num"
              value={c.amount ? String(c.amount) : ''}
              label={c.name}
              inputMode="numeric"
              placeholder="0"
              readOnly={readOnly}
              accept={isAmountOrEmpty}
              onCommit={(raw) => commit(coinChanges(c.key, raw))}
            />
          </label>
        ))}
      </div>

      {items.length === 0 && <p className="cs-muted cs-empty">Noch nichts im Gepäck.</p>}
      <ul className="cs-items">
        {items.map((it) => (
          <ItemRow key={it.id} item={it} readOnly={readOnly} onChange={commit} onRemove={() => commit(removeItemChanges(entries, it.id))} />
        ))}
      </ul>

      {!readOnly && (
        <form
          className="cs-add"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            className="cs-field"
            type="text"
            value={name}
            placeholder="Neuer Gegenstand"
            aria-label="Neuer Gegenstand"
            enterKeyHint="done"
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="cs-btn" disabled={name.trim() === ''}>
            <Plus size={16} aria-hidden /> Dazu
          </button>
        </form>
      )}
    </div>
  );
}

function ItemRow({ item, readOnly, onChange, onRemove }: { item: InventoryItem; readOnly?: boolean; onChange: (c: CharChanges) => void; onRemove: () => void }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 3000);
    return () => clearTimeout(t);
  }, [asking]);

  return (
    <li className={`cs-item${item.equipped ? ' cs-equipped' : ''}`}>
      <button
        type="button"
        className={`cs-check${item.equipped ? ' cs-on' : ''}`}
        aria-pressed={item.equipped}
        aria-label="angelegt"
        title={item.equipped ? 'angelegt' : 'nicht angelegt'}
        disabled={readOnly}
        onClick={() => onChange(itemChanges(item.id, { equipped: !item.equipped }))}
      />
      <SheetInput
        className="cs-field cs-item-name"
        value={item.name}
        label="Name des Gegenstands"
        readOnly={readOnly}
        accept={(raw) => raw.trim() !== ''}
        onCommit={(raw) => onChange(itemChanges(item.id, { name: raw }))}
      />
      <div className="cs-qty" role="group" aria-label="Menge">
        {!readOnly && (
          <button type="button" className="cs-icon" aria-label="eins weniger" disabled={item.qty <= 0} onClick={() => onChange(itemChanges(item.id, { qty: item.qty - 1 }))}>
            <Minus size={14} aria-hidden />
          </button>
        )}
        <span className="cs-qty-n">{item.qty}</span>
        {!readOnly && (
          <button type="button" className="cs-icon" aria-label="eins mehr" onClick={() => onChange(itemChanges(item.id, { qty: item.qty + 1 }))}>
            <Plus size={14} aria-hidden />
          </button>
        )}
      </div>
      {!readOnly &&
        (asking ? (
          <button type="button" className="cs-btn cs-danger" onClick={onRemove}>
            Entfernen
          </button>
        ) : (
          <button type="button" className="cs-icon" aria-label="Gegenstand entfernen" onClick={() => setAsking(true)}>
            <Trash2 size={15} aria-hidden />
          </button>
        ))}
    </li>
  );
}
