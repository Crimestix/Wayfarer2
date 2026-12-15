// Verweise im Text der Wertekästen nachtragen (Zustände klein im Fließtext, Zauber hinter „Zauber“), ohne das PDF:
//   node scripts/srd/wesen-verweise.mjs
// Dieselbe Regel nutzt wesen.mjs beim Erzeugen (linkStatblockText); mehrfach aufrufen ändert nichts mehr.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { linkStatblockText, writeSrdFile } from './wesen-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(here, '../../content/srd-5.2.1/de');
const file = JSON.parse(readFileSync(resolve(dir, 'creatures.json'), 'utf8'));
const spells = new Map();
// Wie in wesen.mjs: Name, dann Zweitnamen (ohne einen Namen zu überschreiben).
for (const e of JSON.parse(readFileSync(resolve(dir, 'spells.json'), 'utf8')).entries) {
  spells.set(e.name.toLowerCase(), e.id);
  for (const a of e.aliases ?? []) if (!spells.has(a.toLowerCase())) spells.set(a.toLowerCase(), e.id);
}


let refs = 0;
const inlines = (c) =>
  c.flatMap((x) => {
    if (typeof x !== 'string') return [x];
    const parts = linkStatblockText(x, spells);
    refs += parts.filter((p) => typeof p !== 'string').length;
    return parts;
  });
const blocks = (bs) =>
  bs.map((b) => {
    if (b.type === 'p') return { ...b, c: inlines(b.c) };
    if (b.type === 'ul' || b.type === 'ol') return { ...b, items: b.items.map(blocks) };
    return b;
  });
const items = (list) => list.map((it) => ({ ...it, body: blocks(it.body) }));

for (const e of file.entries) {
  for (const k of ['traits', 'actions', 'bonusActions', 'reactions']) if (Array.isArray(e[k])) e[k] = items(e[k]);
  if (e.legendary) e.legendary = { ...e.legendary, intro: blocks(e.legendary.intro), items: items(e.legendary.items) };
}
writeSrdFile(resolve(dir, 'creatures.json'), 'creatures', file.entries);
console.log(`Neue Verweise: ${refs}`);
