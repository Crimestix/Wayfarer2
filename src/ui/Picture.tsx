/**
 * Kleine Fassungen großer Bilder. Ein Banner hat leicht 2160 × 720 Punkte; entpackt sind das 6 MB – hundert davon auf
 * einer Zeitleiste wären ein Speicherberg. Gezeichnet wird deshalb eine kleine Fassung, gerechnet erst, wenn das Bild zu
 * sehen ist, höchstens zwei zugleich, und gemerkt, solange Platz ist.
 */
import { useEffect, useRef, useState } from 'react';
import { imageStyle } from './TimelineParts';

/** So viele kleine Fassungen bleiben gemerkt. */
const KEEP = 400;
const cache = new Map<string, string>();
const running = new Map<string, Promise<string | null>>();
const waiting: (() => void)[] = [];
let busy = 0;

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (busy >= 2) await new Promise<void>((go) => waiting.push(go));
  else busy++;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else busy--;
  }
}

/** Rechnet ein Bild so klein, dass es `w` × `h` gerade noch füllt. */
async function shrink(blob: Blob, w: number, h: number): Promise<Blob> {
  const image = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, Math.max(w / image.width, h / image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error('Kein Zeichenfeld');
    g.imageSmoothingQuality = 'high';
    g.drawImage(image, 0, 0, canvas.width, canvas.height);
    // JPG ist am kleinsten, kennt aber nichts Durchsichtiges.
    const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
    let clear = false;
    for (let i = 3; i < data.length && !clear; i += 4) clear = (data[i] ?? 255) < 255;
    const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, clear ? 'image/png' : 'image/jpeg', 0.85));
    if (!small) throw new Error('Nicht verkleinert');
    return small;
  } finally {
    image.close();
  }
}

/** `fallback`: was gezeigt wird, wenn das Verkleinern nicht geht. */
function smallPicture(key: string, load: () => Promise<Blob | null>, w: number, h: number, fallback: string | null): Promise<string | null> {
  const known = running.get(key);
  if (known) return known;
  const made = inTurn(async () => {
    try {
      const blob = await load();
      return blob ? URL.createObjectURL(await shrink(blob, w, h)) : fallback;
    } catch {
      return fallback;
    }
  }).then((url) => {
    running.delete(key);
    if (url !== null) cache.set(key, url);
    for (const [old, oldUrl] of cache) {
      if (cache.size <= KEEP) break;
      cache.delete(old);
      if (oldUrl.startsWith('blob:') && !old.endsWith(oldUrl)) URL.revokeObjectURL(oldUrl);
    }
    return url;
  });
  running.set(key, made);
  return made;
}

const fetchBlob = async (url: string): Promise<Blob | null> => {
  const res = await fetch(url);
  return res.ok ? res.blob() : null;
};
/** Bilder aus dem Netz werden gezeigt, wie sie sind – verkleinern dürfte sie nur ihr eigener Server. */
const isRemote = (url: string): boolean => /^https?:/i.test(url) && !/^https?:\/\/wfimg\.localhost\//i.test(url);

interface Props {
  /** Adresse des Bilds – oder `source`, wenn es noch keine hat (ein Bild im ZIP). */
  url?: string | null;
  source?: { key: string; load: () => Promise<Uint8Array<ArrayBuffer> | null> };
  /** Gezeichnete Größe in CSS-Punkten. */
  w: number;
  h: number;
  className: string;
  fit?: 'cover' | 'tile';
}

export function Picture({ url = null, source, w, h, className, fit = 'cover' }: Props) {
  const el = useRef<HTMLSpanElement>(null);
  const sharp = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const plain = url !== null && isRemote(url);
  const from = source?.key ?? url;
  const key = from === null ? null : `${Math.round(w * sharp)}x${Math.round(h * sharp)}|${from}`;
  const [made, setMade] = useState<{ key: string; url: string | null } | null>(null);
  const shown = plain ? url : key === null ? null : (cache.get(key) ?? (made?.key === key ? made.url : null));
  const load = useRef(source?.load);
  load.current = source?.load;
  useEffect(() => {
    const node = el.current;
    if (key === null || plain || cache.has(key) || !node) return undefined;
    let gone = false;
    const look = new IntersectionObserver((seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      look.disconnect();
      const get = load.current;
      const blob = get ? async () => get().then((b) => (b ? new Blob([b]) : null)) : () => fetchBlob(url ?? '');
      void smallPicture(key, blob, w * sharp, h * sharp, url).then((u) => !gone && setMade({ key, url: u }));
    });
    look.observe(node);
    return () => {
      gone = true;
      look.disconnect();
    };
  }, [key, plain, url, w, h, sharp]);
  return <span ref={el} className={className} style={imageStyle(shown, fit)} />;
}
