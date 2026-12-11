/** Was sich am Spieltisch öffnen lässt: Karte der Gruppe, eine Seite, die Mitschrift, anstehende Ereignisse, eine Uhr – und die gemerkten Aufstellungen. */
import { keyLabel } from '../domain/keys';
import { CalendarClock, CircleDashed, LayoutGrid, Map as MapIcon, ScrollText, Search } from 'lucide-react';
import { useState } from 'react';
import { clockName, clockRef, EVENTS_REF, LOG_REF, mapRef, partyMap } from '../domain/table';
import { useApp, useWorkspace, type Point } from './context';
import { Menu, type MenuEntry } from './Menu';
import { addClockOnTable, openOnTable, tableNow } from './tableOps';
import { SetupsDialog } from './TableSetups';

/** Felderzahlen, die „Neue Uhr“ gleich anbietet; jede andere lässt sich an der Uhr einstellen. */
const CLOCK_SIZES = [4, 6, 8];

/**
 * Knöpfe zum Öffnen. `compact`: schmale Reihe über dem Baum (immer da, solange geleitet wird) –
 * sonst die großen Knöpfe des leeren Tisches.
 */
export function TableTools({ compact = false }: { compact?: boolean }) {
  const ws = useWorkspace();
  const app = useApp();
  const [clockMenu, setClockMenu] = useState<Point | null>(null);
  const [setupsOpen, setSetupsOpen] = useState(false);
  const table = tableNow(ws);
  const placeId = ws.world.placeId;
  const map = partyMap(ws.tree(), placeId);
  const mapTitle = map
    ? 'Karte der Gruppe öffnen'
    : placeId === null
      ? 'Karte der Gruppe – noch ist kein Ort der Gruppe festgelegt'
      : 'Karte der Gruppe – der Ort der Gruppe und die Seiten darüber haben keinen Kartenreiter';

  const clockEntries: MenuEntry[] = [
    ...(table.clocks.length > 0
      ? [
          { heading: 'Uhren am Tisch' },
          ...table.clocks.map(
            (c): MenuEntry => ({
              label: clockName(c),
              hint: `${c.filled} / ${c.size}`,
              icon: <CircleDashed size={15} />,
              onSelect: () => openOnTable(ws, clockRef(c.id), { activate: true }),
            }),
          ),
          'separator' as const,
        ]
      : []),
    { heading: 'Neue Uhr' },
    ...CLOCK_SIZES.map((n): MenuEntry => ({ label: `${n} Felder`, onSelect: () => addClockOnTable(ws, n) })),
  ];

  const cls = compact ? 'ghost-btn' : 'btn';
  const size = compact ? 14 : 15;
  return (
    <div className={compact ? 'table-tools compact' : 'table-tools'}>
      <button
        type="button"
        className={cls}
        title={mapTitle}
        disabled={!map}
        onClick={() => map && openOnTable(ws, mapRef(map.pageId, map.tabId), { activate: true })}
      >
        <MapIcon size={size} /> {compact ? 'Karte' : 'Karte der Gruppe'}
      </button>
      {!compact && (
        <button type="button" className={cls} title={keyLabel('Seite suchen und auf den Tisch legen (Strg K)')} onClick={() => app.openSearch()}>
          <Search size={size} /> Seite öffnen
        </button>
      )}
      <button type="button" className={cls} title="Mitschrift des Abends" onClick={() => openOnTable(ws, LOG_REF, { activate: true })}>
        <ScrollText size={size} /> Mitschrift
      </button>
      <button
        type="button"
        className={cls}
        title="Anstehende Ereignisse: was am Ort der Gruppe läuft und bald beginnt"
        aria-label="Anstehende Ereignisse"
        onClick={() => openOnTable(ws, EVENTS_REF, { activate: true })}
      >
        <CalendarClock size={size} /> {compact ? 'Ereignisse' : 'Anstehende Ereignisse'}
      </button>
      <button
        type="button"
        className={cls}
        title="Uhr: ein Zähler mit Feldern, z. B. für einen Alarm"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setClockMenu({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <CircleDashed size={size} /> Uhr
      </button>
      <button
        type="button"
        className={cls}
        title="Aufstellungen: den Tisch, wie er jetzt steht, merken – oder einen gemerkten laden"
        aria-label="Aufstellungen"
        onClick={() => setSetupsOpen(true)}
      >
        <LayoutGrid size={size} />{compact ? null : ' Aufstellungen'}
      </button>
      {clockMenu && <Menu at={clockMenu} entries={clockEntries} onClose={() => setClockMenu(null)} />}
      {setupsOpen && <SetupsDialog onClose={() => setSetupsOpen(false)} />}
    </div>
  );
}
