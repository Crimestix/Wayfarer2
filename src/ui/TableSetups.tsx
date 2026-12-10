/**
 * Aufstellungen: der Tisch, wie er steht (Zellen, Flächen, Teilungen), unter einem Namen gemerkt –
 * wahlweise für den Ort der Gruppe. Geladen wird nur auf Wunsch; wechselt der Ort der Gruppe, bietet
 * der Tisch die passende Aufstellung an. Gerechnet wird in `domain/table`.
 */
import { LayoutGrid, MapPin, Pencil, Save, Trash, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { displayTitle, makeId } from '../domain/pages';
import {
  isEmptyTable, overwriteSetup, removeSetup, renameSetup, saveSetup, setSetupPlace, setupPanelCount,
  type Setup,
} from '../domain/table';
import type { Page } from '../domain/types';
import type { Workspace } from '../storage/workspace';
import { useWorkspace } from './context';
import { Dialog } from './Menu';
import { changeTable, loadSetupOnTable, tableNow } from './tableOps';

const livePage = (ws: Workspace, id: string | null): Page | null => {
  const p = id ? ws.get(id) : undefined;
  return p && p.deletedAt === null ? p : null;
};

const panelsText = (n: number) => (n === 0 ? 'nichts mehr davon vorhanden' : n === 1 ? '1 Fläche' : `${n} Flächen`);

/** Gemerkte Aufstellungen als Knöpfe – für den leeren Tisch. */
export function SetupList() {
  const ws = useWorkspace();
  const setups = tableNow(ws).setups;
  if (setups.length === 0) return null;
  return (
    <div className="tsetup-quick">
      <span className="tsetup-quick-label">Gemerkte Aufstellungen</span>
      <div className="table-tools">
        {setups.map((s) => {
          const place = livePage(ws, s.placeId);
          return (
            <button key={s.id} type="button" className="btn" title={place ? `Aufstellung laden – gemerkt für ${displayTitle(place)}` : 'Aufstellung laden'} onClick={() => loadSetupOnTable(ws, s.id)}>
              <LayoutGrid size={15} /> {s.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Angebot nach einem Ortswechsel: unaufdringlich unter den Tisch-Knöpfen über dem Baum, nie von allein geladen. */
export function SetupOffer({ setupId, onDone }: { setupId: string; onDone: () => void }) {
  const ws = useWorkspace();
  const setup = tableNow(ws).setups.find((s) => s.id === setupId);
  if (!setup) return null;
  const place = livePage(ws, setup.placeId);
  return (
    <div className="tsetup-offer" role="status">
      <LayoutGrid size={14} />
      <span className="tsetup-offer-text" title={`Für ${place ? displayTitle(place) : 'diesen Ort'} ist die Aufstellung „${setup.name}“ gemerkt`}>
        Aufstellung „{setup.name}“
      </span>
      <button
        type="button"
        className="ghost-btn"
        title="Legt die gemerkten Flächen auf den Tisch; was jetzt dort liegt, wird ersetzt"
        onClick={() => {
          loadSetupOnTable(ws, setup.id);
          onDone();
        }}
      >
        Laden
      </button>
      <button type="button" className="icon-btn" title="Nicht jetzt" onClick={onDone}>
        <X size={14} />
      </button>
    </div>
  );
}

/** Aufstellungen merken, laden, überschreiben, umbenennen, einem Ort zuordnen und löschen. */
export function SetupsDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const table = tableNow(ws);
  const place = livePage(ws, ws.world.placeId);
  const empty = isEmptyTable(table);
  const [name, setName] = useState('');
  const [forPlace, setForPlace] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; what: 'overwrite' | 'remove' } | null>(null);
  // Esc verwirft das Umbenennen – das Verlassen des Feldes danach soll dann nichts mehr ändern.
  const cancelled = useRef(false);
  const get = (id: string) => ws.get(id);

  const save = () => {
    if (empty) return;
    changeTable(ws, (t) => saveSetup(t, { id: makeId(), name, placeId: forPlace && place ? place.id : null }));
    setName('');
    setForPlace(false);
  };
  const finishRename = () => {
    const r = renaming;
    const skip = cancelled.current;
    cancelled.current = false;
    setRenaming(null);
    if (!r || skip || !r.name.trim()) return;
    changeTable(ws, (t) => renameSetup(t, r.id, r.name));
  };

  const row = (s: Setup) => {
    const setupPlace = livePage(ws, s.placeId);
    const here = place !== null && s.placeId === place.id;
    const count = setupPanelCount(s, get, table.clocks);
    const asking = confirm?.id === s.id ? confirm.what : null;
    return (
      <div key={s.id} className="tsetup-row">
        {renaming?.id === s.id ? (
          <input
            className="input small tsetup-rename"
            aria-label="Name der Aufstellung"
            value={renaming.name}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setRenaming({ id: s.id, name: e.target.value })}
            onBlur={finishRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                cancelled.current = true;
                e.currentTarget.blur();
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="tsetup-load"
            title="Aufstellung laden – was jetzt auf dem Tisch liegt, wird ersetzt"
            onClick={() => {
              loadSetupOnTable(ws, s.id);
              onClose();
            }}
          >
            <LayoutGrid size={15} />
            <span className="tsetup-name">{s.name}</span>
            <span className="tsetup-sub">
              {panelsText(count)}
              {setupPlace ? ` · für ${displayTitle(setupPlace)}` : ''}
            </span>
          </button>
        )}
        {asking ? (
          <>
            <span className={asking === 'remove' ? 'danger-text' : 'tsetup-ask'}>{asking === 'remove' ? 'Löschen?' : 'Überschreiben?'}</span>
            <button
              type="button"
              className={asking === 'remove' ? 'btn danger' : 'btn'}
              autoFocus
              onClick={() => {
                changeTable(ws, (t) => (asking === 'remove' ? removeSetup(t, s.id) : overwriteSetup(t, s.id)));
                setConfirm(null);
              }}
            >
              Ja
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(null)}>
              Nein
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="icon-btn"
              title={empty ? 'Überschreiben – erst etwas auf den Tisch legen' : 'Mit dem jetzigen Tisch überschreiben'}
              disabled={empty}
              onClick={() => setConfirm({ id: s.id, what: 'overwrite' })}
            >
              <Save size={14} />
            </button>
            <button type="button" className="icon-btn" title="Umbenennen" onClick={() => setRenaming({ id: s.id, name: s.name })}>
              <Pencil size={14} />
            </button>
            <button
              type="button"
              className={`icon-btn${s.placeId !== null ? ' tsetup-placed' : ''}`}
              aria-pressed={s.placeId !== null}
              title={
                here
                  ? `Gemerkt für ${displayTitle(place)} – vom Ort lösen`
                  : place
                    ? s.placeId !== null
                      ? `${setupPlace ? `Gemerkt für ${displayTitle(setupPlace)}` : 'Der gemerkte Ort ist nicht mehr da'} – stattdessen für ${displayTitle(place)} merken`
                      : `Für den Ort der Gruppe merken (${displayTitle(place)}): dort wird sie angeboten`
                    : s.placeId !== null
                      ? 'Vom Ort lösen'
                      : 'Für einen Ort merken – noch ist kein Ort der Gruppe festgelegt'
              }
              disabled={place === null && s.placeId === null}
              onClick={() => changeTable(ws, (t) => setSetupPlace(t, s.id, here || !place ? null : place.id))}
            >
              <MapPin size={14} />
            </button>
            <button type="button" className="icon-btn" title="Aufstellung löschen" onClick={() => setConfirm({ id: s.id, what: 'remove' })}>
              <Trash size={14} />
            </button>
          </>
        )}
      </div>
    );
  };

  return (
    <Dialog title="Aufstellungen" onClose={onClose} width={560}>
      {table.setups.length === 0 ? (
        <div className="search-empty">Noch keine Aufstellung gemerkt. Eine Aufstellung hält fest, welche Flächen wo auf dem Tisch liegen.</div>
      ) : (
        <div className="tsetup-list">{table.setups.map(row)}</div>
      )}
      <form
        className="tsetup-save"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          className="input"
          placeholder={empty ? 'Der Tisch ist leer – es gibt nichts zu merken' : 'Name für den Tisch, wie er jetzt steht'}
          aria-label="Name der neuen Aufstellung"
          value={name}
          disabled={empty}
          autoFocus={!empty && table.setups.length === 0}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn primary" disabled={empty}>
          Merken
        </button>
        {place && !empty && (
          <label className="pin-check tsetup-place">
            <input type="checkbox" checked={forPlace} onChange={(e) => setForPlace(e.target.checked)} />
            für diesen Ort ({displayTitle(place)}) – kommt die Gruppe wieder hierher, wird sie angeboten
          </label>
        )}
      </form>
    </Dialog>
  );
}
