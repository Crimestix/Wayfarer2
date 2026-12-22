/**
 * „Regeln auffrischen …“: ältere Regelseiten bekommen, was Weltwerk heute aus ihnen lesen kann – fehlende Bausteine
 * des SRD und was die Erkennung heute aus dem Text eingefügter Seiten liest (Talent-Wahlen, Startausrüstung der
 * Hintergründe, Stufen-Block, Zaubertabelle und Zauberwahl …). Vorschau nach Gruppen mit einem Häkchen je Seite; erst
 * ein Klick schreibt, danach lässt es sich mit einer Meldung in einem Schritt zurücknehmen. Derselbe Schritt steckt
 * hinter „Auffrischen“ im Hinweis (ui/RulesHint). Rechnen tut domain/rulesRefresh.
 */
import { useEffect, useMemo, useState } from 'react';
import { refreshSiblings, type PasteRefreshItem } from '../domain/pasteRefresh';
import { pickRepairItems, planTemporaryNotes, REPAIR_GROUPS, repairGroupOf } from '../domain/pasteRepair';
import { campaignRulesMemo } from '../domain/campaignRules';
import { choiceText, effectText, withNames, type TitleOf } from '../domain/ruleForm';
import { ruleNames } from '../domain/ruleNames';
import { needsSrdData, planRulesRefresh, undoRulesRefresh, type RefreshOptions, type RulesRefreshItem, type SrdData } from '../domain/rulesRefresh';
import { flushEditors, reloadEditors } from '../editor/flush';
import { loadSrdSnapshot } from '../import/srdSnapshot';
import type { Page } from '../domain/types';
import type { Workspace } from '../storage/workspace';
import { useApp, useWorkspace, type AppApi } from './context';
import { Dialog } from './Menu';

function repairLines(it: PasteRefreshItem, title: TitleOf): string[] {
  const siblings = refreshSiblings(it);
  return [
    ...(it.removed ?? []).map((e) => `Entfällt (früher falsch gelesen): ${effectText(e, title, siblings)}`),
    ...it.added.choices.map((c) => `Wahl: ${choiceText(c, title, [], siblings)}`),
    ...it.added.effects.map((e) => effectText(e, title, siblings)),
    ...it.added.extended.map((x) => (/^(Talent|Startausrüstung|Stufen-Block|ohne Gegenstandsseite|schon anders gesetzt|Neuer Gegenstand-Baustein|Grundgegenstand|Werkzeug)\b/.test(x) ? x : `ergänzt: ${x}`)),
  ];
}

function itemLines(it: RulesRefreshItem, title: TitleOf): string[] {
  const added = it.backfill?.added.length ?? 0;
  const patched = it.backfill?.patched.length ?? 0;
  return [
    ...(added ? [added === 1 ? 'Neuer Regelbaustein aus dem SRD' : `${added} neue Regelbausteine aus dem SRD`] : []),
    ...(patched ? ['Älterer Regelbaustein aus dem SRD ergänzt'] : []),
    ...(it.repair ? repairLines(it.repair, title) : []),
  ];
}

const pagesWord = (n: number): string => `${n.toLocaleString('de-DE')} ${n === 1 ? 'Seite' : 'Seiten'}`;

/** Datenstand des SRD laden, wenn die Kampagne übernommene Seiten hat (sonst wird nur Eingefügtes geprüft). */
export async function srdDataFor(ws: Workspace): Promise<SrdData | null> {
  return needsSrdData(ws.all()) ? loadSrdSnapshot() : null;
}

/** Auffrischen: auf dem jetzigen Stand neu planen, in einem Schritt schreiben, „Zurücknehmen“ anbieten. Liefert die Zahl der Seiten. */
export function applyRulesRefresh(app: AppApi, ws: Workspace, srd: SrdData | null, opts: RefreshOptions = {}): number {
  flushEditors();
  const items = planRulesRefresh(ws.all(), srd, Date.now(), opts).filter((i) => i.changes);
  if (!items.length) return 0;
  const before = items.map((i) => ws.get(i.pageId)).filter((p): p is Page => p !== undefined);
  const applied = items.map((i) => i.page);
  const write = (pages: Page[]) => {
    ws.put(pages, { immediate: true });
    // Offene Editoren zeigen sofort den neuen Stand – sonst schriebe ihr nächstes Speichern den alten zurück.
    for (const p of pages) reloadEditors(p.id, { history: false });
  };
  write(applied);
  let kept = 0;
  app.notify({
    text: `Regeln aufgefrischt: ${pagesWord(items.length)}. Dein Text ist unverändert.`,
    undo: () => {
      flushEditors();
      // Nur Seiten, die seitdem unverändert sind, kommen zurück – nichts Späteres geht verloren.
      const back = undoRulesRefresh(before, applied, (id) => ws.get(id), Date.now());
      kept = back.kept;
      if (back.pages.length) write(back.pages);
    },
    undone: () => (kept ? `Zurückgenommen – ${pagesWord(kept)} seither geändert, ${kept === 1 ? 'sie bleibt' : 'sie bleiben'}, wie ${kept === 1 ? 'sie ist' : 'sie sind'}.` : 'Zurückgenommen.'),
  });
  return items.length;
}

type Loaded = { srd: SrdData | null; problem: string | null };

