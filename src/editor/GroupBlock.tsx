/**
 * Baustein „Gruppe“ im Text: die gemeinsamen Teile (src/group) als dünne Hülle – dasselbe Inventar, dieselben Quests und
 * Notizen wie in der Spieler-App. Gerechnet wird in domain/group, gestempelt, gespeichert und gesendet in
 * ui/playerLink. Dazu der Verlauf: Texte, die eine andere Änderung verdrängt hat, mit „zurückholen“.
 */
import { History, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { lostBy } from '../domain/charLink';
import { groupView } from '../domain/group';
import { groupHistoryRows, groupStuck, ownGroupBlock, type GroupBlock } from '../domain/groupPage';
import { makeId } from '../domain/pages';
import { GroupPanel } from '../group/GroupPanel';
import { campaignRulesOf } from '../ui/campaignRulesOf';
import { useWorkspace } from '../ui/context';
import { GROUP_WHO, usePlayerLink } from '../ui/playerLink';

const when = (t: number): string => new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** Kennung aus Buchstaben und Ziffern (32 Zeichen). */
const newId = (): string => makeId().replace(/-/g, '');

/** `readOnly` in einer Einbettung; eine Kopie auf einer fremden Seite ist immer nur zum Ansehen. */
export function GroupBlockView({ block, pageId, readOnly = false }: { block: GroupBlock; pageId: string | null; readOnly?: boolean }) {
  const ws = useWorkspace();
  const { link, state } = usePlayerLink(ws);
  const [historyOpen, setHistoryOpen] = useState(false);
  const own = pageId !== null && ownGroupBlock(ws.get(pageId))?.id === block.id;
  const editable = own && !readOnly;
  const rules = campaignRulesOf(ws);
  const e = block.group.e;
  const view = useMemo(() => groupView(e, rules), [e, rules]);
  const rows = useMemo(() => (historyOpen ? groupHistoryRows(block.history, e) : []), [historyOpen, block.history, e]);
  const stuck = own ? groupStuck(block).length : 0;
  const waiting = Object.keys(block.outbox ?? {}).length;

  return (
    <div className="char-block">
      <div className="char-head">
        <span className="char-kind">Gemeinsam mit den Spielern</span>
        {own && waiting > 0 && (
          <span className="char-wait" title="In der Kampagne gespeichert; geht hinaus, sobald der Tisch der Spieler erreichbar ist">
            {state.config ? 'Noch nicht bei den Spielern' : 'Nur in der Kampagne (kein Tisch für Spieler)'}
          </span>
        )}
        <span className="grow" />
        {block.history.length > 0 && (
          <button type="button" className="ww-ghost" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)} title="Texte, die eine andere Änderung verdrängt hat">
            <History size={13} /> Frühere Texte ({block.history.length})
          </button>
        )}
      </div>
      {own && stuck > 0 && <p className="char-note">{stuck === 1 ? 'Eine Änderung ist' : `${stuck} Änderungen sind`} zu groß für den Tisch der Spieler und {stuck === 1 ? 'steht' : 'stehen'} nur hier.</p>}
      {!own && <p className="char-note">Kopie der Gruppe – sie lebt auf ihrer eigenen Seite.</p>}
      {historyOpen && (
        <ul className="char-history">
          {rows.map((row) => (
            <li key={row.key}>
              <span className="char-hist-what">{row.what}</span>
              <span className="char-hist-value" title={row.value}>
                {row.value}
              </span>
              <span className="char-hist-who">
                {lostBy(row.first)}, {when(row.first.s.at)}
              </span>
              {editable && (
                <button
                  type="button"
                  className="ww-ghost"
                  disabled={row.same}
                  title={row.same ? 'Steht gerade so da' : 'Wieder eintragen (auch bei den Spielern)'}
                  onClick={() => link.editGroup(() => Object.fromEntries(row.lost.map((l) => [l.path, l.v])))}
                >
                  <RotateCcw size={12} /> zurückholen
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <GroupPanel view={view} entries={e} textNote={own && state.groupJoined !== null ? { path: state.groupJoined, onSeen: link.clearGroupJoined } : null} who={GROUP_WHO} newId={newId} commit={link.editGroup} rules={rules} readOnly={!editable} device="sl" remember="weltwerk-gruppe-teil" />
    </div>
  );
}
