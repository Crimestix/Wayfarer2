/**
 * Baustein „Spielerfigur“ im Text: der gemeinsame Bogen (src/sheet) als dünne Hülle. Gerechnet wird in domain/sheet,
 * gestempelt, gespeichert und gesendet in ui/playerLink – hier wird nur gezeigt und weitergegeben. Dazu der Verlauf:
 * was beim Abgleich verdrängt wurde, mit „zurückholen“.
 */
import { History, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { characterDerived } from '../domain/campaignRules';
import { sameJson } from '../domain/charDoc';
import { lostBy, ownCharBlock, pathLabel, valueText } from '../domain/charLink';
import { characterFieldSet, characterSetHint, restoreEntries, sheetFieldSet, type CharacterBlock } from '../domain/charPage';
import { plainText } from '../domain/links';
import { docSection } from '../domain/rulesClient';
import { charName } from '../domain/playerTable';
import { makeId } from '../domain/pages';
import { CharacterSheet } from '../sheet/CharacterSheet';
import { campaignRulesOf } from '../ui/campaignRulesOf';
import { useApp, useWorkspace } from '../ui/context';
import { usePlayerLink } from '../ui/playerLink';
import { useFieldSets } from './fieldSets';

function when(t: number): string {
  return new Date(t).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Ein Baustein der Figur. `readOnly` in einer Einbettung; eine Kopie auf einer fremden Seite ist immer nur zum Ansehen. */
export function CharacterBlockView({ block, pageId, readOnly = false }: { block: CharacterBlock; pageId: string | null; readOnly?: boolean }) {
  const app = useApp();
  const ws = useWorkspace();
  const { link, state } = usePlayerLink(ws);
  const sets = useFieldSets();
  const [historyOpen, setHistoryOpen] = useState(false);
  const page = pageId ? ws.get(pageId) : undefined;
  // Nur auf ihrer eigenen Seite lebt die Figur; eine eingefügte Kopie anderswo ist ein Schnappschuss.
  const own = page !== undefined && ownCharBlock(page)?.id === block.id;
  const editable = own && !readOnly && pageId !== null;
  const set = characterFieldSet(sets);
  const fieldSet = sheetFieldSet(set);
  const e = block.char.e;
  const waiting = block.outbox ? Object.keys(block.outbox).length : 0;
  // Dieselbe Rechnung wie in der Spieler-App – mit dem Regelwerk aus den eigenen Seiten (nicht erst nach der Freigabe).
  const rules = campaignRulesOf(ws);
  const derived = useMemo(() => characterDerived(rules, fieldSet?.fields ?? [], e), [rules, fieldSet, e]);

  const labelCtx = { history: block.history, pageTitle: (id: string) => ws.get(id)?.title };

  const imageUrl = (hash: string): string | null => {
    const file = state.images[hash];
    return file ? app.imageUrl(file) : null;
  };

  return (
    <div className="char-block">
      <div className="char-head">
        <span className="char-kind">Spielerfigur</span>
        <span className="char-owner">{block.owner ? `Spieler: ${block.owner}` : 'Spieler unbekannt'}</span>
        {waiting > 0 && (
          <span className="char-wait" title="Diese Änderungen sind in der Kampagne gespeichert und gehen hinaus, sobald der Dienst erreichbar ist">
            {waiting === 1 ? '1 Änderung wartet auf den Dienst' : `${waiting} Änderungen warten auf den Dienst`}
          </span>
        )}
        <span className="grow" />
        {block.history.length > 0 && (
          <button type="button" className="ww-ghost" aria-expanded={historyOpen} onClick={() => setHistoryOpen(!historyOpen)} title="Was beim Abgleich verdrängt wurde">
            <History size={13} /> Verlauf ({block.history.length})
          </button>
        )}
      </div>
      {!own && <p className="char-note">Kopie der Figur „{charName(e) || 'ohne Namen'}“ – sie lebt auf ihrer eigenen Seite in der Gruppe.</p>}
      {historyOpen && (
        <ul className="char-history">
          {block.history.map((l) => {
            const current = e[l.path];
            const same = current !== undefined && sameJson(current.v, l.v);
            return (
              <li key={`${l.path}:${l.s.at}:${l.s.n}:${l.s.by}`}>
                <span className="char-hist-what">{pathLabel(l.path, set?.fields ?? [], e, labelCtx)}</span>
                <span className="char-hist-value">{valueText(l.v)}</span>
                <span className="char-hist-who">
                  {lostBy(l)}, {when(l.s.at)}
                </span>
                {editable && (
                  <button
                    type="button"
                    className="ww-ghost"
                    disabled={same}
                    title={same ? 'Steht gerade so auf dem Bogen' : 'Diesen Wert wieder eintragen (auch beim Spieler)'}
                    onClick={() => pageId && link.commitEntries(pageId, restoreEntries(l, link.stamp(), { history: block.history, entries: e }))}
                  >
                    <RotateCcw size={12} /> zurückholen
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <CharacterSheet
        fieldSet={fieldSet}
        entries={e}
        readOnly={!editable}
        imageUrl={imageUrl}
        newId={makeId}
        missingHint={characterSetHint(sets) ?? undefined}
        derived={derived}
        rules={rules}
        ruleText={(id, section) => {
          // Regeltext im Seitenfenster: Absätze der Seite (bzw. des Abschnitts) als schlichter Text (Geheimnisse nicht – auch hier nicht).
          const p = ws.get(id);
          const doc = p ? (section ? docSection(p.content, section) : p.content) : null;
          const paras = (doc?.content ?? []).map((n) => plainText(n, { skipSecrets: true }).trim()).filter(Boolean);
          return paras.length ? (
            <div className="cs-rule-text">
              {paras.map((t, i) => (
                <p key={i}>{t}</p>
              ))}
            </div>
          ) : null;
        }}
        onChange={(changes) => {
          if (editable && pageId) link.editChar(pageId, changes);
        }}
      />
    </div>
  );
}