export function PasteRefreshDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let alive = true;
    srdDataFor(ws).then(
      (srd) => alive && setLoaded({ srd, problem: null }),
      (e: unknown) => alive && setLoaded({ srd: null, problem: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      alive = false;
    };
  }, [ws]);
  if (loaded) return <RefreshList loaded={loaded} onClose={onClose} />;
  return (
    <Dialog title="Regeln auffrischen" onClose={onClose} width={640}>
      <p className="dialog-text muted">Prüfe die Regelseiten …</p>
    </Dialog>
  );
}

function RefreshList({ loaded, onClose }: { loaded: Loaded; onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const [removeJunk, setRemoveJunk] = useState(false);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const full = useMemo(() => planRulesRefresh(ws.all(), loaded.srd, 0, { removeSuspicious: removeJunk }), [ws, loaded, removeJunk]);
  // Zum Ankreuzen steht nur, was sich wirklich ändert; der Rest sind Hinweise.
  const plan = useMemo(() => full.filter((it) => it.changes), [full]);
  const changing = plan.length;
  const unchanged = full.filter((it) => !it.changes);
  const notes = useMemo(() => planTemporaryNotes(ws.all()), [ws]);
  // Namen der Vorräte und Spalten nach dem Auffrischen – neue Zeilen nennen auch neue Vorräte.
  const names = useMemo(() => {
    const next = new Map(full.map((it) => [it.pageId, it.page]));
    return ruleNames(campaignRulesMemo()(ws.all().map((p) => next.get(p.id) ?? p)));
  }, [ws, full]);
  const title = withNames((id) => ws.get(id)?.title ?? null, () => names);
  // Was das Auffrischen selbst zurücknimmt, braucht keinen Hinweis mehr.
  const gone = new Map(plan.map((it) => [it.pageId, new Set((it.repair?.removed ?? []).map((e) => effectText(e, title)))]));
  const noteOf = new Map(notes.map((n) => [n.pageId, { ...n, effects: n.effects.filter((e) => !gone.get(n.pageId)?.has(effectText(e, title))) }]));
  const looseNotes = notes.filter((n) => !plan.some((it) => it.pageId === n.pageId));
  const looseLines = unchanged.map((it) => ({ it, lines: itemLines(it, title) })).filter((x) => x.lines.length);
  const junk = full.flatMap((it) => (it.repair?.suspicious ?? []).map((s) => `${it.title}: „${s}“`));
  // Was auf einer abgewählten Seite aufbaut, fällt mit weg.
  const repairs = plan.flatMap((it) => (it.repair ? [it.repair] : []));
  const kept = new Set(pickRepairItems(repairs, skipped).map((i) => i.pageId));
  const picked = new Set(plan.filter((it) => !skipped.has(it.pageId) && (!it.repair || kept.has(it.pageId) || it.backfill)).map((it) => it.pageId));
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
    if (applyRulesRefresh(app, ws, loaded.srd, { removeSuspicious: removeJunk, skipped }) > 0) onClose();
  };

  return (
    <Dialog title="Regeln auffrischen" onClose={onClose} width={640}>
      <div className="srd-import">
        {loaded.problem && <p className="dialog-text danger-text">Die SRD-Seiten ließen sich nicht prüfen: {loaded.problem}</p>}
        {plan.length === 0 && looseNotes.length === 0 && looseLines.length === 0 && junk.length === 0 ? (
          <p className="dialog-text">Alles auf dem neuesten Stand. SRD-Regelbausteine, die du selbst geändert oder gelöscht hast, bleiben, wie sie sind.</p>
        ) : (
          <>
            {changing === 0 && <p className="dialog-text">Nichts zu ergänzen – nur Hinweise zum selbst Prüfen. Es wird nichts geändert.</p>}
            {changing > 0 && <p className="dialog-text">
              {changing === 1 ? 'Eine Seite bekommt' : `${changing.toLocaleString('de-DE')} Seiten bekommen`}, was Weltwerk heute aus {changing === 1 ? 'ihr' : 'ihnen'} lesen kann. Fehlendes kommt
              dazu, früher falsch Gelesenes entfällt – dein Text und deine eigenen Änderungen bleiben, wie sie sind, gespeicherte Wahlen der Figuren bleiben gültig. Neue Wahlen erscheinen bei
              den Figuren als offen. Abgewählte Seiten bleiben unverändert.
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
                        {it.repair?.needs && !kept.has(it.pageId) && !skipped.has(it.pageId) && <div className="muted">Braucht die Ergänzung von „{title(it.repair.needs) ?? '?'}“ – bleibt deshalb aus.</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {looseNotes.length + looseLines.length > 0 && (
              <div>
                <strong>Nur Hinweise – hier wird nichts geändert ({(looseNotes.length + looseLines.length).toLocaleString('de-DE')})</strong>
                <ul className="srd-import-list">
                  {looseLines.map(({ it, lines }) => (
                    <li key={`u-${it.pageId}`}>
                      <strong>{it.title}</strong>
                      {lines.map((l) => (
                        <div key={l} className="muted">
                          {l.replace(/^ergänzt: /, '')}
                        </div>
                      ))}
                    </li>
                  ))}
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
          {changing ? 'Abbrechen' : 'Schließen'}
        </button>
        {changing > 0 && (
          <button type="button" className="btn primary" onClick={run} disabled={picked.size === 0}>
            {picked.size === plan.length ? 'Auffrischen' : `${pagesWord(picked.size)} auffrischen`}
          </button>
        )}
      </div>
    </Dialog>
  );
}
