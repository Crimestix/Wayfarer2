import { ArrowDown, ArrowUp, Image as ImageIcon, Minus, PictureInPicture2, Plus, Slash, Trash, X } from 'lucide-react';
import { useState } from 'react';
import { BLOCK_INFO, pickImageFile, type SharedBlockKind } from '../editor/commands';
import { clampMeter, METER_STYLES } from '../domain/meter';
import { makeId } from '../domain/pages';
import type { FieldRow, MeterStyle, Page, SidebarBlock } from '../domain/types';
import { useApp, type Point } from './context';
import { Menu } from './Menu';
import { MeterView } from './Meter';
import { ScaleView } from './ScaleView';
import { newScale } from '../domain/scale';

interface SidebarProps {
  page: Page;
  /** Am Spieltisch: nur diesen einen Block zeigen (ohne Umordnen, Entfernen und „Block hinzufügen“). */
  only?: string;
  /** Am Spieltisch: Knopf „als eigene Fläche“ je Block. */
  onPopOut?: (blockId: string) => void;
}

/** Seitenleiste rechts: Blöcke mit Bild, Feldern und Metern. */
export function Sidebar({ page, only, onPopOut }: SidebarProps) {
  const app = useApp();
  const [menu, setMenu] = useState<Point | null>(null);

  const setBlocks = (fn: (blocks: SidebarBlock[]) => SidebarBlock[]) => app.ws.update(page.id, (p) => ({ ...p, blocks: fn(p.blocks) }));
  const change = (id: string, fn: (b: SidebarBlock) => SidebarBlock) => setBlocks((bs) => bs.map((b) => (b.id === id ? fn(b) : b)));
  const move = (id: string, dir: -1 | 1) =>
    setBlocks((bs) => {
      const i = bs.findIndex((b) => b.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= bs.length) return bs;
      const out = [...bs];
      [out[i], out[j]] = [out[j] as SidebarBlock, out[i] as SidebarBlock];
      return out;
    });
  const add = (b: SidebarBlock) => setBlocks((bs) => [...bs, b]);

  return (
    <div className="sidebar">
      {page.blocks.map((b, i) => (only !== undefined && b.id !== only ? null : (
        <section key={b.id} className={`side-block ${b.kind}`}>
          {only === undefined && (
            <div className="side-block-tools">
              {onPopOut && <button type="button" title="Als eigene Fläche auf den Tisch" onClick={() => onPopOut(b.id)}><PictureInPicture2 size={13} /></button>}
              <button type="button" title="Nach oben" disabled={i === 0} onClick={() => move(b.id, -1)}><ArrowUp size={13} /></button>
              <button type="button" title="Nach unten" disabled={i === page.blocks.length - 1} onClick={() => move(b.id, 1)}><ArrowDown size={13} /></button>
              <button type="button" title="Block entfernen" onClick={() => setBlocks((bs) => bs.filter((x) => x.id !== b.id))}><Trash size={13} /></button>
            </div>
          )}
          {b.kind === 'image' && <ImageBlock block={b} onChange={(nb) => change(b.id, () => nb)} />}
          {b.kind === 'fields' && <FieldsBlock block={b} onChange={(nb) => change(b.id, () => nb)} />}
          {b.kind === 'meter' && <MeterBlock block={b} onChange={(nb) => change(b.id, () => nb)} />}
          {b.kind === 'scale' && <ScaleView data={b} onChange={(d) => change(b.id, () => ({ ...b, ...d }))} />}
        </section>
      )))}
      {only === undefined && (
        <button
          type="button"
          className="side-add"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenu({ x: r.left, y: r.bottom + 4 });
          }}
        >
          <Plus size={14} /> In die Seitenleiste
        </button>
      )}
      {menu && (
        <Menu
          at={menu}
          onClose={() => setMenu(null)}
          entries={[
            { heading: 'In die Seitenleiste' },
            { ...info('image'), onSelect: () => add({ id: makeId(), kind: 'image', file: null, caption: '' }) },
            { ...info('fields'), onSelect: () => add({ id: makeId(), kind: 'fields', rows: [{ id: makeId(), name: '', value: '' }] }) },
            { ...info('meter'), onSelect: () => add({ id: makeId(), kind: 'meter', style: 'bar', label: '', value: 5, max: 10 }) },
            { ...info('scale'), onSelect: () => add({ id: makeId(), kind: 'scale', ...newScale() }) },
            'separator',
            { label: 'Im Text: „/“ tippen', note: 'Unterkunft, Frage, Einbetten, Spalten …', icon: <Slash size={15} />, disabled: true, onSelect: () => {} },
          ]}
        />
      )}
    </div>
  );
}

