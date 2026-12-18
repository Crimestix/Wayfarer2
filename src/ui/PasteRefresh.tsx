/**
 * „Eingefügte Regeln nachbessern …“: Talente, Hintergründe, Klassen, Unterklassen, Merkmale und Gegenstände, die früher per „Aus Text
 * übernehmen“ kamen, bekommen, was die Erkennung heute aus ihrem eigenen Text liest (Talent-Wahlen, Talent und
 * Startausrüstung der Hintergründe, Stufen-Block, Zaubertabelle und Zauberwahl …). Vorschau nach Gruppen mit einem
 * Häkchen je Seite; erst „Übernehmen“ schreibt, danach lässt es sich mit einer Meldung in einem Schritt zurücknehmen.
 * Rechnen tut domain/pasteRepair.
 */
import { useMemo, useState } from 'react';
import { refreshSiblings, type PasteRefreshItem } from '../domain/pasteRefresh';
import { pickRepairItems, planRulesRepair, planTemporaryNotes, REPAIR_GROUPS, repairGroupOf, undoRulesRepair } from '../domain/pasteRepair';
import { choiceText, effectText } from '../domain/ruleForm';
import { flushEditors, reloadEditors } from '../editor/flush';
import type { Page } from '../domain/types';
import { useApp, useWorkspace } from './context';
import { Dialog } from './Menu';
import { usePlayerLink } from './playerLink';

function itemLines(it: PasteRefreshItem, title: (id: string) => string | null): string[] {
  const siblings = refreshSiblings(it);
  return [
    ...it.added.choices.map((c) => `Wahl: ${choiceText(c, title, [], siblings)}`),
    ...it.added.effects.map((e) => effectText(e, title, siblings)),
    ...it.added.extended.map((x) => (/^(Talent|Startausrüstung|Stufen-Block|ohne Gegenstandsseite|schon anders gesetzt|Neuer Gegenstand-Baustein|Grundgegenstand)\b/.test(x) ? x : `ergänzt: ${x}`)),
  ];
}

const pagesWord = (n: number): string => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Seite' : 'Seiten'}`;

