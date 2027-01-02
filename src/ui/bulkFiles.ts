/**
 * Großimport von Regeln aus Dateien (UI-Seite): Dateien oder Ordner wählen (Tauri: Dialog + Befehl `text_files_read`,
 * nur lesen), abgelegte Dateien und Ordner lesen (Ziehen auf das Einfügefeld) und HTML mit dem DOMParser in den schlichten Baum
 * bringen – in Stücken, damit das Fenster bei vielen Dateien nicht einfriert. Gerechnet wird in src/domain/pasteBulk.ts.
 * Kein Netz, kein Speichern.
 */
import { bulkFormatOf, bulkWanted, type BulkFile } from '../domain/pasteBulk';
import { isTauri } from '../storage/tauriStore';
import { clipboardTree } from './pasteClipboard';

/** Gelesene Datei, noch ohne Gliederung. */
export interface RawTextFile {
  name: string;
  text: string;
}

export interface RawTextFiles {
  files: RawTextFile[];
  /** Übersprungen, mit Grund. */
  skipped: string[];
  /** Genau ein ZIP wurde gewählt (nur bei Artikeln): eine Zeitleiste mit Bildern. */
  zip?: File;
}

/** Wofür gelesen wird: Regeln (Webseiten, Markdown, Text) oder Artikel und Statblocks (Markdown, Text, JSON). */
export type FileUse = 'rules' | 'articles';

const FILTERS: Record<FileUse, { name: string; extensions: string[] }[]> = {
  rules: [{ name: 'Webseiten, Markdown, Text', extensions: ['html', 'htm', 'md', 'markdown', 'txt'] }],
  articles: [{ name: 'Markdown, Text, JSON, ZIP', extensions: ['md', 'markdown', 'txt', 'json', 'zip'] }],
};
const NO_FIT: Record<FileUse, string> = { rules: 'kein HTML, Markdown oder Text', articles: 'kein Markdown, Text oder JSON' };

const isZipName = (name: string): boolean => /\.zip$/i.test(name);
const ZIP_ALONE = '(ein ZIP – bitte einzeln importieren)';
const baseName = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);

/** Passt die Endung? */
const fits = (name: string, use: FileUse): boolean => (use === 'rules' ? bulkFormatOf(name) !== null : /\.(?:md|markdown|txt|text|json)$/i.test(name));
/** Wird die Datei an diesem Weg gelesen (keine versteckten Ordner)? */
const wanted = (path: string, use: FileUse): boolean => fits(path, use) && bulkWanted(path.replace(/\.json$/i, '.md'));

async function readPaths(paths: string[], use: FileUse): Promise<RawTextFiles> {
  const { invoke } = await import('@tauri-apps/api/core');
  const zips = use === 'articles' ? paths.filter(isZipName) : [];
  const only = zips[0];
  if (only !== undefined && paths.length === 1) {
    return { files: [], skipped: [], zip: new File([await invoke<ArrayBuffer>('zip_file_read', { path: only })], baseName(only)) };
  }
  const res = await invoke<{ files: { name: string; text: string; lossy: boolean }[]; skipped: string[] }>('text_files_read', { paths: paths.filter((p) => !zips.includes(p)), articles: use === 'articles' });
  const skipped = [...res.skipped, ...zips.map((p) => `${baseName(p)} ${ZIP_ALONE}`)];
  const lossy = res.files.filter((f) => f.lossy).length;
  if (lossy) skipped.push(`${lossy} ${lossy === 1 ? 'Datei' : 'Dateien'} nicht in UTF-8 – einzelne Zeichen ersetzt`);
  return { files: res.files.map((f) => ({ name: f.name, text: f.text })), skipped };
}

/** Dateien wählen (mehrere). null = abgebrochen. */
export async function pickRuleFiles(use: FileUse = 'rules'): Promise<RawTextFiles | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const res = await open({ multiple: true, directory: false, title: use === 'rules' ? 'Dateien mit Regeln wählen' : 'Artikel und Statblocks wählen', filters: FILTERS[use] });
  const paths = Array.isArray(res) ? res : typeof res === 'string' ? [res] : [];
  return paths.length ? readPaths(paths, use) : null;
}

/** Einen Ordner wählen (mit allen Unterordnern, z. B. ein Obsidian-Ordner). null = abgebrochen. */
export async function pickRuleFolder(use: FileUse = 'rules'): Promise<RawTextFiles | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const res = await open({ multiple: false, directory: true, title: use === 'rules' ? 'Ordner mit Regeln wählen' : 'Ordner mit Artikeln wählen' });
  return typeof res === 'string' ? readPaths([res], use) : null;
}

/** Größte Datei, die gelesen wird (wie auf der Rust-Seite). */
const MAX_BYTES = 8 * 1024 * 1024;

