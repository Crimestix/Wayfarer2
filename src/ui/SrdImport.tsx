/**
 * „Regelwerk übernehmen … (SRD 5.2.1, 5E-kompatibel)“: der Spielleiter startet es selbst. Zeigt, was kommt, und den
 * Lizenzhinweis; „Übernehmen“ legt alles in einem Schritt an. Verändertes bleibt unberührt, nichts wird gelöscht.
 */
import { useEffect, useMemo, useState } from 'react';
import { AREA_INFO } from '../domain/areas';
import type { SrdStructure } from '../domain/srdFormat';
import {
  knownSrdIds, planSrdImport, srdComingLines, srdHasWork, srdIsReimport, srdResultText, SRD_IMPORTED_SETTING,
  type SrdImportReport, type SrdPlanArea, type SrdSnapshot,
} from '../domain/srdImport';
import { planRuleBackfill } from '../domain/srdRules';
import { flushEditors, reloadEditors } from '../editor/flush';
import { loadSrdSnapshot } from '../import/srdSnapshot';
import { useWorkspace } from './context';
import { Dialog } from './Menu';

type Phase =
  | { k: 'loading' }
  | { k: 'failed'; text: string }
  | { k: 'ready'; snapshot: SrdSnapshot; structure: SrdStructure; imported: string[] }
  | { k: 'working'; text: string }
  | { k: 'done'; text: string; warn: string | null };

const AREA_NAMES: Record<SrdPlanArea, string> = {
  rules: AREA_INFO.rules.name,
  bestiary: AREA_INFO.bestiary.name,
  spells: AREA_INFO.spells.name,
  items: AREA_INFO.items.name,
  party: AREA_INFO.party.name,
  templates: AREA_INFO.templates.name,
};

/**
 * Einen Atemzug warten, damit der Dialog den Fortschritt zeigt, bevor die Arbeit beginnt. Ist das Fenster verdeckt oder
 * verkleinert, kommt kein Bildaufbau – dann geht es nach kurzer Zeit trotzdem weiter.
 */
const frame = () =>
  new Promise<void>((r) => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      setTimeout(r, 0);
    };
    requestAnimationFrame(go);
    setTimeout(go, 50);
  });