/** Name, Erklärung und Symbol aus demselben Verzeichnis wie das „/“-Menü. */
function info(kind: SharedBlockKind) {
  const b = BLOCK_INFO[kind];
  const Icon = b.icon;
  return { label: b.label, note: b.sideNote ? `${b.note}. ${b.sideNote}` : b.note, icon: <Icon size={15} /> };
}

type Of<K extends SidebarBlock['kind']> = Extract<SidebarBlock, { kind: K }>;

function ImageBlock({ block, onChange }: { block: Of<'image'>; onChange: (b: Of<'image'>) => void }) {
  const app = useApp();
  const choose = async () => {
    const f = await pickImageFile();
    if (f) onChange({ ...block, file: await app.saveImageFile(f) });
  };
  return (
    <div
      className="side-image"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
        if (!f) return;
        e.preventDefault();
        void app.saveImageFile(f).then((file) => onChange({ ...block, file }));
      }}
    >
      {block.file ? (
        <img src={app.imageUrl(block.file)} alt={block.caption} onDoubleClick={() => void choose()} title="Doppelklick: anderes Bild" />
      ) : (
        <button type="button" className="side-image-empty" onClick={() => void choose()}>
          <ImageIcon size={20} strokeWidth={1.5} />
          <span>Bild wählen oder hierher ziehen</span>
        </button>
      )}
      <input className="side-caption" placeholder="Bildunterschrift" value={block.caption} onChange={(e) => onChange({ ...block, caption: e.target.value })} />
    </div>
  );
}

export function FieldsBlock({ block, onChange }: { block: Of<'fields'>; onChange: (b: Of<'fields'>) => void }) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const setRow = (id: string, patch: Partial<FieldRow>) => onChange({ ...block, rows: block.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const addAfter = (idx: number) => {
    const row = { id: makeId(), name: '', value: '' };
    const rows = [...block.rows];
    rows.splice(idx + 1, 0, row);
    onChange({ ...block, rows });
    setFocusId(row.id);
  };
  return (
    <div className="fields">
      {block.rows.map((r, i) => (
        <div key={r.id} className="field-row">
          <input
            className="field-name"
            placeholder="Name"
            value={r.name}
            autoFocus={r.id === focusId}
            onChange={(e) => setRow(r.id, { name: e.target.value })}
          />
          <textarea
            className="field-value"
            placeholder="Wert"
            rows={1}
            value={r.value}
            onChange={(e) => setRow(r.id, { value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                addAfter(i);
              }
            }}
          />
          <button type="button" className="field-remove" title="Feld entfernen" onClick={() => onChange({ ...block, rows: block.rows.filter((x) => x.id !== r.id) })}>
            <X size={12} />
          </button>
        </div>
      ))}
      <button type="button" className="field-add" onClick={() => addAfter(block.rows.length - 1)}>
        <Plus size={12} /> Feld
      </button>
    </div>
  );
}

export function MeterBlock({ block, onChange }: { block: Of<'meter'>; onChange: (b: Of<'meter'>) => void }) {
  const c = clampMeter(block.value, block.max, block.style);
  const set = (value: number) => onChange({ ...block, value: clampMeter(value, c.max, block.style).value });
  return (
    <div className="meter">
      <input className="meter-label" placeholder="Bezeichnung" value={block.label} onChange={(e) => onChange({ ...block, label: e.target.value })} />
      <MeterView style={block.style} value={c.value} max={c.max} onSet={set} />
      <div className="meter-controls">
        <button type="button" title="Weniger" onClick={() => set(c.value - 1)}><Minus size={12} /></button>
        <input type="number" className="meter-num" value={c.value} onChange={(e) => set(Number(e.target.value))} aria-label="Wert" />
        <span className="meter-of">von</span>
        <input
          type="number"
          className="meter-num"
          value={c.max}
          min={1}
          onChange={(e) => {
            const max = clampMeter(0, Number(e.target.value), block.style).max;
            onChange({ ...block, max, value: Math.min(c.value, max) });
          }}
          aria-label="Höchstwert"
        />
        <button type="button" title="Mehr" onClick={() => set(c.value + 1)}><Plus size={12} /></button>
        <select className="meter-style" value={block.style} onChange={(e) => onChange({ ...block, style: e.target.value as MeterStyle })} aria-label="Form">
          {METER_STYLES.map((s) => (
            <option key={s.style} value={s.style}>{s.label}</option>
          ))}
        </select>
      </div>
    </div>
  );
}
