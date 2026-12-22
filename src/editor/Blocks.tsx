/**
 * Bausteine im Text: Spalten (`wwColumns`) und Blöcke (`wwBlock`: Felder, Meter, Einbettung eines anderen Blocks,
 * Unterkunft). Ein Block hält seine Daten in `data`; gespeichert wird er mit der Seite als JSON.
 *
 * Kopieren und Ausschneiden tragen die Daten als JSON im HTML der Zwischenablage (wie die Skala) – so übersteht ein
 * Block auch einen Neustart. Beim Einfügen behält er seine Kennung (Einbettungen und Preisregeln finden ihn nach
 * Ausschneiden und Einfügen wieder); steht dieselbe Kennung danach zweimal im Text, bekommt die Kopie eine neue.
 */
import { Node, type Editor } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { Plus } from 'lucide-react';
import { Fragment, useState, type KeyboardEvent } from 'react';
import { dayIndexOf, formatLongDate } from '../domain/calendar';
import { blockSources, type BlockData } from '../domain/blocks';
import { reviveCharacterBlock } from '../domain/charPage';
import { reviveGroupBlock } from '../domain/groupPage';
import { charName } from '../domain/playerTable';
import { resetEncounter, reviveEncounter } from '../domain/encounter';
import { reviveLevels } from '../domain/levels';
import { reviveRuleBlockData, RULE_VARIANT_NAMES } from '../domain/ruleBlocks';
import { displayTitle, makeId } from '../domain/pages';
import { addRoom, bookingLine, cancelLine, editRoom, parseInn, parseNewRoom, quote, remaining, reserve, type Inn, type Ref, type Room } from '../domain/rooms';
import { stepLabel } from '../domain/scale';
import { reviveStats } from '../domain/stats';
import { normalize } from '../domain/search';
import { addNote } from '../domain/sessionLog';
import type { DocNode } from '../domain/types';
import { useApp, useWorkspace } from '../ui/context';
import { MeterView } from '../ui/Meter';
import { CharacterBlockView } from './CharacterBlock';
import { EncounterBlock } from './EncounterBlock';
import { GroupBlockView } from './GroupBlock';
import { LevelsBlock } from './LevelsBlock';
import { RuleBlockView } from './RuleBlock';
import { formSafe } from './formSafe';
import { PopOut } from './PopOut';
import { adoptHere, canAdoptHere } from './Statblock';
import { StatsBlock, type AdoptHost } from './StatsBlock';
import { STATBLOCK } from '../domain/statblock';
import { ScaleView } from '../ui/ScaleView';
import { FieldsBlock, MeterBlock } from '../ui/Sidebar';
import { logStamp } from '../ui/tableOps';

// ---------------------------------------------------------------- Spalten

export const Column = Node.create({
  name: 'wwColumn',
  content: 'block+',
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-ww-column]' }],
  renderHTML: () => ['div', { 'data-ww-column': '' }, 0],
});

export const Columns = Node.create({
  name: 'wwColumns',
  group: 'block',
  content: 'wwColumn{2}',
  isolating: true,
  draggable: true,
  addAttributes: () => ({
    ratio: { default: 50, parseHTML: (el) => Math.max(20, Math.min(80, Number(el.getAttribute('ratio')) || 50)) },
  }),
  parseHTML: () => [{ tag: 'div[data-ww-columns]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', { ...HTMLAttributes, 'data-ww-columns': '' }, 0],
  addNodeView: () => ReactNodeViewRenderer(ColumnView),
});

function ColumnView({ node, updateAttributes, getPos, editor }: NodeViewProps) {
  const ratio = Number(node.attrs.ratio);
  const unstack = () => {
    const pos = getPos();
    if (pos === undefined) return;
    editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize, node.child(0).content.append(node.child(1).content)));
  };
  return (
    <NodeViewWrapper className="ww-columns" style={{ '--ratio': `${ratio}%` } as React.CSSProperties}>
      <NodeViewContent className="ww-cols-content" />
      <div contentEditable={false} className="ww-split">
        <input aria-label="Breite der linken Spalte" type="range" min="20" max="80" value={ratio} onChange={(e) => updateAttributes({ ratio: Number(e.target.value) })} />
        <button type="button" title="Spalten untereinander in normalen Text umwandeln" onClick={unstack}>
          Untereinander
        </button>
      </div>
    </NodeViewWrapper>
  );
}

