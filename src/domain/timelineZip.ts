/**
 * Zeitleiste als ZIP (docs/zeitleiste.md § 10): die JSON finden, lesen und jedes genannte Bild einmal ansehen – ist es da,
 * was ist es, welche Prüfsumme hat es. Die Bilder selbst bleiben gepackt im Archiv, bis jemand sie braucht.
 */
import { readTimelineFile, type BannerImage, type ImageKind, type TimelineRead } from './timelineFile';
import { crc32, openZip, zipPath, type ZipArchive } from './zipRead';

const ascii = (b: Uint8Array, at: number, length: number): string => String.fromCharCode(...b.subarray(at, at + length));
const big16 = (b: Uint8Array, at: number): number => ((b[at] ?? 0) << 8) | (b[at + 1] ?? 0);
const big32 = (b: Uint8Array, at: number): number => big16(b, at) * 65536 + big16(b, at + 2);

/** Hat ein JPG Maße, Bilddaten und danach sein Endzeichen – oder ist es abgeschnitten? */
function isJpg(b: Uint8Array): boolean {
  let sized = false;
  for (let at = 2; at + 4 <= b.length; ) {
    if (b[at] !== 0xff) return false;
    const mark = b[at + 1] ?? 0;
    if (mark === 0xff) {
      at++;
      continue;
    }
    if (mark === 0xda) {
      for (let end = b.length - 2; sized && end > at; end--) if (b[end] === 0xff && b[end + 1] === 0xd9) return true;
      return false;
    }
    if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) sized = big16(b, at + 5) > 0 && big16(b, at + 7) > 0;
    at += 2 + big16(b, at + 2);
  }
  return false;
}

/** Hat ein PNG Maße und reicht es bis zu seinem Endstück? */
function isPng(b: Uint8Array): boolean {
  if (ascii(b, 12, 4) !== 'IHDR' || big32(b, 16) === 0 || big32(b, 20) === 0) return false;
  for (let at = 8; at + 12 <= b.length; at += 12 + big32(b, at)) if (ascii(b, at + 4, 4) === 'IEND') return true;
  return false;
}

/** Art eines Bilds nach seinem Inhalt, nicht nach der Endung; null, wenn es kein ganzes WebP, PNG oder JPG ist. */
export function imageKind(b: Uint8Array): ImageKind | null {
  if (b.length > 24 && big32(b, 0) === 0x89504e47 && big32(b, 4) === 0x0d0a1a0a) return isPng(b) ? 'png' : null;
  if (b.length > 20 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const size = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(4, true);
    return ['VP8 ', 'VP8L', 'VP8X'].includes(ascii(b, 12, 4)) && size + 8 <= b.length + 1 ? 'webp' : null;
  }
  return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && isJpg(b) ? 'jpg' : null;
}

/** Prüfsumme eines Bilds: gleich heißt dasselbe Bild. */
const hashText = (crc: number, size: number): string => `${crc.toString(16).padStart(8, '0')}-${size.toString(16)}`;
export const imageHash = (b: Uint8Array): string => hashText(crc32(b), b.length);

/** Der Ordner der JSON (mit „/“ am Ende) und ihr Weg – oder warum es nicht geht. */
function findJson(files: readonly { path: string }[]): { path: string; dir: string } | { error: string } {
  const all = files.filter((f) => /\.json$/i.test(f.path));
  const depth = (p: string) => p.split('/').length;
  const top = Math.min(...all.map((f) => depth(f.path)));
  const here = all.filter((f) => depth(f.path) === top);
  const only = here[0];
  if (!only) return { error: 'Im ZIP liegt keine JSON-Datei mit einer Zeitleiste.' };
  if (here.length > 1) {
    const names = here.slice(0, 4).map((f) => `„${f.path}“`).join(', ');
    return { error: `Im ZIP liegen ${here.length} JSON-Dateien nebeneinander: ${names}${here.length > 4 ? ' …' : ''}. Lass bitte nur die Zeitleiste darin.` };
  }
  return { path: only.path, dir: only.path.slice(0, only.path.lastIndexOf('/') + 1) };
}