export function SrdImportDialog({ onClose }: { onClose: () => void }) {
  const ws = useWorkspace();
  const [phase, setPhase] = useState<Phase>({ k: 'loading' });
  const [restoreMissing, setRestoreMissing] = useState(false);
  /** Feldlisten, denen der Spielleiter die Anordnung als Wertekasten trotz eigener Änderungen ergänzen lässt. */
  const [addLayout, setAddLayout] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [{ snapshot, structure }, setting] = await Promise.all([loadSrdSnapshot(), ws.store.loadSetting(SRD_IMPORTED_SETTING).catch(() => null)]);
        let raw: unknown = null;
        try {
          raw = setting ? JSON.parse(setting) : null;
        } catch {
          raw = null;
        }
        if (alive) setPhase({ k: 'ready', snapshot, structure, imported: knownSrdIds(raw, ws.all()) });
      } catch (e) {
        if (alive) setPhase({ k: 'failed', text: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      alive = false;
    };
  }, [ws]);

  // Vorschau: dieselbe Planung wie beim Übernehmen, nur ohne zu schreiben.
  const preview: SrdImportReport | null = useMemo(
    () => (phase.k === 'ready' ? planSrdImport(phase.snapshot, phase.structure, ws.all(), phase.imported, 0, { restoreMissing, addLayout }).report : null),
    [phase, ws, restoreMissing, addLayout],
  );

  // Regelbausteine für den Charakterbau in früher übernommene Seiten nachtragen (Text bleibt, wie er ist).
  const backfill = useMemo(() => (phase.k === 'ready' ? planRuleBackfill(ws.all(), phase.snapshot, phase.structure, 0) : []), [phase, ws]);

  const runBackfill = async () => {
    if (phase.k !== 'ready') return;
    const { snapshot, structure } = phase;
    flushEditors();
    setPhase({ k: 'working', text: 'Regelbausteine werden nachgetragen …' });
    await frame();
    try {
      const items = planRuleBackfill(ws.all(), snapshot, structure, Date.now());
      ws.put(items.map((i) => i.page), { immediate: true });
      // Offene Editoren zeigen sofort den Stand mit den Bausteinen – sonst schriebe ihr nächstes Speichern den alten
      // Text (ohne Bausteine) zurück.
      for (const i of items) reloadEditors(i.page.id, { history: false });
      await ws.flush();
      const saved = ws.saveState !== 'error';
      setPhase({
        k: 'done',
        text: `Regelbausteine nachgetragen: ${items.length.toLocaleString('de-DE')} Seiten. Dein Text ist unverändert.`,
        warn: saved ? null : 'Noch nicht alles gespeichert – Weltwerk versucht es gleich weiter. Bitte das Programm noch nicht schließen.',
      });
    } catch (e) {
      setPhase({ k: 'done', text: 'Das Nachtragen ist nicht ganz durchgelaufen.', warn: e instanceof Error ? e.message : String(e) });
    }
  };

  const run = async () => {
    if (phase.k !== 'ready') return;
    const { snapshot, structure, imported } = phase;
    flushEditors();
    setPhase({ k: 'working', text: 'Seiten werden vorbereitet …' });
    await frame();
    try {
      const t0 = performance.now();
      const plan = planSrdImport(snapshot, structure, ws.all(), imported, Date.now(), { restoreMissing, addLayout });
      setPhase({ k: 'working', text: `${plan.pages.length.toLocaleString('de-DE')} Seiten werden gespeichert …` });
      await frame();
      // Alles in einem Schritt (eine Übergabe an die Ablage, dort eine Transaktion).
      ws.put(plan.pages, { immediate: true });
      for (const p of plan.pages) reloadEditors(p.id, { history: false });
      await ws.flush();
      await ws.store.saveSetting(SRD_IMPORTED_SETTING, JSON.stringify(plan.imported));
      const ms = Math.round(performance.now() - t0);
      const saved = ws.saveState !== 'error';
      setPhase({
        k: 'done',
        text: `Übernommen: ${srdResultText(plan.report.counts)}.`,
        warn: saved ? null : 'Noch nicht alles gespeichert – Weltwerk versucht es gleich weiter. Bitte das Programm noch nicht schließen.',
      });
      console.info(`SRD 5.2.1: ${plan.pages.length} Seiten in ${ms} ms übernommen`);
    } catch (e) {
      setPhase({ k: 'done', text: 'Die Übernahme ist nicht ganz durchgelaufen.', warn: e instanceof Error ? e.message : String(e) });
    }
  };

  const ready = phase.k === 'ready' ? phase : null;
  const counts = preview?.counts ?? null;
  const again = counts !== null && srdIsReimport(counts);
  const offers = preview?.layoutOffer ?? [];
  const work = counts !== null && srdHasWork(counts, offers.length);

  return (
    <Dialog title="Regelwerk übernehmen (SRD 5.2.1, 5E-kompatibel)" onClose={phase.k === 'working' ? () => undefined : onClose} width={560}>
      <div className="srd-import">
        {phase.k === 'loading' && <p className="dialog-text muted">Datenstand wird geladen …</p>}
        {phase.k === 'failed' && <p className="dialog-text danger-text">{phase.text}</p>}
        {ready && preview && counts && (
          <>
            <p className="dialog-text">
              Die Regeln des Systemreferenzdokuments 5.2.1 in der offiziellen deutschen Fassung, als ganz normale Seiten: Regeln, Zustände, Klassen mit ihren Merkmalen,
              Spezies, Hintergründe, Talente, Zauber, Wesen und Gegenstände. Der englische Name steht jeweils als Zweitname dabei. Jede Seite lässt sich ändern,
              verschieben oder löschen.
            </p>
            {again ? (
              <p className="dialog-text">
                Schon übernommen. Diesmal: {srdResultText({ ...counts, same: 0 })}
                {counts.same > 0 ? `; ${counts.same.toLocaleString('de-DE')} Seiten sind schon aktuell` : ''}.
              </p>
            ) : (
              <ul className="srd-import-list">
                {srdComingLines(preview.byArea, AREA_NAMES).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
            {preview.statblocks > 0 && (
              <p className="dialog-text">
                {preview.statblocks === 1 ? 'Ein Wesen bekommt' : `${preview.statblocks.toLocaleString('de-DE')} Wesen bekommen`} den neuen Wertekasten.
              </p>
            )}
            {offers.map((name) => (
              <label key={name} className="w1-check">
                <input type="checkbox" checked={addLayout} onChange={() => setAddLayout(!addLayout)} />
                <span>Feldliste „{name}“ hast du verändert – Anordnung als Wertekasten trotzdem ergänzen (deine Felder bleiben, nur Neues kommt dazu)</span>
              </label>
            ))}
            {counts.missing > 0 || restoreMissing ? (
              <label className="w1-check">
                <input type="checkbox" checked={restoreMissing} onChange={() => setRestoreMissing(!restoreMissing)} />
                <span>Fehlende wieder anlegen (Seiten, die du endgültig gelöscht hast)</span>
              </label>
            ) : null}
            {backfill.length > 0 && (
              <p className="dialog-text">
                {backfill.length === 1 ? 'Eine Seite hat' : `${backfill.length.toLocaleString('de-DE')} Seiten haben`} noch keine oder unbearbeitete ältere Regelbausteine für den
                Charakterbau (Klasse, Spezies, Hintergrund, Talent, Fähigkeit – etwa Wachsam, Bogenschießen, Einfallsreich, Durchschnaufen und Handauflegen, die jetzt
                rechnen). „Regelbausteine nachtragen“ fügt sie ein bzw. ergänzt sie – dein Text und selbst geänderte Bausteine bleiben, wie sie sind.
              </p>
            )}
            {!again && <p className="dialog-text muted">Die leeren Vorlagen sind für Eigenes: eine eigene Klasse oder ein eigenes Wesen sieht dann aus wie die übernommenen.</p>}
            <p className="dialog-text srd-import-license">
              {ready.structure.attribution.statement} {ready.structure.attribution.disclaimer}
            </p>
          </>
        )}
        {phase.k === 'working' && <p className="dialog-text">{phase.text}</p>}
        {phase.k === 'done' && (
          <>
            <p className="dialog-text">{phase.text}</p>
            {phase.warn && <p className="dialog-text danger-text">{phase.warn}</p>}
          </>
        )}
      </div>
      <div className="dialog-actions">
        {phase.k === 'ready' && (work || backfill.length > 0) ? (
          <>
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            {backfill.length > 0 && (
              <button type="button" className={work ? 'btn' : 'btn primary'} onClick={() => void runBackfill()}>
                Regelbausteine nachtragen
              </button>
            )}
            {work && (
              <button type="button" className="btn primary" onClick={() => void run()}>
                Übernehmen
              </button>
            )}
          </>
        ) : phase.k === 'working' ? (
          <button type="button" className="btn" disabled>
            Übernimmt …
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={onClose}>
            Schließen
          </button>
        )}
      </div>
    </Dialog>
  );
}
