/**
 * Inventar der Gruppe: ein Feld „Suchen oder dazulegen“ wie auf dem Bogen, Kasse, Liste (Behälter mit eingerücktem
 * Inhalt), „Nehmen“ in der Zeile, Einzelheiten beim Antippen, Verlauf unten zum Aufklappen.
 */
import './css';
import { useEffect, useMemo, useState } from 'react';
import { countedName, itemSuggestions, ownItemMatches, submitItemChanges } from '../domain/itemSuggest';
import { addGroupItem, settlePurse, takeItem, type GroupItem } from '../domain/group';
import { addItemChanges, type CharChanges } from '../domain/sheet';
import { formatKg } from '../domain/sheetPlay';
import { ItemHits, ItemSearch } from '../sheet/Inventory';
import { itemLine, itemTitle, nestedItems, whenText } from './format';
import { GroupCoinsPanel } from './GroupCoins';
import { GroupItemPanel } from './GroupItemPanel';
import { useGroupActions } from './parts';
import type { GroupProps } from './types';

const LOG_STEP = 20;
/** Ein Zug, dessen eine Hälfte der Dienst ablehnt, ließe etwas verschwinden: dann lieber gar keiner. */
export const FULL_TEXT = 'Der Platz der Gruppe am Tisch ist voll – es wurde nichts verschoben. Kürzt erst lange Notizen oder alte Quests.';

