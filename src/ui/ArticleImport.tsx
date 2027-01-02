/** „Dateien importieren …“: Markdown-Artikel und Statblocks (JSON) als neue Seiten. Vorhandene Seiten bleiben unberührt. */
import { useMemo, useRef, useState } from 'react';
import { AREA_INFO, SECTION_ORDER } from '../domain/areas';
import { dropCommonFolder, pageNamed, planArticles, readArticle, type ArticleItem } from '../domain/articleImport';
import { readCreatures, type CreatureDraft } from '../domain/creatureJson';
import { creatureFormFrom, creatureFormOf, planCreatures } from '../domain/creaturePage';
import { makeId } from '../domain/pages';
import { undoPasteImport } from '../domain/pastePlan';
import { looksLikeTimeline, TIMELINE_FORMAT } from '../domain/timelineFile';
import type { Page, Section } from '../domain/types';
import { flushEditors } from '../editor/flush';
import { loadSrdSnapshot } from '../import/srdSnapshot';
import { isTauri } from '../storage/tauriStore';
import { pickRuleFiles, pickRuleFolder, readDropped, readFileList, type RawTextFiles } from './bulkFiles';
import { useApp, useWorkspace } from './context';
import { Dialog } from './Menu';

interface CreatureRow {
  key: string;
  file: string;
  creature: CreatureDraft;
}

const count = (n: number, one: string, many: string): string => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;

function creatureFacts({ values: v }: CreatureDraft): string {
  return [v['type'], v['cr'] !== undefined && `HG ${v['cr']}`, v['ac'] !== undefined && `RK ${v['ac']}`, v['hp'] !== undefined && `TP ${v['hp']}`].filter((x) => x).join(' · ');
}