// ---------------------------------------------------------------- Blöcke

export type { BlockData };

const KINDS = new Set(['image', 'fields', 'meter', 'scale', 'inn', 'embed', 'stats', 'encounter', 'levels', 'character', 'group', 'rule']);

/** Daten eines Blocks aus der Zwischenablage – nur, was wie ein Block aussieht. */
export function reviveBlockData(raw: unknown): BlockData | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as { id?: unknown; kind?: unknown };
  if (typeof r.id !== 'string' || r.id === '' || typeof r.kind !== 'string' || !KINDS.has(r.kind)) return null;
  // Werte, Begegnungen und Stufen werden repariert, statt sie unbesehen zu übernehmen.
  if (r.kind === 'stats') return { id: r.id, kind: 'stats', stats: reviveStats((raw as { stats?: unknown }).stats) };
  if (r.kind === 'encounter') return { id: r.id, kind: 'encounter', enc: reviveEncounter((raw as { enc?: unknown }).enc, makeId) };
  if (r.kind === 'levels') return { id: r.id, kind: 'levels', levels: reviveLevels((raw as { levels?: unknown }).levels) };
  // Eine Figur nur, wenn ihre Einträge lesbar sind – sonst lieber kein Baustein als ein kaputter.
  if (r.kind === 'character') return reviveCharacterBlock(raw);
  if (r.kind === 'group') return reviveGroupBlock(raw);
  // Regelbaustein: Unlesbares bleibt unter `rest` erhalten (nie Daten verlieren).
  if (r.kind === 'rule') return reviveRuleBlockData(raw);
  return raw as BlockData;
}

function blockDataOf(el: HTMLElement): BlockData | null {
  try {
    return reviveBlockData(JSON.parse(el.getAttribute('data-ww-data') ?? 'null'));
  } catch {
    return null;
  }
}

/**
 * Eine Kopie eines Blocks mit neuer Kennung: eine Unterkunft ohne die Buchungen des Originals, eine Begegnung ohne
 * Spielstand (alle Wesen voll), ein Feldsatz als gewöhnlicher Werte-Block (es entsteht nie still ein zweiter).
 */
export function copiedBlock(data: BlockData, id: string): BlockData {
  if (data.kind === 'inn') return { ...data, id, inn: { ...data.inn, stays: [] } };
  if (data.kind === 'encounter') return { ...data, id, enc: resetEncounter(data.enc) };
  if (data.kind === 'stats' && data.stats.define) {
    const stats = { ...data.stats };
    delete stats.define;
    return { ...data, id, stats };
  }
  return { ...data, id };
}

/** Steht dieselbe Kennung mehrmals im Text (eine eingefügte Kopie), bekommt jede weitere eine neue. */
const uniqueIds = () => new Plugin({
  appendTransaction: (transactions, _old, state) => {
    if (!transactions.some((t) => t.docChanged)) return null;
    const seen = new Set<string>();
    const tr = state.tr;
    state.doc.descendants((node, pos) => {
      if (node.type.name !== 'wwBlock') return;
      const data = node.attrs.data as BlockData | null;
      if (!data) return;
      if (!seen.has(data.id)) {
        seen.add(data.id);
        return;
      }
      // Eine kopierte Unterkunft übernimmt Räume und Preise, aber nicht die Buchungen des Originals.
      const copy = copiedBlock(data, makeId());
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, data: copy });
    });
    return tr.docChanged ? tr : null;
  },
  });