/** Abgelegte oder im Browser gewählte Dateien lesen (fremde Endungen und zu große Dateien werden genannt). */
export async function readFileList(list: FileList | readonly File[], use: FileUse = 'rules'): Promise<RawTextFiles> {
  return readNamed(Array.from(list).map((f) => ({ file: f, rel: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name })), use);
}

/** Höchstzahl gelesener Dateien (wie auf der Rust-Seite). */
const MAX_FILES = 5000;

async function readNamed(list: readonly { file: File; rel: string }[], use: FileUse): Promise<RawTextFiles> {
  const files: RawTextFile[] = [];
  const skipped: string[] = [];
  const first = list[0]?.file;
  if (use === 'articles' && first && list.length === 1 && isZipName(first.name)) return { files, skipped, zip: first };
  for (const { file: f, rel } of list) {
    if (use === 'articles' && isZipName(f.name)) {
      skipped.push(`${f.name} ${ZIP_ALONE}`);
      continue;
    }
    if (!wanted(rel, use)) {
      if (!fits(f.name, use)) skipped.push(f.type === '' && !/\.[^./\\]+$/.test(f.name) ? `${f.name} (Ordner? – bitte „Ordner wählen …“ nutzen)` : `${f.name} (${NO_FIT[use]})`);
      continue;
    }
    if (f.size > MAX_BYTES) {
      skipped.push(`${f.name} (zu groß, über 8 MB)`);
      continue;
    }
    try {
      files.push({ name: rel, text: (await f.text()).replace(/^\ufeff/, '') });
    } catch {
      skipped.push(`${f.name} (nicht lesbar)`);
    }
  }
  return { files, skipped };
}

/** Alle Einträge eines Ordners (readEntries liefert in Stücken, bis es leer ist). */
function readAllEntries(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  const out: FileSystemEntry[] = [];
  return new Promise((resolve) => {
    const next = () =>
      reader.readEntries(
        (batch) => {
          if (!batch.length) return resolve(out);
          out.push(...batch);
          next();
        },
        () => resolve(out),
      );
    next();
  });
}

const fileOf = (entry: FileSystemFileEntry): Promise<File | null> => new Promise((resolve) => entry.file(resolve, () => resolve(null)));

/**
 * Abgelegtes lesen – auch ganze Ordner mit Unterordnern (ein Obsidian-Ordner): über webkitGetAsEntry, mit dem Weg im
 * Ordner als Name (für Begleitordner und Unterordner wie bei „Ordner wählen …“). Ohne Ordnerzugriff: wie readFileList.
 */
export async function readDropped(dt: DataTransfer, use: FileUse = 'rules'): Promise<RawTextFiles> {
  const entries = Array.from(dt.items)
    .filter((it) => it.kind === 'file')
    .map((it) => (typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null));
  if (!entries.length || entries.some((x) => x === null) || !entries.some((x) => x!.isDirectory)) return readFileList(dt.files, use);
  const named: { file: File; rel: string }[] = [];
  const skipped: string[] = [];
  let full = false;
  const walk = async (entry: FileSystemEntry, path: string): Promise<void> => {
    if (full) return;
    if (entry.isDirectory) {
      for (const child of await readAllEntries(entry as FileSystemDirectoryEntry)) await walk(child, `${path}/${child.name}`);
      return;
    }
    if (!wanted(path, use) && fits(entry.name, use)) return;
    if (named.length >= MAX_FILES) {
      full = true;
      skipped.push(`weitere Dateien (mehr als ${MAX_FILES})`);
      return;
    }
    const f = await fileOf(entry as FileSystemFileEntry);
    if (f) named.push({ file: f, rel: path });
    else skipped.push(`${entry.name} (nicht lesbar)`);
  };
  for (const e of entries) await walk(e!, e!.name);
  const res = await readNamed(named, use);
  return { files: res.files, skipped: [...skipped, ...res.skipped] };
}

/** Gelesene Dateien → BulkFile (HTML als Baum), in Stücken mit Fortschritt. */
export async function toBulkFiles(raw: readonly RawTextFile[], onProgress: (done: number, total: number) => void): Promise<BulkFile[]> {
  const out: BulkFile[] = [];
  const STEP = 8;
  for (let i = 0; i < raw.length; i++) {
    const f = raw[i]!;
    const format = bulkFormatOf(f.name) ?? 'text';
    out.push({ name: f.name, format, html: format === 'html' ? clipboardTree(f.text) : null, text: format === 'html' ? '' : f.text });
    if ((i + 1) % STEP === 0) {
      onProgress(i + 1, raw.length);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  onProgress(raw.length, raw.length);
  return out;
}
