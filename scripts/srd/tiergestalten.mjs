// Tiere für die Tiergestalt der Druiden: liest die Tiere bis HG 1 aus content/srd-5.2.1/de/creatures.json (SRD 5.2.1,
// CC-BY-4.0) und schreibt ihre Werte kurz nach src/domain/beastData.ts. Nur mitgelieferter SRD-Inhalt – nie Seiten einer
// Kampagne; die Spieler-App hat die Werte damit dabei, das Regelpaket trägt nur Namen und Kennungen. Schwärme fehlen (sie
// können keine temporären TP bekommen und sind keine einzelnen Tiere).
//
// Aufruf: node scripts/srd/tiergestalten.mjs          schreibt
//         node scripts/srd/tiergestalten.mjs --check  prüft nur, ob alles aktuell ist

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../src/domain/beastData.ts');

const plain = (x) => (typeof x === 'string' ? x : Array.isArray(x) ? x.map((y) => (y?.type === 'p' ? `${plain(y)} ` : plain(y))).join('') : x.c ? plain(x.c) : x.text ?? (x.items ?? []).map(plain).join(' '));
const SKILLS = {
  Akrobatik: 'acrobatics', Athletik: 'athletics', Heimlichkeit: 'stealth', Wahrnehmung: 'perception', 'Motiv erkennen': 'insight',
};
const ATTACK = /^(Nah|Fern)kampfangriffswurf: ([+−]\d+)(?: \(([^)]*)\))?, Reichweite ([\d,/]+ m)\. Treffer: (\d+)(?: \(([^)]*)\))? ([A-ZÄÖÜ][a-zäöü]+)schaden(?: plus \d+ \(([^)]*)\) ([A-ZÄÖÜ][a-zäöü]+)schaden)?([\s\S]*)$/;

/** Die Tiere, die sich als Gestalt eignen, in der Reihenfolge ihrer Namen. */
export function beastEntries() {
  const { entries } = JSON.parse(readFileSync(resolve(here, '../../content/srd-5.2.1/de/creatures.json'), 'utf8'));
  return entries.filter((x) => x.typeKey === 'beast' && x.crValue <= 1 && /^Tier\b/.test(x.type)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
export const beastSlug = (e) => e.id.split(':')[2];
export const beastFlies = (e) => /Fliegen/.test(e.speed);
/** Ab dieser Druidenstufe (HG 1/4, ab 4 HG 1/2, ab 8 HG 1 und Fliegen). */
export const beastLevel = (e) => (e.crValue > 0.5 || beastFlies(e) ? 8 : e.crValue > 0.25 ? 4 : 2);

function beast(e) {
  const problems = [];
  const out = { id: beastSlug(e), name: e.name, cr: e.cr, size: e.size, ac: e.ac, speed: e.speed, senses: e.senses.split(';').map((s) => s.trim()).filter((s) => s && !/^Passive/.test(s)).join(', ') };
  out.str = e.abilities.str.score;
  out.dex = e.abilities.dex.score;
  out.con = e.abilities.con.score;
  // Nur, was über dem reinen Modifikator liegt – alles andere rechnet der Bogen ohnehin.
  const saves = Object.fromEntries(Object.entries(e.abilities).flatMap(([k, a]) => (a.save > a.mod ? [[k, a.save]] : [])));
  if (Object.keys(saves).length) out.saves = saves;
  const skills = {};
  for (const m of (e.skills ?? '').matchAll(/([A-ZÄÖÜ][A-Za-zäöüß ]+) \+(\d+)/g)) {
    if (SKILLS[m[1]]) skills[SKILLS[m[1]]] = Number(m[2]);
    else problems.push(`Fertigkeit ${m[1]}`);
  }
  if (Object.keys(skills).length) out.skills = skills;
  if (e.resistances) out.resist = e.resistances;
  if (e.immunities) out.immune = e.immunities;
  out.attacks = [];
  out.texts = [];
  for (const [kind, list] of [['', e.traits], ['', e.actions], ['Bonusaktion', e.bonusActions], ['Reaktion', e.reactions]]) {
    for (const a of list ?? []) {
      const text = plain(a.body).replace(/\s+/g, ' ').trim();
      const m = kind === '' ? ATTACK.exec(text) : null;
      if (!m) {
        if (/angriffswurf: [+−]/.test(text)) problems.push(`Angriff ${a.name}`);
        out.texts.push({ name: a.name, ...(kind ? { kind } : {}), text });
        continue;
      }
      const [first, second] = [m[6] ?? m[5], m[8]].map((x) => x?.replace(/\s/g, ''));
      const dice = !second ? first : /W/.test(first) ? `${first}+${second}` : `${second}+${first}`;
      const note = [m[3] ?? '', m[10].replace(/^[.,\s]+/, '').trim()].filter(Boolean).join('. ');
      out.attacks.push({ name: a.name, ...(m[1] === 'Fern' ? { ranged: true } : {}), toHit: Number(m[2].replace('−', '-')), range: m[4], damage: dice, type: [m[7], m[9]].filter(Boolean).join(' + '), ...(note ? { note } : {}) });
    }
  }
  for (const p of problems) console.error(`${e.name}: ${p} nicht lesbar`);
  if (problems.length) process.exitCode = 1;
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const lines = beastEntries().map((e) => `  ${JSON.stringify(beast(e))},`);
  const text = `// Erzeugt von scripts/srd/tiergestalten.mjs – nicht von Hand ändern.
// Werte aus dem SRD 5.2.1 (© Wizards of the Coast LLC, CC-BY-4.0). Nur mitgelieferter Inhalt, nie Seiten der Kampagne.
import type { Beast } from './beasts';

export const BEAST_DATA: readonly Beast[] = [
${lines.join('\n')}
];
`;
  const now = (() => {
    try {
      return readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n');
    } catch {
      return '';
    }
  })();
  if (process.argv.includes('--check')) {
    if (now !== text) {
      console.error('src/domain/beastData.ts ist nicht aktuell.');
      process.exitCode = 1;
    } else console.log('Tiergestalten aktuell.');
  } else if (now !== text) {
    writeFileSync(OUT, text);
    console.log(`${lines.length} Tiere geschrieben.`);
  } else console.log('unverändert.');
}