export const Smart = Node.create<{ pageId: string | null }>({
  name: 'wwBlock',
  addOptions: () => ({ pageId: null }),
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ data: { default: null, renderHTML: () => ({}) } }),
  renderHTML: ({ node }) => {
    const data = node.attrs.data as BlockData | null;
    return ['div', { 'data-ww-block': '', 'data-ww-data': JSON.stringify(data) }, data ? blockName(data) || 'Einbettung' : 'Block'];
  },
  parseHTML: () => [
    {
      tag: 'div[data-ww-block]',
      getAttrs: (el) => {
        const data = blockDataOf(el);
        return data ? { data } : false;
      },
    },
  ],
  addProseMirrorPlugins: () => [uniqueIds()],
  addNodeView: () => formSafe(ReactNodeViewRenderer(BlockView)),
});

/** Die Tabelle, in der die Schreibmarke steht, wird zur Unterkunft. false, wenn sie nicht passt. */
export function convertTable(editor: Editor): boolean {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const table = $from.node(d);
    if (table.type.name !== 'table') continue;
    const inn = parseInn(table.toJSON() as DocNode);
    if (!inn) return false;
    return editor
      .chain()
      .focus()
      .insertContentAt({ from: $from.before(d), to: $from.after(d) }, { type: 'wwBlock', attrs: { data: { id: makeId(), kind: 'inn', inn } } })
      .run();
  }
  return false;
}

/** Name eines Blocks für Auswahl und Zwischenablage. */
export function blockName(b: BlockData): string {
  const named = (kind: string, name: string) => (name.trim() ? `${kind} · ${name.trim()}` : kind);
  switch (b.kind) {
    case 'scale':
      return named('Skala', b.title || 'ohne Titel');
    case 'meter':
      return named('Meter', b.label);
    case 'fields':
      return named('Felder', b.rows[0]?.name ?? '');
    case 'image':
      return named('Bild', b.caption);
    case 'inn':
      return named('Unterkunft', b.inn.rooms[0]?.name ?? '');
    case 'stats':
      return b.stats.title.trim() || 'Werte';
    case 'encounter':
      return 'Begegnung';
    case 'levels':
      return b.levels.title.trim() || 'Stufen';
    case 'character':
      return named('Spielerfigur', charName(b.char.e));
    case 'group':
      return 'Inventar, Quests, Notizen';
    case 'rule':
      return RULE_VARIANT_NAMES[b.rule.variant] ?? 'Regelbaustein';
    default:
      return '';
  }
}

function useSource(ref?: Ref) {
  const ws = useWorkspace();
  const page = ref ? ws.get(ref.page) : undefined;
  const found = page && page.deletedAt === null ? blockSources(page).filter((b) => b.id === ref?.key) : [];
  return { page, block: found.length === 1 ? found[0] : undefined };
}

function Picker({ select, scales = false }: { select: (ref: Ref) => void; scales?: boolean }) {
  const ws = useWorkspace();
  const [query, setQuery] = useState('');
  const q = normalize(query.trim());
  const choices = ws
    .all()
    .filter((p) => p.deletedAt === null && !p.isTemplate && normalize(displayTitle(p)).includes(q))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .flatMap((p) => blockSources(p).filter((b) => !scales || b.kind === 'scale').map((b) => ({ p, b })))
    .slice(0, 40);
  return (
    <div className="ww-pick">
      <input className="input" placeholder={scales ? 'Seite mit Skala suchen …' : 'Seite mit Block suchen …'} value={query} onChange={(e) => setQuery(e.target.value)} />
      {choices.map(({ p, b }) => (
        <button type="button" key={`${p.id}:${b.id}`} onClick={() => select({ page: p.id, key: b.id })}>
          {displayTitle(p)} · {blockName(b)}
        </button>
      ))}
      {!choices.length && <small>Keine passende Quelle. Lege zuerst einen Block auf einer Seite an.</small>}
    </div>
  );
}