export function PasteRefreshDialog({ onClose, onOpenPlayers }: { onClose: () => void; onOpenPlayers?: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const { state: link } = usePlayerLink(ws);
  const [removeJunk, setRemoveJunk] = useState(false);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const plan = useMemo(() => planRulesRepair(ws.all(), 0, { removeSuspicious: removeJunk }), [ws, removeJunk]);
  const notes = useMemo(() => planTemporaryNotes(ws.all()), [ws]);
  const noteOf = new Map(notes.map((n) => [n.pageId, n]));
  const looseNotes = notes.filter((n) => !plan.some((it) => it.pageId === n.pageId));
  const title = (id: string) => ws.get(id)?.title ?? null;
  const junk = plan.flatMap((it) => it.suspicious.map((s) => `${it.title}: „${s}“`));
  const picked = new Set(pickRepairItems(plan, skipped).map((i) => i.pageId));
  const groups = REPAIR_GROUPS.map((g) => ({ name: g, items: plan.filter((it) => repairGroupOf(it.page) === g) })).filter((g) => g.items.length);

  const toggle = (ids: readonly string[], on: boolean) =>
    setSkipped((cur) => {
      const next = new Set(cur);
      for (const id of ids) {
        if (on) next.delete(id);
        else next.add(id);
      }
      return next;
    });

  const run = () => {
    flushEditors();
    // Vorschläge, die nur einen Satzrest nennen, ändern die Seite nicht – sie werden nicht geschrieben.
    const items = pickRepairItems(planRulesRepair(ws.all(), Date.now(), { removeSuspicious: removeJunk }), skipped).filter((i) => {
      const cur = ws.get(i.pageId);
      return !cur || JSON.stringify([cur.content, cur.tabs]) !== JSON.stringify([i.page.content, i.page.tabs]);
    });
    if (!items.length) return;
    const before = items.map((i) => ws.get(i.pageId)).filter((p): p is Page => p !== undefined);
    const applied = items.map((i) => i.page);
    ws.put(applied, { immediate: true });
    for (const i of items) reloadEditors(i.page.id, { history: false });
    onClose();
    const released = link.savedRules !== null || Boolean(link.rules);
    let kept = 0;
    app.notify({
      text: `Regeln nachgebessert: ${pagesWord(items.length)}. Dein Text ist unverändert.${released ? ' Regelwerk neu freigeben, damit die Spieler den neuen Stand bekommen.' : ''}`,
      undo: () => {
        flushEditors();
        // Nur Seiten, die seitdem unverändert sind, kommen zurück – nichts Späteres geht verloren.
        const back = undoRulesRepair(before, applied, (id) => ws.get(id), Date.now());
        kept = back.kept;
        if (back.pages.length) {
          ws.put(back.pages, { immediate: true });
          for (const p of back.pages) reloadEditors(p.id, { history: false });
        }
      },
      undone: () => (kept ? `Zurückgenommen – ${pagesWord(kept)} seither geändert, ${kept === 1 ? 'sie bleibt' : 'sie bleiben'}, wie ${kept === 1 ? 'sie ist' : 'sie sind'}.` : 'Zurückgenommen.'),
      ...(released && onOpenPlayers ? { action: { label: 'Spieler am Tisch …', run: onOpenPlayers } } : {}),
    });
  };

  return (
    <Dialog title="Eingefügte Regeln nachbessern" onClose={onClose} width={640}>
      <div className="srd-import">
        {plan.length === 0 && looseNotes.length === 0 ? (
          <p className="dialog-text">Alles auf dem neuesten Stand – alle eingefügten Regelseiten haben, was Weltwerk heute aus ihrem Text liest.</p>
        ) : (
          <>
            {plan.length === 0 && <p className="dialog-text">Nichts zu ergänzen – nur Hinweise zum selbst Prüfen. Es wird nichts geändert.</p>}
            {plan.length > 0 && <p className="dialog-text">
              {plan.length === 1 ? 'Eine eingefügte Seite bekommt' : `${plan.length.toLocaleString('de-DE')} eingefügte Seiten bekommen`}, was Weltwerk heute aus ihrem Text
              liest. Es kommt nur Fehlendes dazu – vorhandene Wahlen, Wirkungen und deine eigenen Änderungen bleiben, wie sie sind, gespeicherte Wahlen der Figuren
              bleiben gültig. Neue Wahlen erscheinen bei den Figuren als offen. Abgewählte Seiten bleiben unverändert.
            </p>}
            {groups.map((g) => {
              const ids = g.items.map((i) => i.pageId);
              const all = ids.every((id) => picked.has(id));
              return (
                <div key={g.name}>
                  <label className="w1-check">
                    <input type="checkbox" checked={all} onChange={() => toggle(ids, !all)} />
                    <strong>
                      {g.name} ({g.items.length.toLocaleString('de-DE')})
                    </strong>
                  </label>
                  <ul className="srd-import-list">
                    {g.items.map((it) => (
                      <li key={it.pageId}>
                        <label className="w1-check">
                          <input type="checkbox" checked={picked.has(it.pageId)} onChange={() => toggle([it.pageId], !picked.has(it.pageId))} />
                          <strong>{it.title}</strong>
                        </label>
                        {itemLines(it, title).map((l) => (
                          <div key={l} className="muted">
                            {l}
                          </div>
                        ))}
                        {noteOf.get(it.pageId)?.effects.map((e) => (
                          <div key={`t-${effectText(e, title)}`} className="muted">
                            Wirkt vermutlich nur zeitweise (bleibt, bitte selbst prüfen): {effectText(e, title)}
                          </div>
                        ))}
                        {it.needs && !picked.has(it.needs) && <div className="muted">Braucht die Ergänzung von „{title(it.needs) ?? '?'}“ – bleibt deshalb aus.</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {looseNotes.length > 0 && (
              <div>
                <strong>Nur Hinweise ({looseNotes.length.toLocaleString('de-DE')})</strong>
                <ul className="srd-import-list">
                  {looseNotes.map((n) => (
                    <li key={n.pageId}>
                      <strong>{n.title}</strong>
                      {n.effects.map((e) => (
                        <div key={effectText(e, title)} className="muted">
                          Wirkt vermutlich nur zeitweise (bleibt, bitte im Baustein selbst prüfen): {effectText(e, title)}
                        </div>
                      ))}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {junk.length > 0 && (
              <label className="w1-check">
                <input type="checkbox" checked={removeJunk} onChange={() => setRemoveJunk(!removeJunk)} />
                <span>Übungen entfernen, die nur ein Satzrest sind ({junk.join('; ')})</span>
              </label>
            )}
          </>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {plan.length ? 'Abbrechen' : 'Schließen'}
        </button>
        {plan.length > 0 && (
          <button type="button" className="btn primary" onClick={run} disabled={picked.size === 0}>
            {picked.size === plan.length ? 'Übernehmen' : `${pagesWord(picked.size)} übernehmen`}
          </button>
        )}
      </div>
    </Dialog>
  );
}
