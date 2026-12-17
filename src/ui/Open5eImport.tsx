/**
 * „Aus Open5e …“ im Fenster „Aus Text übernehmen“: Bücher von api.open5e.com (frei lizenziert: SRD, OGL, CC-BY) mit
 * Verlag, Regelstand und Lizenz; je Buch Häkchen, dazu die Arten (Zauber, Magische Gegenstände, Talente). „Laden“ holt
 * die Datensätze, formt sie in src/domain/open5e.ts zu Einträgen und übergibt sie der gewohnten Vorschau – angelegt
 * wird erst dort mit „Anlegen“. Das SRD ist abgewählt vorbelegt (liegt schon deutsch im Regelwerk), bleibt wählbar.
 */
import { useEffect, useRef, useState } from 'react';
import { O5_KIND_NAMES, O5_KINDS, O5_SRD_DOCS, o5DocumentNote, o5Records, open5eFiles, type O5Document, type O5Kind } from '../domain/open5e';
import type { BulkFile } from '../domain/pasteBulk';
import { fetchAllRecords, fetchDocuments } from './open5eClient';

export function Open5ePicker(props: { busy: boolean; onLoaded: (files: BulkFile[], skipped: string[]) => void; onProgress: (text: string | null) => void }) {
  const [docs, setDocs] = useState<O5Document[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [kinds, setKinds] = useState<ReadonlySet<O5Kind>>(new Set(['spells', 'magicitems', 'feats']));
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchDocuments({ signal: ctrl.signal })
      .then((list) => setDocs(list.filter((d) => !/icons?$/i.test(d.key))))
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : 'Open5e ist nicht erreichbar.');
      });
    return () => {
      ctrl.abort();
      abort.current?.abort();
    };
  }, []);

  const toggle = <T,>(set: ReadonlySet<T>, v: T): Set<T> => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    return next;
  };

  const load = async () => {
    if (!docs) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    const files: BulkFile[] = [];
    const skipped: string[] = [];
    try {
      for (const d of docs.filter((x) => picked.has(x.key))) {
        for (const k of O5_KINDS.filter((x) => kinds.has(x))) {
          props.onProgress(`Hole ${O5_KIND_NAMES[k]} aus „${d.name}“ …`);
          const raw = await fetchAllRecords(k, d.key, {
            signal: ctrl.signal,
            onProgress: (done, total) => props.onProgress(`Hole ${O5_KIND_NAMES[k]} aus „${d.name}“ … ${done.toLocaleString('de-DE')} von ${total.toLocaleString('de-DE')}`),
          });
          const { records, invalid } = o5Records(k, raw);
          if (invalid) skipped.push(`${invalid} unlesbare Datensätze (${O5_KIND_NAMES[k]}, ${d.name})`);
          // Quellenangabe mit Lizenz und Autor: die Angaben des Buchs aus der Bücherliste (am Datensatz fehlen sie).
          files.push(...open5eFiles(k, records.map((r) => ({ ...r, document: d }))));
        }
      }
      props.onProgress(null);
      props.onLoaded(files, skipped);
    } catch (e: unknown) {
      props.onProgress(null);
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : 'Open5e ist nicht erreichbar.');
    }
  };

  return (
    <div className="open5e-picker">
      <p className="dialog-text muted">
        Frei lizenzierte Regeln von Open5e (u. a. Kobold Press, Level Up, Green Ronin) – englisch, meist für 5e 2014 geschrieben. Jede Seite bekommt die Quellenangabe;
        was es schon gibt (auch deutsche SRD-Seiten über ihren englischen Zweitnamen), wird übersprungen.
      </p>
      {error && <p className="dialog-text paste-import-empty">{error}</p>}
      {!docs && !error && <p className="dialog-text muted">Lade Bücher …</p>}
      {docs && (
        <>
          <div className="open5e-docs" role="group" aria-label="Bücher">
            {docs.map((d) => (
              <label key={d.key} className="open5e-doc">
                <input type="checkbox" checked={picked.has(d.key)} onChange={() => setPicked((p) => toggle(p, d.key))} />
                <span className="open5e-doc-main">
                  <span>{d.name}</span>
                  <span className="muted">
                    {o5DocumentNote(d)}
                    {O5_SRD_DOCS.has(d.key) ? ' · schon auf Deutsch im Regelwerk' : ''}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <div className="open5e-kinds">
            {O5_KINDS.map((k) => (
              <label key={k}>
                <input type="checkbox" checked={kinds.has(k)} onChange={() => setKinds((s) => toggle(s, k))} /> {O5_KIND_NAMES[k]}
              </label>
            ))}
            <span className="open5e-spacer" />
            {props.busy ? (
              <button type="button" className="btn" onClick={() => abort.current?.abort()}>
                Abbrechen
              </button>
            ) : (
              <button type="button" className="btn primary" disabled={picked.size === 0 || kinds.size === 0} onClick={() => void load()}>
                Laden
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