function Embed({ source, set }: { source?: Ref; set: (s?: Ref) => void }) {
  const app = useApp();
  const { page, block: b } = useSource(source);
  if (!source) return <Picker select={set} />;
  return (
    <div className="ww-ref">
      <div className="ww-row">
        {page && page.deletedAt === null && (
          <button type="button" onClick={() => app.openPage(page.id)}>
            ↗ {displayTitle(page)}
          </button>
        )}
        <button type="button" onClick={() => set()}>
          Quelle ändern
        </button>
      </div>
      {!b && <small>Quelle fehlt oder ist nicht eindeutig.</small>}
      {b?.kind === 'meter' && (
        <div inert>
          {b.label} · {b.value}/{b.max}
          <MeterView {...b} onSet={() => {}} />
        </div>
      )}
      {b?.kind === 'fields' &&
        b.rows.map((r) => (
          <div key={r.id}>
            <b>{r.name}</b> {r.value}
          </div>
        ))}
      {b?.kind === 'scale' && <ScaleView data={b} editable={false} wide onChange={() => {}} />}
      {b?.kind === 'image' && b.file && <img alt={b.caption} src={app.imageUrl(b.file)} />}
      {b?.kind === 'inn' && <Rooms inn={b.inn} />}
      {b?.kind === 'stats' && source && <StatsBlock stats={b.stats} pageId={source.page} blockId={b.id} />}
      {b?.kind === 'encounter' && <EncounterBlock enc={b.enc} />}
      {b?.kind === 'levels' && <LevelsBlock levels={b.levels} />}
      {b?.kind === 'character' && source && <CharacterBlockView block={b} pageId={source.page} readOnly />}
      {b?.kind === 'group' && source && <GroupBlockView block={b} pageId={source.page} readOnly />}
      {b?.kind === 'rule' && source && <RuleBlockView data={b} pageId={source.page} />}
    </div>
  );
}

function BlockView({ node, updateAttributes, getPos, editor, extension }: NodeViewProps) {
  const b = node.attrs.data as BlockData | null;
  const pageId = (extension.options as { pageId?: string | null }).pageId ?? null;
  const change = (data: BlockData) => updateAttributes({ data });
  // Im Rahmen eines Wertekastens zeichnet der Rahmen Kasten und Abschnitte; allein im Text kann der Block Abschnitte
  // darunter in einen Rahmen holen.
  const pos = getPos();
  const framed = typeof pos === 'number' && editor.state.doc.resolve(pos).parent.type.name === STATBLOCK;
  const adopt: AdoptHost | undefined =
    !framed && b?.kind === 'stats' && editor.isEditable ? { can: (kinds) => canAdoptHere(editor, b.id, kinds), run: (kinds) => adoptHere(editor, b.id, kinds) } : undefined;
  const restore = (original: DocNode) => {
    const pos = getPos();
    if (pos !== undefined) editor.chain().focus().insertContentAt({ from: pos, to: pos + node.nodeSize }, original).run();
  };
  return (
    <NodeViewWrapper className="ww-block" contentEditable={false}>
      {b && b.kind !== 'embed' && <PopOut pageId={pageId} blockId={b.id} />}
      {b?.kind === 'fields' && <FieldsBlock block={b} onChange={change} />}
      {b?.kind === 'meter' && <MeterBlock block={b} onChange={change} />}
      {b?.kind === 'embed' && <Embed source={b.source} set={(source) => change({ ...b, source })} />}
      {b?.kind === 'inn' && <Rooms inn={b.inn} set={(inn) => change({ ...b, inn })} restore={() => restore(b.inn.original)} />}
      {b?.kind === 'stats' && <StatsBlock stats={b.stats} set={(stats) => change({ ...b, stats })} pageId={pageId} blockId={b.id} framed={framed} adopt={adopt} />}
      {b?.kind === 'encounter' && <EncounterBlock enc={b.enc} set={(enc) => change({ ...b, enc })} at={pageId ? { pageId, blockId: b.id } : undefined} />}
      {b?.kind === 'levels' && <LevelsBlock levels={b.levels} set={(levels) => change({ ...b, levels })} pageId={pageId} />}
      {b?.kind === 'character' && <CharacterBlockView block={b} pageId={pageId} readOnly={!editor.isEditable} />}
      {b?.kind === 'group' && <GroupBlockView block={b} pageId={pageId} readOnly={!editor.isEditable} />}
      {b?.kind === 'rule' && <RuleBlockView data={b} set={editor.isEditable ? change : undefined} pageId={pageId} />}
    </NodeViewWrapper>
  );
}

