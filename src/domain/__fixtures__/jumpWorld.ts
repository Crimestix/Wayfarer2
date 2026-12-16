/**
 * Erfundene Testwelt für „Mehrere Stufen auf einmal“ (öffentliches Repository: keine echten Namen, kein Buchtext).
 * LEVEL_WORLD, dazu bekommt der Runenleser (steht für den Magier) eine volle Tabelle für die Stufen 1–5 (Plätze bis
 * 3. Grad auf Stufe 5), ein Zauberbuch (Wahl `spellbook`, Zähler aus der Spalte) und Zauber bis zum 3. Grad.
 * Eigene Liste, damit die Zählungen anderer Tests (LEVEL_WORLD) gleich bleiben.
 */
import type { RulesPage } from '../rulesPackage';
import { LEVEL_WORLD, RUNENLESER } from './rulesWorld';

export const RUNENBUCH = 'tw-runenbuch';

const page = (p: Partial<RulesPage> & Pick<RulesPage, 'id' | 'title'>): RulesPage => ({
  icon: 'file',
  parentId: null,
  order: 0,
  area: 'rules',
  kindIds: [],
  rules: [],
  levels: null,
  ...p,
});

const spell = (id: string, title: string, level: number): RulesPage => page({ id, title, area: 'spells', spell: { level, classes: [RUNENLESER] } });

/** Zaubertricks, Zauberbuch, Plätze 1.–3. Grad je Stufe (wie ein voller Zauberwirker). */
const ROWS: { level: number; cantrips: number; book: number; slots: number[] }[] = [
  { level: 1, cantrips: 3, book: 6, slots: [2] },
  { level: 2, cantrips: 3, book: 8, slots: [3] },
  { level: 3, cantrips: 3, book: 10, slots: [4, 2] },
  { level: 4, cantrips: 4, book: 12, slots: [4, 3] },
  { level: 5, cantrips: 4, book: 14, slots: [4, 3, 2] },
];

function withRunenleserTable(p: RulesPage): RulesPage {
  if (p.id !== RUNENLESER || !p.levels) return p;
  const columns = [...p.levels.columns, { id: 'srd521-c-spellbook', name: 'Zauberbuch', type: 'number' as const }];
  const rows = ROWS.map((r) => ({
    level: r.level,
    cells: {
      'srd521-c-pb': 2 + Math.floor((r.level - 1) / 4),
      ...(r.level === 1 ? { 'srd521-c-features': [{ id: 'tw-runenzauber', label: 'Runenzauber' }, { id: RUNENBUCH, label: 'Runenbuch' }] } : {}),
      'srd521-c-cantrips': r.cantrips,
      'srd521-c-spellbook': r.book,
      ...Object.fromEntries(r.slots.map((n, i) => [`srd521-c-slot-${i + 1}`, n])),
    },
  }));
  return { ...p, levels: { ...p.levels, columns, rows } };
}

export const JUMP_WORLD: RulesPage[] = [
  ...LEVEL_WORLD.map(withRunenleserTable),
  page({
    id: RUNENBUCH,
    title: 'Runenbuch',
    parentId: RUNENLESER,
    order: 2,
    rules: [
      {
        id: `${RUNENBUCH}-rule`,
        rule: { variant: 'feature', levels: [1], effects: [], choices: [{ id: 'spellbook', label: 'Zauberbuch', count: { column: 'srd521-c-spellbook' }, from: { from: 'spells', minLevel: 1, maxLevel: 9, mode: 'known' } }] },
      },
    ],
  }),
  spell('tw-jw-trick', 'Funkenwort', 0),
  ...['Siegelwort', 'Spiegelrune', 'Bannkreis', 'Lichtzeichen', 'Kälterune', 'Wegrune', 'Schlafglyphe', 'Klangrune', 'Nebelzeichen', 'Fesselrune', 'Hüterrune', 'Flammenwort', 'Sturmglyphe', 'Steinrune'].map((t, i) =>
    spell(`tw-jw-${i + 1}`, t, i < 8 ? 1 : i < 12 ? 2 : 3),
  ),
];