export function ArticleImportDialog({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const ws = useWorkspace();
  const [articles, setArticles] = useState<ArticleItem[]>([]);
  const [creatures, setCreatures] = useState<CreatureRow[]>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [section, setSection] = useState<Section>('world');
  /** Von Hand gesetzte Häkchen; sonst gilt: an, außer es gibt die Seite schon. */
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pasted = useRef(0);

  const toTimeline = (given: { text: string } | { file: File }) => {
    onClose();
    app.openTimelineImport?.(given);
  };
  const take = (raw: RawTextFiles | null) => {
    if (!raw) return;
    if (raw.zip) return toTimeline({ file: raw.zip });
    // Eine Zeitleiste hat ihr eigenes Fenster.
    const isTimeline = (f: { name: string; text: string }) => /\.json$/i.test(f.name) && looksLikeTimeline(f.text);
    const only = raw.files[0];
    if (only && raw.files.length === 1 && isTimeline(only)) return toTimeline({ text: only.text });
    setError(null);
    const timelines = raw.files.filter(isTimeline);
    raw = { files: raw.files.filter((f) => !isTimeline(f)), skipped: [...raw.skipped, ...timelines.map((f) => `${f.name} (eine Zeitleiste – bitte einzeln importieren)`)] };
    const isJson = (name: string) => /\.json$/i.test(name);
    const bad = [...raw.skipped];
    const found: CreatureRow[] = [];
    for (const f of raw.files.filter((x) => isJson(x.name))) {
      const r = readCreatures(f.text);
      if (r.problem) bad.push(`${f.name} (${r.problem})`);
      r.creatures.forEach((creature, i) => found.push({ key: `${f.name}#${i}`, file: f.name, creature }));
    }
    const read = dropCommonFolder(raw.files.filter((x) => !isJson(x.name))).map(readArticle);
    // Dieselbe Datei noch einmal: der neue Stand gilt.
    const newArticles = new Set(read.map((a) => a.key));
    const newFiles = new Set(found.map((c) => c.file));
    setArticles((old) => [...old.filter((a) => !newArticles.has(a.key)), ...read]);
    setCreatures((old) => [...old.filter((c) => !newFiles.has(c.file)), ...found]);
    setSkipped(bad);
  };
  const choose = async (pick: () => Promise<RawTextFiles | null>) => {
    setBusy(true);
    try {
      take(await pick());
    } catch (e) {
      setError(`Lesen gescheitert: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const takeText = (text: string) => {
    if (text.trim() === '') return;
    if (text.includes(TIMELINE_FORMAT) || (/^\s*[[{]/.test(text) && looksLikeTimeline(text))) return toTimeline({ text });
    pasted.current += 1;
    const n = pasted.current === 1 ? '' : ` ${pasted.current}`;
    take({ files: [{ name: /^\s*[[{]/.test(text) && !/^\s*\[\[/.test(text) ? `Eingefügt${n}.json` : `Eingefügt${n}.md`, text }], skipped: [] });
  };

  const pages = ws.all();
  const known = useMemo(
    () => new Set([
      ...articles.filter((a) => pageNamed(pages, section, a.title)).map((a) => `a:${a.key}`),
      ...creatures.filter((c) => pageNamed(pages, 'bestiary', c.creature.name)).map((c) => `c:${c.key}`),
    ]),
    [articles, creatures, pages, section],
  );
  const isOn = (key: string): boolean => picks[key] ?? !known.has(key);
  const set = (keys: string[], on: boolean) => setPicks((p) => ({ ...p, ...Object.fromEntries(keys.map((k) => [k, on])) }));
  const chosenArticles = articles.filter((a) => isOn(`a:${a.key}`));
  const chosenCreatures = creatures.filter((c) => isOn(`c:${c.key}`));
  const total = chosenArticles.length + chosenCreatures.length;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      let form = creatureFormOf(ws.all());
      // Ohne übernommenes Regelwerk trägt jede Seite ihre Felder selbst.
      if (!form && chosenCreatures.length) form = creatureFormFrom((await loadSrdSnapshot()).structure);
      flushEditors();
      const now = Date.now();
      const plan = planArticles(chosenArticles, ws.tree(), ws.all(), section, makeId, now);
      const beasts: Page[] = form ? planCreatures(chosenCreatures.map((c) => c.creature), form, ws.tree(), makeId, now) : [];
      const made = [...plan.pages, ...beasts];
      ws.put(made, { immediate: true });
      const parts = [chosenArticles.length ? count(chosenArticles.length, 'Artikel', 'Artikel') : '', beasts.length ? count(beasts.length, 'Wesen', 'Wesen') : ''].filter((x) => x !== '');
      const lost = plan.missing.length
        ? ` ${count(plan.missing.length, 'Verweis fand', 'Verweise fanden')} keine Seite und ${plan.missing.length === 1 ? 'bleibt' : 'bleiben'} als Text stehen.`
        : '';
      app.notify({
        text: `${parts.join(' und ')} importiert.${lost}`,
        undo: () => {
          flushEditors();
          ws.put(undoPasteImport(made.map((p) => p.id), (id) => ws.get(id), Date.now()), { immediate: true });
        },
      });
      const only = total === 1 ? (beasts[0]?.id ?? plan.idOf[chosenArticles[0]?.key ?? '']) : undefined;
      if (only) app.openPage(only);
      onClose();
    } catch (e) {
      setError(`Import gescheitert: ${e instanceof Error ? e.message : String(e)}`);
      setBusy(false);
    }
  };

  const row = (key: string, title: string, facts: string, hints: string[]) => (
    <label key={key} className="article-import-row">
      <input type="checkbox" checked={isOn(key)} onChange={(e) => set([key], e.target.checked)} />
      <span>
        {title} <span className="muted">{facts}</span>
        {(known.has(key) || hints.length > 0) && <span className="article-import-hint">{[...(known.has(key) ? ['Gibt es schon – angehakt entsteht eine zweite Seite'] : []), ...hints].join(' · ')}</span>}
      </span>
    </label>
  );
  const allButton = (keys: string[]) => {
    const every = keys.every(isOn);
    return (
      <button type="button" className="ghost-btn" onClick={() => set(keys, !every)}>
        {every ? 'Keine' : 'Alle'}
      </button>
    );
  };

  return (
    <Dialog title="Dateien importieren" onClose={onClose} width={620}>
      <div
        className="article-import"
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setOver(false);
          const dt = e.dataTransfer;
          void choose(() => readDropped(dt, 'articles'));
        }}
      >
        <p className="dialog-text">
          Markdown-Dateien werden Artikel, Ordner werden Oberseiten. Statblocks aus JSON kommen ins Bestiarium. Eine Zeitleiste (JSON oder ZIP) öffnet ihr eigenes Fenster. Nichts Vorhandenes wird verändert.
        </p>
        <div className={`paste-import-files${over ? ' is-over' : ''}`}>
          <span className="muted">Dateien oder Ordner hierher ziehen</span>
          <span className="paste-import-files-buttons">
            <button type="button" className="btn" disabled={busy} onClick={() => (isTauri() ? void choose(() => pickRuleFiles('articles')) : fileInput.current?.click())}>
              Dateien wählen …
            </button>
            {isTauri() && (
              <button type="button" className="btn" disabled={busy} onClick={() => void choose(() => pickRuleFolder('articles'))}>
                Ordner wählen …
              </button>
            )}
          </span>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            accept=".md,.markdown,.txt,.json,.zip"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (files.length) void choose(() => readFileList(files, 'articles'));
            }}
          />
        </div>
        <textarea
          className="input article-import-paste"
          placeholder="Oder JSON bzw. Markdown hier einfügen"
          value=""
          onChange={(e) => takeText(e.target.value)}
          onPaste={(e) => {
            e.preventDefault();
            const files = Array.from(e.clipboardData.files);
            if (files.length) return void choose(() => readFileList(files, 'articles'));
            takeText(e.clipboardData.getData('text/plain'));
          }}
        />
        {articles.length > 0 && (
          <>
            <div className="article-import-head">
              <span>{count(articles.length, 'Artikel', 'Artikel')}</span>
              <select className="input small" aria-label="Bereich" value={section} onChange={(e) => setSection(SECTION_ORDER.find((s) => s === e.target.value) ?? 'world')}>
                {SECTION_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {AREA_INFO[s].name}
                  </option>
                ))}
              </select>
              {allButton(articles.map((a) => `a:${a.key}`))}
            </div>
            {articles.map((a) => row(`a:${a.key}`, a.title, a.key.includes('/') ? `in ${a.key.slice(0, a.key.lastIndexOf('/')).replace(/\//g, ' › ')}` : '', a.hints))}
          </>
        )}
        {creatures.length > 0 && (
          <>
            <div className="article-import-head">
              <span>{count(creatures.length, 'Statblock', 'Statblocks')}</span>
              {allButton(creatures.map((c) => `c:${c.key}`))}
            </div>
            {creatures.map((c) => row(`c:${c.key}`, c.creature.name, creatureFacts(c.creature), c.creature.hints))}
          </>
        )}
        {skipped.length > 0 && <p className="dialog-text muted">Übersprungen: {skipped.slice(0, 6).join(', ')}{skipped.length > 6 ? ` und ${skipped.length - 6} weitere` : ''}</p>}
        {error && <p className="dialog-text danger-text">{error}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>Abbrechen</button>
        <button type="button" className="btn primary" disabled={busy || total === 0} onClick={() => void run()}>
          {total > 0 ? `${count(total, 'Seite', 'Seiten')} importieren` : 'Importieren'}
        </button>
      </div>
    </Dialog>
  );
}
