/**
 * Seitenfenster eines Gegenstands (Vorbild): Name, Art, Menge, angelegt, eingestimmt, Gewicht je Stück, Kosten,
 * Behälter, Notiz, Regeltext, Entfernen. Eigene Werte (Gewicht, Kosten) gehen vor denen der Seite; leer = wieder aus
 * der Seite. Jede Eingabe schreibt sofort.
 */
import { itemChanges, removeItemChanges } from '../../domain/sheet';
import { choiceChanges, toggleChoiceChanges } from '../../domain/character';
import { pickedBonus } from '../../domain/itemBase';
import { containerChoices, formatKg, itemBaseCandidates, itemBaseChanges, itemPlayChanges, ownItemChanges, parseWeight } from '../../domain/sheetPlay';
import { isPack } from '../../domain/packs';
import { MoveItems } from '../../group/parts';
import { Panel } from '../parts/Panel';
import type { PanelProps, SheetCtx } from '../parts/types';
import { SheetInput } from '../SheetInput';
import { Qty, RemoveButton } from '../Inventory';

const weightInput = (kg: number | null): string => (kg === null ? '' : String(kg).replace('.', ','));

export function ItemPanel({ s, req }: PanelProps<'item'>) {
  const row = s.play.inventory.rows.find((x) => x.item.id === req.id);
  if (!row) {
    return (
      <Panel title="Gegenstand" onClose={s.close}>
        <p className="cs-muted">Diesen Gegenstand gibt es nicht mehr.</p>
      </Panel>
    );
  }
  const { item } = row;
  const ro = s.readOnly;
  const info = row.page ? s.rules?.page(row.page)?.item : undefined;
  const pageWeight = info?.weight ?? null;
  const choices = containerChoices(s.play.inventory.rows, item.id);
  const fx = row.effect;
  const drink = s.play.combat.actions.find((a) => a.consume?.id === item.id && a.heal);
  const sub = [row.kindLabel, row.armorText, info?.weapon?.properties, row.needsAttunement ? 'braucht Einstimmung' : ''].filter(Boolean).join(' · ');

  return (
    <Panel title={row.name || 'Gegenstand'} sub={sub || undefined} onClose={s.close}>
      <div className="cs-inv-form">
        {drink?.page && !ro && (
          <button type="button" className="cs-btn cs-inv-drink" onClick={() => s.open({ kind: 'heal', page: drink.page!, title: drink.title })}>
            Trinken …
          </button>
        )}
        {!ro && isPack(item) && (
          <button type="button" className="cs-btn cs-inv-drink" onClick={() => s.unpack(item.id)}>
            Auspacken
          </button>
        )}
        {s.toGroup && !ro && <MoveItems have={item.qty} label="In die Gruppe legen" onMove={(n) => s.toGroup?.item(item.id, n, row.name || 'Gegenstand')} />}
        <label className="cs-inv-form-row">
          <span>Name</span>
          <SheetInput className="cs-field" value={item.name} label="Name" readOnly={ro} accept={(raw) => raw.trim() !== ''} onCommit={(raw) => s.commit(itemChanges(item.id, { name: raw }))} />
        </label>
        <div className="cs-inv-form-row">
          <span>Menge</span>
          <Qty id={item.id} qty={item.qty} readOnly={ro} onChange={s.commit} />
        </div>
        <div className="cs-inv-form-row">
          <span>Angelegt</span>
          <button type="button" className={`cs-check${item.equipped ? ' cs-on' : ''}`} aria-pressed={item.equipped} aria-label="angelegt" disabled={ro} onClick={() => s.commit(itemChanges(item.id, { equipped: !item.equipped }))} />
        </div>
        <div className="cs-inv-form-row">
          <span>Eingestimmt</span>
          <button type="button" className={`cs-check${item.attuned ? ' cs-on' : ''}`} aria-pressed={item.attuned} aria-label="eingestimmt" disabled={ro} onClick={() => s.commit(itemPlayChanges(item.id, { attuned: !item.attuned }))} />
          <span className="cs-muted cs-inv-form-note">
            {s.play.inventory.attuned} / {s.play.inventory.attuneMax}
          </span>
        </div>
        {fx && (
          <p className={`cs-inv-form-note${fx.active ? '' : ' cs-muted'}`}>
            {fx.summary ? `${fx.double ? 'Wirkt nicht doppelt' : fx.active ? 'Wirkt' : 'Wirkt nicht'}: ${fx.summary}` : fx.active ? 'Wirkt' : 'Wirkt nicht'}
            {fx.hint ? ` – ${fx.hint}` : ''}
          </p>
        )}
        {info?.kind === 'magic' && !fx && !drink && !row.fixedWeight && <p className="cs-inv-form-note cs-muted">Rechnet nicht mit – die Wirkung bitte selbst beachten.</p>}
        {row.page === null && s.rules && <CountsAs s={s} id={item.id} base={item.base ?? null} bonus={pickedBonus(item.picks)} />}
        {row.page !== null && fx?.baseKind && (
          <label className="cs-inv-form-row">
            <span>{fx.baseKind === 'weapon' ? 'Grundwaffe' : fx.baseKind === 'shield' ? 'Schild' : 'Grundrüstung'}</span>
            <select className="cs-field cs-inv-select" value={fx.base ?? ''} disabled={ro} onChange={(e) => s.commit(itemBaseChanges(item.id, e.target.value || null))}>
              <option value="">– wählen –</option>
              <BaseOptions list={itemBaseCandidates(s.rules, fx.baseKind, info?.category)} />
            </select>
          </label>
        )}
        {row.page !== null && fx?.assumedBase && <p className="cs-muted cs-inv-form-note">Bis zur Wahl gilt: {s.rules?.page(fx.assumedBase)?.title}.</p>}
        {fx?.choices.map((c) =>
          c.count === 1 ? (
            <label key={c.path} className="cs-inv-form-row">
              <span>{c.choice.label || 'Wahl'}</span>
              <select className="cs-field cs-inv-select" value={c.picked[0] ?? ''} disabled={ro} onChange={(e) => s.commit(choiceChanges(c.path, e.target.value ? [e.target.value] : []))}>
                <option value="">– wählen –</option>
                {c.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div key={c.path} className="cs-inv-form-row">
              <span>{c.choice.label || 'Wahl'}</span>
              <span className="cs-inv-form-note">
                {c.options.map((o) => (
                  <button key={o.id} type="button" className={`cs-inv-att${c.picked.includes(o.id) ? ' cs-on' : ''}`} aria-pressed={c.picked.includes(o.id)} disabled={ro} onClick={() => s.commit(toggleChoiceChanges(c, o.id))}>
                    {o.label}
                  </button>
                ))}
              </span>
            </div>
          ),
        )}
        <label className="cs-inv-form-row">
          <span>Gewicht je Stück</span>
          <SheetInput
            className="cs-field"
            value={weightInput(item.weight)}
            label="Gewicht je Stück in kg"
            inputMode="decimal"
            placeholder={pageWeight !== null ? `${formatKg(pageWeight)} (Regelwerk)` : 'kg'}
            readOnly={ro}
            accept={(raw) => parseWeight(raw) !== undefined}
            onCommit={(raw) => {
              const w = parseWeight(raw);
              if (w !== undefined) s.commit(itemPlayChanges(item.id, { weight: w }));
            }}
          />
        </label>
        <label className="cs-inv-form-row">
          <span>Kosten</span>
          <SheetInput className="cs-field" value={item.cost} label="Kosten" placeholder={info?.cost ? `${info.cost} (Regelwerk)` : 'z. B. 15 GM'} readOnly={ro} onCommit={(raw) => s.commit(itemPlayChanges(item.id, { cost: raw }))} />
        </label>
        <div className="cs-inv-form-row">
          <span>Ist ein Behälter</span>
          <button
            type="button"
            className={`cs-check${row.isContainer ? ' cs-on' : ''}`}
            aria-pressed={row.isContainer}
            aria-label="ist ein Behälter"
            disabled={ro}
            onClick={() => s.commit(itemPlayChanges(item.id, { box: !row.isContainer }))}
          />
          {item.box !== undefined && !ro && (
            <button type="button" className="cs-link cs-inv-form-note" onClick={() => s.commit(itemPlayChanges(item.id, { box: null }))}>
              nach Name
            </button>
          )}
        </div>
        <label className="cs-inv-form-row">
          <span>Liegt in</span>
          <select className="cs-field cs-inv-select" value={row.container ?? ''} disabled={ro} onChange={(e) => s.commit(itemPlayChanges(item.id, { container: e.target.value || null }))}>
            <option value="">am Körper</option>
            {choices.map((c) => (
              <option key={c.item.id} value={c.item.id}>
                {c.item.name || 'Behälter'}
              </option>
            ))}
          </select>
        </label>
        {choices.length === 0 && <p className="cs-muted cs-inv-form-note">Behälter (Rucksack, Beutel, Truhe …) erscheinen hier, sobald sie im Inventar stehen.</p>}
        <p className="cs-muted cs-inv-form-note">
          Gesamt {formatKg(row.totalWeight)}
          {row.cost ? ` · Kosten ${row.cost}` : ''}
        </p>
        <label className="cs-inv-form-col">
          <span>Notiz</span>
          <SheetInput className="cs-field cs-inv-note-input" value={item.note} label="Notiz" placeholder="Eigene Notiz" multiline readOnly={ro} idleMs={1000} onCommit={(raw) => s.commit(itemChanges(item.id, { note: raw }))} />
        </label>
      </div>

      {row.page && s.ruleText && <div className="cs-inv-rule">{s.ruleText(row.page)}</div>}

      {!ro && (
        <div className="cs-inv-form-end">
          <RemoveButton
            onRemove={() => {
              s.commit(removeItemChanges(s.entries, item.id));
              s.close();
            }}
          />
        </div>
      )}
    </Panel>
  );
}

/** Grundgegenstände: was laut Kategorie passt zuerst, der Rest unter „Andere“. */
function BaseOptions({ list }: { list: readonly { id: string; title: string; fits: boolean }[] }) {
  const option = (b: { id: string; title: string }) => (
    <option key={b.id} value={b.id}>
      {b.title}
    </option>
  );
  const others = list.filter((b) => !b.fits);
  return (
    <>
      {list.filter((b) => b.fits).map(option)}
      {others.length > 0 && <optgroup label="Andere">{others.map(option)}</optgroup>}
    </>
  );
}

const COUNTS_AS = [
  { kind: 'weapon', label: 'Waffen' },
  { kind: 'armor', label: 'Rüstungen' },
  { kind: 'shield', label: 'Schilde' },
] as const;

/** Eigener Gegenstand: zählt als eine Waffe, eine Rüstung oder ein Schild des Regelwerks, auf Wunsch magisch +1 bis +3. */
function CountsAs({ s, id, base, bonus }: { s: SheetCtx; id: string; base: string | null; bonus: number }) {
  return (
    <>
      <label className="cs-inv-form-row">
        <span>Zählt als</span>
        <select className="cs-field cs-inv-select" value={base ?? ''} disabled={s.readOnly} onChange={(e) => s.commit(ownItemChanges(id, { base: e.target.value || null }))}>
          <option value="">nur ein Gegenstand</option>
          {COUNTS_AS.map((k) => (
            <optgroup key={k.kind} label={k.label}>
              {itemBaseCandidates(s.rules, k.kind).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {base && (
        <div className="cs-inv-form-row">
          <span>Magisch</span>
          <div className="cs-seg" role="group" aria-label="Magischer Bonus">
            {[0, 1, 2, 3].map((n) => (
              <button key={n} type="button" className={`cs-seg-btn${bonus === n ? ' cs-on' : ''}`} aria-pressed={bonus === n} disabled={s.readOnly} onClick={() => s.commit(ownItemChanges(id, { bonus: n }))}>
                {n === 0 ? 'nein' : `+${n}`}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