export function GroupInventory(p: GroupProps & { active?: boolean }) {
  const { view, readOnly = false, active = true, char = null, rules = null } = p;
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [coins, setCoins] = useState(false);
  const a = useGroupActions(p, !active || open !== null || coins);
  // Anderer Bereich: das Fenster ist zu und geht beim Zurückkommen nicht von selbst wieder auf.
  useEffect(() => {
    if (active) return;
    setOpen(null);
    setCoins(false);
  }, [active]);
  const [logRows, setLogRows] = useState(LOG_STEP);
  const typed = query.trim();
  // „20 Fackeln“: gesucht wird „Fackeln“, dazugelegt werden 20.
  const { qty, name: q } = countedName(typed);
  const hits = useMemo(() => (readOnly ? [] : itemSuggestions(rules, q)), [readOnly, rules, q]);
  const byId = new Map(view.items.map((i) => [i.id, i]));
  const rows = q ? view.items.filter((i) => ownItemMatches(i, q)).map((item) => ({ item, depth: 0 })) : nestedItems(view.items);
  const now = Date.now();

  const add = (c: CharChanges, name: string) => {
    if (!Object.keys(c).length) return;
    if (a.act((g) => addGroupItem(g, c, qty > 1 ? qty : null, a.booker()), `${itemTitle({ name, qty })} ${qty > 1 ? 'liegen' : 'liegt'} jetzt bei der Gruppe`)) setQuery('');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  const take = (i: GroupItem, n: number): void => {
    const undo = char?.transfer((c, g) => takeItem(c, g, i.id, n, a.booker()));
    if (undo) a.tell(`${itemTitle({ name: i.name, qty: n })} ${n > 1 ? 'liegen' : 'liegt'} jetzt in deinem Inventar`, undo);
    else a.tell(view.room.state === 'full' ? FULL_TEXT : `${i.name} hat gerade jemand anders genommen.`);
  };

  return (
    <div className="gr-part">
      <ItemSearch
        query={query}
        onQuery={setQuery}
        readOnly={readOnly}
        onEnter={() => {
          if (!readOnly && q && (rows.length === 0 || qty > 1)) add(submitItemChanges(hits, q, p.newId()), hits.find((h) => h.exact)?.title ?? q);
        }}
      />
      {!q && (
        <div className="gr-purse">
          <span className="gr-purse-text">
            <span className="cs-muted">Gruppenkasse</span>
            <strong>{view.purseText === 'nichts' ? 'leer' : view.purseText}</strong>
          </span>
          {!readOnly && (
            <button type="button" className="cs-btn" onClick={() => setCoins(true)}>
              Einlegen oder ausgeben
            </button>
          )}
        </div>
      )}
      {!q && view.purseOver && <Settle text={view.purseOver.text} readOnly={readOnly} onSettle={() => a.commit((g) => settlePurse(g, a.booker()))} />}

      {view.items.length === 0 && !q && (
        <p className="gr-empty">
          Noch nichts in der Gruppe. {readOnly ? '' : 'Gib oben ein, was ihr gefunden habt.'}
          {char && !readOnly ? ' Oder leg etwas von dir hinein: auf dem Bogen im Inventar antippen, dann „In die Gruppe legen“.' : ''}
        </p>
      )}
      {rows.length > 0 && (
        <section aria-label="Gegenstände der Gruppe">
          <h3 className="cs-h gr-h">
            Gegenstände
            {view.weight > 0 && !q && <span className="cs-muted">zusammen {formatKg(view.weight)}</span>}
          </h3>
          <ul className="cs-plain gr-list">
            {rows.map(({ item: i, depth }) => (
              <li key={i.id} className="gr-item" style={depth ? { paddingLeft: Math.min(depth, 3) * 16 } : undefined}>
                <button type="button" className="gr-row" onClick={() => setOpen(i.id)}>
                  <span className="gr-row-main">
                    <span className="gr-row-title">{itemTitle(i)}</span>
                    <span className="gr-row-sub">{i.over ? i.over.text : itemLine(i, q && i.container ? (byId.get(i.container)?.name ?? '') : '')}</span>
                  </span>
                </button>
                {char && !readOnly && i.qty >= 1 && (
                  <button type="button" className="cs-btn gr-take" aria-label={`${i.name} zu mir nehmen`} onClick={() => take(i, 1)}>
                    Nehmen
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {q && readOnly && rows.length === 0 && <p className="gr-empty">Nichts gefunden.</p>}
      {q && !readOnly && <ItemHits hits={hits.map((h) => ({ ...h, title: itemTitle({ name: h.title, qty }) }))} query={itemTitle({ name: q, qty })} onAdd={(h) => add(h.add(p.newId()), hits.find((x) => x.key === h.key)?.title ?? h.title)} onOwn={() => add(addItemChanges(p.newId(), q), q)} />}

      {!q && view.log.length > 0 && (
        <details className="gr-fold">
          <summary>Verlauf</summary>
          <ul className="cs-plain gr-log">
            {view.log.slice(0, logRows).map((l) => (
              <li key={l.key}>
                <span className="gr-log-text">
                  {l.who && <strong>{l.who}</strong>} {l.text}
                  {l.note && <span className="cs-muted"> – {l.note}</span>}
                </span>
                <span className="gr-row-end">{whenText(l.at, now)}</span>
              </li>
            ))}
          </ul>
          {view.log.length > logRows && (
            <button type="button" className="cs-btn" onClick={() => setLogRows(logRows + LOG_STEP * 5)}>
              Älteres zeigen
            </button>
          )}
        </details>
      )}

      {open !== null && active && <GroupItemPanel p={p} a={a} item={byId.get(open) ?? null} onTake={take} onClose={() => setOpen(null)} />}
      {coins && active && <GroupCoinsPanel p={p} a={a} onClose={() => setCoins(false)} />}
      {a.toast}
    </div>
  );
}

/** Ruhiger Hinweis, wenn zwei dasselbe nahmen, mit „Ist geklärt“. */
export function Settle({ text, readOnly, onSettle }: { text: string; readOnly: boolean; onSettle: () => void }) {
  return (
    <p className="cs-notice gr-settle">
      <span>{text}. Sprecht euch kurz ab.</span>
      {!readOnly && (
        <button type="button" className="cs-btn" onClick={onSettle}>
          Ist geklärt
        </button>
      )}
    </p>
  );
}
