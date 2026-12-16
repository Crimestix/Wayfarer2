/**
 * Bausteine des Inventars (Teil C): Münzen, „Gegenstand dazu“ (aus dem freigegebenen Regelwerk gesucht oder frei
 * benannt), Menge mit − und +, Entfernen mit Rückfrage (zweiter Druck). Was entfernt wird, bleibt in Weltwerk im
 * Verlauf der Figur. Der Reiter (tabs/Inventory.tsx) und das Gegenstandsfenster (tabs/ItemPanel.tsx) setzen sie zusammen.
 */
import { Minus, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { RulesLookup, RulesPage } from '../domain/rulesPackage';
import { addItemChanges, coinChanges, itemChanges, parseAmount, type CharChanges, type SheetModel } from '../domain/sheet';
import { addFromRulesChanges, formatKg } from '../domain/sheetPlay';
import { SheetInput } from './SheetInput';

const isAmountOrEmpty = (raw: string): boolean => raw.trim() === '' || parseAmount(raw) !== null;

/** Fünf Münzsorten (KM, SM, EM, GM, PM) nebeneinander. */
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
            accept={isAmountOrEmpty}
            onCommit={(raw) => onChange(coinChanges(c.key, raw))}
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

/** Höchstens so viele Vorschläge aus dem Regelwerk. */
const SUGGEST_MAX = 8;


/**
 * „Gegenstand dazu“: Tippen sucht unter den freigegebenen Gegenständen (Titel und Zweitnamen); ein Vorschlag übernimmt
 * die Seite (Gewicht, Kosten, Regeltext), Enter bzw. „Frei dazu“ legt einen Gegenstand nur mit dem Namen an.
 */
export function AddItem({ rules, newId, onChange }: { rules: RulesLookup | null; newId: () => string; onChange: (c: CharChanges) => void }) {
  const [name, setName] = useState('');
  const items = useMemo(() => (rules ? rules.all().filter((p) => p.item) : []), [rules]);
  const q = name.trim().toLocaleLowerCase('de');
  const hits = useMemo(() => {
    if (q.length < 2) return [];
    const starts: RulesPage[] = [];
    const inner: RulesPage[] = [];
    for (const p of items) {
      const names = [p.title, ...(p.aliases ?? [])].map((x) => x.toLocaleLowerCase('de'));
      if (names.some((x) => x.startsWith(q))) starts.push(p);
      else if (names.some((x) => x.includes(q))) inner.push(p);
    }
    const byTitle = (a: RulesPage, b: RulesPage) => a.title.localeCompare(b.title, 'de');
    return [...starts.sort(byTitle), ...inner.sort(byTitle)].slice(0, SUGGEST_MAX);
  }, [items, q]);

  const done = (c: CharChanges) => {
    if (!Object.keys(c).length) return;
    onChange(c);
    setName('');
  };

  return (
    <div className="cs-inv-add">
      <form
        className="cs-inv-add-row"
        onSubmit={(e) => {
          e.preventDefault();
          done(addItemChanges(newId(), name));
        }}
      >
        <Search className="cs-inv-add-icon" size={15} aria-hidden />
        <input
          className="cs-field"
          type="text"
          value={name}
          placeholder={items.length ? 'Suchen oder frei benennen' : 'Neuer Gegenstand'}
          aria-label="Gegenstand dazu"
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="cs-btn" disabled={name.trim() === ''} title="Nur mit diesem Namen anlegen">
          <Plus size={16} aria-hidden /> {hits.length ? 'Frei dazu' : 'Dazu'}
        </button>
      </form>
      {hits.length > 0 && (
        <ul className="cs-inv-hits" aria-label="Gegenstände im Regelwerk">
          {hits.map((p) => (
            <li key={p.id}>
              <button type="button" className="cs-inv-hit" onClick={() => done(addFromRulesChanges(newId(), p))}>
                <span className="cs-inv-hit-name">{p.title}</span>
                <span className="cs-inv-hit-meta">{[p.item?.cost, p.item?.weight !== undefined ? formatKg(p.item.weight) : ''].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