// ---------------------------------------------------------------- Unterkunft

function Counter({ label, value, max, change }: { label: string; value: number; max: number; change: (n: number) => void }) {
  return (
    <label>
      {label} <input type="number" min={1} max={max} value={value || ''} onChange={(e) => change(Math.max(0, Math.min(max, Math.floor(Number(e.target.value)))))} />
    </label>
  );
}

/**
 * Zimmer, Buchungen und Einstellungen einer Unterkunft. `set` fehlt in einer Einbettung (dort nur zum Ansehen).
 * Beim Leiten (an beiden Tischen) kommen Buchen und Aufheben in die Mitschrift, beim Vorbereiten nicht.
 */
export function Rooms({ inn, set, restore }: { inn: Inn; set?: (v: Inn) => void; restore?: () => void }) {
  const ws = useWorkspace();
  const app = useApp();
  const [row, setRow] = useState(-1);
  const [count, setCount] = useState(1);
  const [nights, setNights] = useState(1);
  const [config, setConfig] = useState(false);
  const [adding, setAdding] = useState(false);
  const cal = ws.world.calendar;
  const day = cal ? dayIndexOf(ws.world.now) : null;
  const { block } = useSource(inn.rule?.source);
  const scale = block?.kind === 'scale' ? block : undefined;
  const log = (text: string) => {
    if (app.playing) ws.setLog(addNote(ws.log, logStamp(ws), text));
  };
  const book = (i: number) => {
    const next = reserve(inn, i, count, nights, day, scale);
    if (!next || !set) {
      app.notify({ text: 'Für diesen Zeitraum ist der Bestand zu klein.' });
      return;
    }
    set(next);
    setRow(-1);
    log(bookingLine(next, next.stays[next.stays.length - 1]!));
  };
  const cancel = (i: number) => {
    const stay = inn.stays[i];
    if (!stay || !set) return;
    set({ ...inn, stays: inn.stays.filter((_, j) => j !== i) });
    log(cancelLine(inn, stay));
  };
  const head = inn.original.content?.[0]?.content ?? [];
  const stayShown = (s: Inn['stays'][number]) => day === null || s.start === null || (day >= s.start && day < s.start + s.nights);

  if (inn.rooms.length === 0)
    return (
      <div className="ww-inn-empty">
        <span className="ww-empty">Noch kein Zimmer.</span>
        {set &&
          (adding ? (
            <NewRoom add={(room) => set(addRoom(inn, room) ?? inn)} done={() => setAdding(false)} />
          ) : (
            <button type="button" className="ww-ghost" onClick={() => setAdding(true)}>
              <Plus size={14} /> Zimmer hinzufügen
            </button>
          ))}
        {set && restore && !adding && (
          <button type="button" className="ww-ghost" onClick={restore} title="Die Unterkunft wieder als Tabelle „Raum | Bestand | Kosten“">
            Als Tabelle
          </button>
        )}
      </div>
    );

  return (
    <>
      <table className="ww-rooms">
        <thead>
          <tr>
            {head.map((cell, i) => (
              <th key={i}>{cell.content?.[0]?.content?.map((n) => n.text).join('')}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {inn.rooms.map((r, i) => {
            const free = remaining(inn, i, day);
            const price = quote(inn, i, scale);
            return (
              <Fragment key={i}>
                <tr>
                  <td>{r.name}</td>
                  <td>{free === r.stock ? free : `${free} von ${r.stock} frei`}</td>
                  <td>
                    {set && free > 0 && (
                      <button
                        type="button"
                        className="ww-book"
                        onClick={() => {
                          setRow(row === i ? -1 : i);
                          setCount(1);
                          setNights(1);
                          setConfig(false);
                        }}
                      >
                        {row === i ? 'Abbrechen' : 'Buchen'}
                      </button>
                    )}
                    {price !== r.price && <s>{r.price} </s>} {price} {r.unit}
                    {r.suffix}
                  </td>
                </tr>
                {row === i && set && (
                  <tr>
                    <td colSpan={3}>
                      <div className="ww-row">
                        <Counter label="Anzahl" value={count} max={free} change={setCount} /> <Counter label="Nächte" value={nights} max={365} change={setNights} />
                        <small>
                          {r.seats * count} Plätze · {price * count * nights} {r.unit} gesamt
                        </small>
                        <button type="button" className="ww-ok" disabled={!count || !nights} onClick={() => book(i)}>
                          Buchen
                        </button>
                      </div>
                      <small>{cal && day !== null ? `Frei ab ${formatLongDate(cal, day + nights)}` : 'Ohne Kalender: frei, sobald die Buchung aufgehoben ist'}</small>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {set &&
        inn.stays.map((s, i) =>
          stayShown(s) ? (
            <div className="ww-row" key={i}>
              ✓ {s.count} × {inn.rooms[s.row]?.name} · {s.nights} {s.nights === 1 ? 'Nacht' : 'Nächte'} · {s.total} {s.unit}
              <button type="button" onClick={() => cancel(i)}>
                Aufheben
              </button>
            </div>
          ) : null,
        )}
      {set && (
        <div className="ww-settings">
          <button
            type="button"
            aria-expanded={config}
            onClick={() => {
              setConfig(!config);
              setRow(-1);
            }}
          >
            ⚙ Unterkunft
          </button>
          {config && <InnSettings inn={inn} set={set} restore={restore} />}
        </div>
      )}
    </>
  );
}

/** Räume bearbeiten (Name, Bestand, Preis, Plätze), Preisregel mit einer Skala, Rückwandeln in die Tabelle. */
function InnSettings({ inn, set, restore }: { inn: Inn; set: (v: Inn) => void; restore?: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [adding, setAdding] = useState(false);
  const { block, page } = useSource(inn.rule?.source);
  const scale = block?.kind === 'scale' ? block : undefined;
  const rule = inn.rule;
  return (
    <>
      {inn.rooms.map((r, i) => (
        <RoomEditor key={i} room={r} change={(c) => set(editRoom(inn, i, c))} />
      ))}
      {adding ? (
        <NewRoom add={(room) => set(addRoom(inn, room) ?? inn)} done={() => setAdding(false)} />
      ) : (
        <button type="button" className="ww-ghost" onClick={() => setAdding(true)}>
          <Plus size={14} /> Zimmer hinzufügen
        </button>
      )}
      {rule ? (
        <div className="ww-row">
          {scale && page ? (
            <>
              {displayTitle(page)} · {scale.title} ab
              <select aria-label="Mindeststufe" value={rule.at} onChange={(e) => set({ ...inn, rule: { ...rule, at: Number(e.target.value) } })}>
                {scale.steps.map((_, i) => (
                  <option key={i} value={i}>
                    {stepLabel(scale.steps, i)}
                  </option>
                ))}
              </select>
              <select aria-label="Raum" value={rule.row} onChange={(e) => set({ ...inn, rule: { ...rule, row: Number(e.target.value), reduction: 1 } })}>
                {inn.rooms.map((r, i) => (
                  <option key={i} value={i}>
                    {r.name}
                  </option>
                ))}
              </select>
              <Counter label="Rabatt" value={rule.reduction} max={inn.rooms[rule.row]?.price ?? 0} change={(v) => set({ ...inn, rule: { ...rule, reduction: v } })} />{' '}
              {inn.rooms[rule.row]?.unit}
            </>
          ) : (
            'Skala fehlt · Normalpreis'
          )}
          <button type="button" onClick={() => set({ ...inn, rule: undefined })}>
            Verbindung lösen
          </button>
        </div>
      ) : (
        <details>
          <summary>Preis mit Skala verbinden</summary>
          <Picker scales select={(source) => set({ ...inn, rule: { source, row: 0, at: 1, reduction: 1 } })} />
        </details>
      )}
      {inn.stays.length > 0 && <small>{inn.stays.length} Buchung(en) gespeichert. Beim Zurückwandeln in die Tabelle entfallen alle Buchungen und Regeln.</small>}
      {restore && (
      <button
        type="button"
        onClick={() => {
          if ((!inn.stays.length && !rule) || confirm) restore();
          else setConfirm(true);
        }}
      >
        {confirm ? 'Ja, Buchungen und Regeln entfernen' : 'Wieder als Tabelle'}
      </button>
      )}
    </>
  );
}

/** Neues Zimmer: Name, Bestand und Kosten wie in der Tabelle („2 SM pro Nacht“). Übernommen erst mit „Hinzufügen“. */
function NewRoom({ add, done }: { add: (room: Pick<Room, 'name' | 'stock' | 'price' | 'unit' | 'suffix'>) => void; done: () => void }) {
  const [name, setName] = useState('');
  const [stock, setStock] = useState('1');
  const [cost, setCost] = useState('');
  const parsed = parseNewRoom(name, stock, cost);
  const problem = 'problem' in parsed ? parsed.problem : undefined;
  const submit = () => {
    if ('problem' in parsed) return;
    add(parsed.room);
    done();
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') submit();
    if (e.key === 'Escape') done();
  };
  return (
    <div className="ww-row ww-new-room">
      <label>
        Raum <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={key} placeholder="Name" style={{ width: 150 }} />
      </label>
      <label>
        Bestand <input value={stock} onChange={(e) => setStock(e.target.value)} onKeyDown={key} style={{ width: 48 }} />
      </label>
      <label>
        Kosten <input value={cost} onChange={(e) => setCost(e.target.value)} onKeyDown={key} placeholder="2 SM pro Nacht" style={{ width: 130 }} />
      </label>
      <button type="button" className="ww-ok" disabled={!!problem} title={problem} onClick={submit}>
        Hinzufügen
      </button>
      <button type="button" onClick={done}>
        Abbrechen
      </button>
    </div>
  );
}

/** Ein Raum zum Bearbeiten; übernommen wird beim Verlassen eines Feldes (Leeres oder Unbrauchbares bleibt beim Alten). */
function RoomEditor({ room, change }: { room: Room; change: (c: Partial<Room>) => void }) {
  const field = (label: string, value: string, apply: (v: string) => void, width?: number) => (
    <label>
      {label}{' '}
      <input
        key={value}
        defaultValue={value}
        style={width ? { width } : undefined}
        onBlur={(e) => {
          if (e.target.value !== value) apply(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
  const whole = (v: string) => (/^\d{1,7}$/.test(v.trim()) ? Number(v.trim()) : NaN);
  return (
    <div className="ww-row">
      {field('Raum', room.name, (v) => change({ name: v.trim() }), 150)}
      {field('Bestand', String(room.stock), (v) => change({ stock: whole(v) }))}
      {field('Preis', String(room.price), (v) => change({ price: whole(v) }))}
      {field('Plätze je Einheit', String(room.seats), (v) => change({ seats: Math.max(1, whole(v) || 1) }))}
    </div>
  );
}
