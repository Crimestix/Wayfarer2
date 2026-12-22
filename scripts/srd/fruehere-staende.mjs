// Frühere Stände der Regelbausteine merken: vergleicht die Regelbausteine eines älteren Datenstands (Ordner mit
// classes.json, species.json, feats.json, backgrounds.json – z. B. aus `git show <rev>:content/srd-5.2.1/de/…`) mit dem
// heutigen und trägt für jeden geänderten Baustein den alten Stand (nur Wahlen und Wirkungen) in
// src/domain/srdSuperseded.ts ein. „Regelbausteine nachtragen“ ergänzt dann unbearbeitete Bausteine, die Feld für Feld
// genau so in einer Kampagne stehen. Schon gemerkte Stände bleiben; der zweite Lauf ändert nichts. Nur eigene Daten
// (Kennungen, Wahlen, kurze Hinweise) – kein Buchtext.
//
// Magische Gegenstände: ihr Baustein steht nicht im Datenstand, src/domain/srdItems.ts liest ihn aus dem Text. Ändert sich
// dieses Lesen, kommt eine Datei gegenstaende.json in den Ordner: { "<Kennung>": <früherer Baustein> }, nur geänderte.
//
// Aufruf: node scripts/srd/fruehere-staende.mjs <Ordner mit dem alten Datenstand>

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const NOW = resolve(here, '../../content/srd-5.2.1/de');
const OUT = resolve(here, '../../src/domain/srdSuperseded.ts');
const old = process.argv[2];
if (!old) {
  console.error('Aufruf: node scripts/srd/fruehere-staende.mjs <Ordner mit dem alten Datenstand>');
  process.exit(2);
}

/** Schlüssel → { variant, effects, choices } aller Regelbausteine eines Datenstands. */
function blocks(dir) {
  const out = new Map();
  const add = (id, rules) => {
    let plain = 0;
    for (const r of rules ?? []) {
      const key = r.slug ? `${id}#${r.slug}` : ++plain === 1 ? id : `${id}~${plain}`;
      out.set(key, { variant: r.rule.variant, effects: r.rule.effects ?? [], choices: r.rule.choices ?? [] });
    }
  };
  for (const name of ['classes', 'species', 'backgrounds', 'feats', 'spells']) {
    const path = resolve(dir, `${name}.json`);
    if (!existsSync(path)) continue;
    for (const e of JSON.parse(readFileSync(path, 'utf8')).entries) {
      add(e.id, e.rules);
      for (const f of e.features ?? []) add(f.id, f.rules);
      for (const s of e.subclasses ?? []) {
        add(s.id, s.rules);
        for (const f of s.features ?? []) add(f.id, f.rules);
      }
    }
  }
  return out;
}

const stable = (x) => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

const MARK = 'export const SRD_SUPERSEDED: Readonly<Record<string, readonly SupersededRule[]>> = ';
const known = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8').split(MARK)[1].replace(/;\s*$/, '')) : {};
const before = blocks(old);
const after = blocks(NOW);
let added = 0;
for (const [key, now] of after) {
  const was = before.get(key);
  if (!was || was.variant !== now.variant) continue;
  const parts = { effects: was.effects, choices: was.choices };
  if (stable(parts) === stable({ effects: now.effects, choices: now.choices })) continue;
  const list = (known[key] ??= []);
  if (list.some((x) => stable(x) === stable(parts))) continue;
  list.push(parts);
  added++;
}
const items = resolve(old, 'gegenstaende.json');
if (existsSync(items)) {
  for (const [key, rule] of Object.entries(JSON.parse(readFileSync(items, 'utf8')))) {
    const parts = { effects: rule.effects ?? [], choices: rule.choices ?? [] };
    const list = (known[key] ??= []);
    if (list.some((x) => stable(x) === stable(parts))) continue;
    list.push(parts);
    added++;
  }
}
const sorted = Object.fromEntries(Object.keys(known).sort().map((k) => [k, known[k]]));
const text = `// Erzeugt von scripts/srd/fruehere-staende.mjs – nicht von Hand ändern.
//
// Frühere ausgelieferte Stände von SRD-Regelbausteinen (nur Wahlen und Wirkungen, in SRD-Kennungen wie im Datenstand).
// Schlüssel: Kennung des Eintrags, bei Merkmalen einer Spezies mit „#<slug>“. Steht ein Baustein genau so in einer
// Kampagne, hat ihn niemand bearbeitet: „Regelbausteine nachtragen“ ergänzt ihn (srdRules.ts, planRuleBackfill).

export interface SupersededRule {
  effects: unknown[];
  choices: unknown[];
}

${MARK}${JSON.stringify(sorted, null, 1)};
`;
if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== text) writeFileSync(OUT, text, 'utf8');
console.error(`Frühere Stände: ${added} neu, ${Object.keys(sorted).length} Bausteine gemerkt`);