export interface TimelineArchive {
  read: TimelineRead;
  /** Ein Bild auspacken, Pfad wie am Eintrag; null, wenn es fehlt. */
  load: (banner: string) => Promise<Uint8Array<ArrayBuffer> | null>;
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface ZipOptions {
  onImage?: (done: number, total: number) => void;
  /** Lässt sich das Bild wirklich zeigen? Aufbau und Endzeichen stimmen auch bei zerstörtem Inhalt; das weiß nur, wer es öffnet. */
  opens?: (bytes: Uint8Array<ArrayBuffer>) => Promise<boolean>;
}

/** So viele Bilder sind zugleich ausgepackt – mehr nicht, damit auch ein großes ZIP den Speicher nicht füllt. */
const AT_ONCE = 4;
/** So lange rechnet das Lesen am Stück (ms), dann darf das Fenster zeichnen und auf Klicks hören. */
const STRETCH = 40;
/** Ein bloßes Promise gäbe nicht ab: Erst eine neue Aufgabe lässt das Fenster an die Reihe. */
const pause = (): Promise<void> => new Promise((go) => setTimeout(go, 0));

/** Liest ein ganzes ZIP. Wirft nie: Was nicht geht, steht als Fehler in `read` oder als Hinweis am Bild. */
export async function readTimelineZip(data: Uint8Array<ArrayBuffer>, { onImage, opens }: ZipOptions = {}): Promise<TimelineArchive> {
  const fail = (text: string): TimelineArchive => ({ read: { ok: false, errors: [{ n: null, title: '', text }] }, load: async () => null });
  let zip: ZipArchive;
  let text: string;
  let dir: string;
  try {
    zip = openZip(data);
    const json = findJson(zip.files);
    if ('error' in json) return fail(json.error);
    dir = json.dir;
    text = new TextDecoder().decode((await zip.read(json.path)) ?? new Uint8Array());
  } catch (e) {
    return fail(reason(e));
  }
  const read = readTimelineFile(text);
  // Genau so geschrieben geht vor; sonst zählt Groß und Klein nicht.
  const exact = new Set(zip.files.map((f) => f.path));
  const sums = new Map(zip.files.map((f) => [f.path, hashText(f.crc, f.size)]));
  const loose = new Map(zip.files.map((f) => [f.path.toLowerCase(), f.path]));
  const find = (banner: string): string | undefined => {
    const path = zipPath(dir + banner);
    return exact.has(path) ? path : loose.get(path.toLowerCase());
  };
  const load = async (banner: string) => {
    const path = find(banner);
    return path === undefined ? null : zip.read(path);
  };
  if (!read.ok) return { read, load };
  const look = async (banner: string): Promise<BannerImage> => {
    const unreadable: BannerImage = { ok: false, problem: `„${banner}“ ist kein lesbares WebP-, PNG- oder JPG-Bild.` };
    try {
      const bytes = await load(banner);
      if (!bytes) return { ok: false, problem: `Das Bild „${banner}“ fehlt im ZIP.` };
      const kind = imageKind(bytes);
      if (!kind || (opens && !(await opens(bytes)))) return unreadable;
      // Beim Auspacken ist die Prüfsumme schon verglichen – kein zweites Mal rechnen.
      return { ok: true, kind, hash: sums.get(find(banner) ?? '') ?? imageHash(bytes) };
    } catch (e) {
      return { ok: false, problem: `„${banner}“ lässt sich nicht lesen: ${reason(e)}` };
    }
  };
  const wanted = [...new Set(read.file.entries.flatMap((e) => (e.banner === null ? [] : [e.banner])))];
  const looked: BannerImage[] = [];
  let next = 0;
  let done = 0;
  let since = performance.now();
  const work = async () => {
    while (next < wanted.length) {
      const at = next++;
      looked[at] = await look(wanted[at] as string);
      onImage?.(++done, wanted.length);
      if (performance.now() - since < STRETCH) continue;
      await pause();
      since = performance.now();
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  const images = new Map(wanted.map((banner, i) => [banner, looked[i] as BannerImage]));
  return { read: { ok: true, file: { ...read.file, images } }, load };
}
