import { crc32 } from '../zipRead';

export interface ZipPart {
  name: string | Uint8Array;
  data: Uint8Array;
  /** Ungepackt ablegen. */
  store?: boolean;
  flags?: number;
  /** Falsche Größe ins Verzeichnis schreiben. */
  size?: number;
}

export const utf8 = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);

const u16 = (...n: number[]) => n.flatMap((x) => [x & 255, (x >>> 8) & 255]);
const u32 = (...n: number[]) => n.flatMap((x) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24]);

/** Packt ein kleines Archiv für die Prüfung. */
export async function packZip(parts: readonly ZipPart[], comment = ''): Promise<Uint8Array<ArrayBuffer>> {
  const files: BlobPart[] = [];
  const central: BlobPart[] = [];
  let offset = 0;
  let listed = 0;
  for (const p of parts) {
    const name = new Uint8Array(typeof p.name === 'string' ? utf8(p.name) : p.name);
    const plain = new Uint8Array(p.data);
    const body = p.store ? plain : new Uint8Array(await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const head = [...u16(20, p.flags ?? 0, p.store ? 0 : 8, 0, 0), ...u32(crc32(plain), body.length, p.size ?? plain.length), ...u16(name.length, 0)];
    files.push(new Uint8Array([...u32(0x04034b50), ...head]), name, body);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...head, ...u16(0, 0, 0), ...u32(0, offset)]), name);
    offset += 30 + name.length + body.length;
    listed += 46 + name.length;
  }
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0, 0, parts.length, parts.length), ...u32(listed, offset), ...u16(comment.length)]);
  return new Uint8Array(await new Blob([...files, ...central, end, comment]).arrayBuffer());
}
