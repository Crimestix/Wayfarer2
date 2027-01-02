/**
 * Liest ZIP-Archive (ungepackt oder Deflate) ohne fremde Bausteine. Gepackt bleibt, was nicht gebraucht wird: das
 * Verzeichnis entsteht sofort, der Inhalt einer Datei erst bei `read`.
 */

export interface ZipFile {
  /** Pfad mit „/“, ohne führenden Punkt, Umlaute zusammengesetzt (NFC). */
  path: string;
  size: number;
  /** Prüfsumme des Inhalts (CRC-32), wie sie im Verzeichnis steht; `read` prüft sie. */
  crc: number;
}

export interface ZipArchive {
  files: ZipFile[];
  /** Inhalt einer Datei; null, wenn es sie nicht gibt. Wirft, wenn sie beschädigt oder verschlüsselt ist. */
  read(path: string): Promise<Uint8Array<ArrayBuffer> | null>;
}

/** Größte Datei, die entpackt wird – schützt vor Archiven, die sich riesig aufblasen. */
export const ZIP_FILE_LIMIT = 200 * 1024 * 1024;

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const DAMAGED = 'Das ZIP ist beschädigt oder unvollständig.';

/** Die oberen 128 Zeichen der alten DOS-Zeichentafel (CP 437), in der manche Programme Umlaute ablegen. */
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

function nameOf(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return Array.from(bytes, (b) => (b < 128 ? String.fromCharCode(b) : (CP437[b - 128] ?? '?'))).join('');
  }
}

/** Einheitliche Schreibweise eines Pfads, damit Mac, Windows und die JSON dasselbe meinen. */
export const zipPath = (path: string): string => path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').normalize('NFC');

/** Führt der Pfad aus dem Archiv hinaus (`..`, führender `/`, Laufwerk) oder ist er leer? */
export function isUnsafePath(path: string): boolean {
  const p = path.replace(/\\/g, '/');
  return p.trim() === '' || p.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(p) || p.split('/').includes('..');
}

export const isZip = (data: Uint8Array): boolean =>
  data.length >= 22 && data[0] === 0x50 && data[1] === 0x4b && ((data[2] === 3 && data[3] === 4) || (data[2] === 5 && data[3] === 6));

/** Acht Tafeln hintereinander: So lassen sich acht Bytes auf einmal verrechnen – bei hundert MB Bildern zählt das. */
let crcTable: Int32Array | null = null;
function crcTables(): Int32Array {
  const t = new Int32Array(8 * 256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    t[n] = c;
  }
  for (let n = 256; n < t.length; n++) {
    const c = t[n - 256] as number;
    t[n] = (c >>> 8) ^ (t[c & 0xff] as number);
  }
  return t;
}

export function crc32(data: Uint8Array): number {
  const t = (crcTable ??= crcTables());
  const at = (table: number, byte: number) => t[table * 256 + (byte & 0xff)] as number;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const whole = data.length - (data.length % 8);
  let crc = -1;
  for (let i = 0; i < whole; i += 8) {
    const a = crc ^ view.getInt32(i, true);
    const b = view.getInt32(i + 4, true);
    crc = at(7, a) ^ at(6, a >>> 8) ^ at(5, a >>> 16) ^ at(4, a >>> 24) ^ at(3, b) ^ at(2, b >>> 8) ^ at(1, b >>> 16) ^ at(0, b >>> 24);
  }
  for (let i = whole; i < data.length; i++) crc = at(0, crc ^ (data[i] as number)) ^ (crc >>> 8);
  return ~crc >>> 0;
}

/** Entpackt Deflate und bricht ab, sobald mehr herauskommt als angekündigt. */
async function inflate(packed: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(size);
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) {
      await reader.cancel();
      throw new Error(DAMAGED);
    }
    out.set(value, at);
    at += value.length;
  }
  if (at !== size) throw new Error(DAMAGED);
  return out;
}

interface Entry extends ZipFile {
  method: number;
  encrypted: boolean;
  packed: number;
  offset: number;
}

/** Öffnet ein Archiv; wirft mit einem verständlichen Satz, wenn es keins ist oder es beschädigt ist. */
export function openZip(data: Uint8Array<ArrayBuffer>): ZipArchive {
  if (!isZip(data)) throw new Error('Das ist keine ZIP-Datei.');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  const first = Math.max(0, end - 0xffff);
  while (end >= first && view.getUint32(end, true) !== END) end--;
  if (end < first) throw new Error(DAMAGED);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error('Das ZIP ist zu groß (ZIP64). Bitte kleiner packen.');

  const entries = new Map<string, Entry>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || view.getUint32(at, true) !== CENTRAL) throw new Error(DAMAGED);
    const nameLength = view.getUint16(at + 28, true);
    const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (next > data.length) throw new Error(DAMAGED);
    const raw = nameOf(data.subarray(at + 46, at + 46 + nameLength));
    const path = zipPath(raw);
    // Ordner, Beiwerk vom Mac und Pfade nach draußen zählen nicht.
    const noise = path.endsWith('/') || path.startsWith('__MACOSX/') || /(?:^|\/)(?:\._[^/]*|\.DS_Store)$/.test(path);
    if (!noise && !isUnsafePath(raw) && !entries.has(path)) {
      entries.set(path, {
        path,
        size: view.getUint32(at + 24, true),
        method: view.getUint16(at + 10, true),
        encrypted: (view.getUint16(at + 8, true) & 1) === 1,
        crc: view.getUint32(at + 16, true),
        packed: view.getUint32(at + 20, true),
        offset: view.getUint32(at + 42, true),
      });
    }
    at = next;
  }

  return {
    files: [...entries.values()].map(({ path, size, crc }) => ({ path, size, crc })),
    async read(path) {
      const e = entries.get(zipPath(path));
      if (!e) return null;
      if (e.encrypted) throw new Error('Das ZIP ist mit einem Passwort geschützt.');
      if (e.size > ZIP_FILE_LIMIT) throw new Error(`„${e.path}“ ist zu groß.`);
      if (e.offset + 30 > data.length || view.getUint32(e.offset, true) !== LOCAL) throw new Error(DAMAGED);
      const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
      if (start + e.packed > data.length) throw new Error(DAMAGED);
      const packed = data.slice(start, start + e.packed);
      let out: Uint8Array<ArrayBuffer>;
      if (e.method === 0) out = packed;
      else if (e.method === 8) out = await inflate(packed, e.size).catch(() => { throw new Error(DAMAGED); });
      else throw new Error('Das ZIP nutzt ein Packverfahren, das Weltwerk nicht kennt. Bitte als gewöhnliches ZIP packen.');
      if (out.length !== e.size || crc32(out) !== e.crc) throw new Error(DAMAGED);
      return out;
    },
  };
}
