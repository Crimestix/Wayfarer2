/** Einzelheiten eines Gegenstands der Gruppe: „Zu mir nehmen“, Menge, wer ihn trägt, wo er liegt, Notiz, eigene Werte, Regeltext. */
import { dropGroupItem, editGroupItem, GP, joinItems, joinTargets, setItemQty, settleItem, type GroupItem } from '../domain/group';
import { containerChoices, formatKg, parseWeight } from '../domain/sheetPlay';
import type { CharChanges } from '../domain/sheet';
import { RemoveButton } from '../sheet/Inventory';
import { Panel } from '../sheet/parts/Panel';
import { SheetInput } from '../sheet/SheetInput';
import { itemTitle } from './format';
import { Settle } from './GroupInventory';
import { Line } from './GroupQuests';
import { MoveItems, Stepper, TextNote, type GroupActions } from './parts';
import type { GroupProps } from './types';

export function GroupItemPanel({ p, a, item, onTake, onClose }: { p: GroupProps; a: GroupActions; item: GroupItem | null; onTake: (item: GroupItem, n: number) => void; onClose: () => void }) {
  if (!item) {
    return (
      <Panel title="Gegenstand" onClose={onClose}>
        <p className="cs-muted">Das liegt nicht mehr bei der Gruppe.</p>
      </Panel>
    );
  }
  const { id } = item;
  const ro = p.readOnly ?? false;
  const info = item.page ? p.rules?.page(item.page)?.item : undefined;
  const boxes = containerChoices(p.view.items, id);
  const same = ro || !p.entries ? [] : joinTargets(p.entries, id, p.rules ?? null);
  const edit = (change: Parameters<typeof editGroupItem>[1]) => a.commit(() => editGroupItem(id, change));
  return (
    <Panel title={itemTitle(item)} sub={[item.kindLabel, item.armorText, item.totalWeight > 0 ? formatKg(item.totalWeight) : '', item.cost].filter(Boolean).join(' · ')} onClose={onClose}>
      <div className="gr-form">
        {item.over && <Settle text={item.over.text} readOnly={ro} onSettle={() => a.commit((g) => settleItem(g, id, a.booker()))} />}
        {p.char && !ro && (
          <MoveItems
            have={item.qty}
            label="Zu mir nehmen"
            onMove={(n) => {
              if (n >= item.qty) onClose();
              onTake(item, n);
            }}
          />
        )}
        <Line label="Name" value={item.item.name || item.name} placeholder="Name" readOnly={ro} onCommit={(name) => name.trim() && edit({ name })} />
        <div className="cs-inv-form-row">
          <span>Menge</span>
          {ro ? <span>{item.qty}</span> : <Stepper value={item.qty} min={Math.min(1, item.qty)} label="Menge" onChange={(n) => a.commit((g) => setItemQty(g, id, n, a.booker()))} />}
        </div>
        <Line label="Getragen von" value={item.carrier} placeholder="Wer hat es?" readOnly={ro} onCommit={(carrier) => edit({ carrier })} />
        {(boxes.length > 0 || item.container !== null) && (
          <label className="cs-inv-form-row">
            <span>Liegt in</span>
            <select className="cs-field cs-inv-select" value={item.container ?? ''} disabled={ro} onChange={(e) => edit({ container: e.target.value || null })}>
              <option value="">nichts, liegt obenauf</option>
              {boxes.map((b) => (
                <option key={b.item.id} value={b.item.id}>
                  {b.name || 'Behälter'}
                </option>
              ))}
            </select>
          </label>
        )}
        {same.length > 0 && (
          <div className="cs-inv-form-row">
            <span>
              Liegt noch einmal da: {same.reduce((n, i) => n + i.qty, 0)} × {item.name}
            </span>
            <button
              type="button"
              className="cs-btn"
              onClick={() => {
                onClose();
                a.act((g) => same.reduce<CharChanges>((all, i) => ({ ...all, ...joinItems(g, i.id, id, a.booker()) }), {}), `${item.name} zusammengelegt`);
              }}
            >
              Zusammenlegen
            </button>
          </div>
        )}
        <TextNote note={p.textNote} path={GP.item(id, 'note')} />
        <label className="cs-inv-form-col">
          <span>Notiz</span>
          <SheetInput className="cs-field gr-text gr-text-short" value={item.item.note} label="Notiz" placeholder="Woher, wofür, was ist daran besonders?" multiline readOnly={ro} idleMs={1000} onCommit={(note) => edit({ note })} />
        </label>
        <details className="gr-fold">
          <summary>Gewicht, Kosten, Behälter</summary>
          <label className="cs-inv-form-row">
            <span>Gewicht je Stück</span>
            <SheetInput
              className="cs-field"
              value={item.item.weight === null ? '' : String(item.item.weight).replace('.', ',')}
              label="Gewicht je Stück in kg"
              inputMode="decimal"
              placeholder={info?.weight !== undefined ? `${formatKg(info.weight)} (Regelwerk)` : 'kg'}
              readOnly={ro}
              accept={(raw) => parseWeight(raw) !== undefined}
              onCommit={(raw) => {
                const weight = parseWeight(raw);
                if (weight !== undefined) edit({ weight });
              }}
            />
          </label>
          <Line label="Kosten" value={item.item.cost} placeholder={info?.cost ? `${info.cost} (Regelwerk)` : 'z. B. 15 GM'} readOnly={ro} onCommit={(cost) => edit({ cost })} />
          <div className="cs-inv-form-row">
            <span>Ist ein Behälter</span>
            <button type="button" className={`cs-check${item.isContainer ? ' cs-on' : ''}`} aria-pressed={item.isContainer} aria-label="ist ein Behälter" disabled={ro} onClick={() => edit({ box: !item.isContainer })} />
          </div>
        </details>
        {!ro && (
          <div className="gr-end">
            <span className="cs-muted cs-hint">Verbraucht oder verkauft?</span>
            <RemoveButton
              onRemove={() => {
                onClose();
                a.act((g) => dropGroupItem(g, id, a.booker()), `${itemTitle(item)} entfernt`);
              }}
            />
          </div>
        )}
      </div>
      {item.page && p.ruleText && <div className="cs-inv-rule">{p.ruleText(item.page)}</div>}
    </Panel>
  );
}
