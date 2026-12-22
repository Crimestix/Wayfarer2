/**
 * „Läuft gerade“: Wirkungen, die nur gelten, solange etwas läuft – Kampfrausch, Magierrüstung, Segnen. Rein.
 *
 * Eingeschaltet wird durch „Einsetzen“ (Merkmal) bzw. „Wirken“ (Zauber), ausgeschaltet mit einem Tipp in der Zeile
 * „Läuft“, nach Dauer mit einer Rast, mit dem Ende der Konzentration und mit „Rückgängig“. Nichts sperrt.
 *
 * Eintrag (Pfad `run/<Seite>/<id>`, `id` = Kennung der Regelwirkung 'while' auf dieser Seite): `true` oder
 * `{ g?, me?, pick?, o? }` – `g` = Grad des gewirkten Platzes (nur über dem Grundgrad nötig, wird immer geschrieben),
 * `me: false` = gilt nicht der Figur selbst, `pick` = das Gewählte (Waffe, Fertigkeit, Attribut, Schadensart), `o: true`
 * = jemand anderes hat gewirkt (hängt nicht an der eigenen Konzentration). null = aus. Der Dienst prüft nur die
 * Gestalt; ältere Apps übergehen die Pfade, ohne sie zu verlieren.
 *
 * Vertrag in docs/charakterbau.md („Läuft gerade“).
 */
import type { CharEntries, Json } from './charDoc';
import type { Effect, RunPick, RunUntil } from './ruleBlocks';
import type { RulesPage, SpellInfo } from './rulesPackage';
import type { CharChanges } from './sheet';

type WhileEffect = Extract<Effect, { t: 'while' }>;

export const RUN = {
  path: (page: string, id: string): string => `run/${page}/${id}`,
  /** Worauf sich die Figur konzentriert (Seite bzw. `own:<id>`; Pfad gibt es schon länger). */
  concentration: 'st/conc',
  /** Grad des Platzes der Konzentration: `{ p: Seite, g: Grad }`; gilt nur, wenn `p` zu `st/conc` passt. */
  concGrade: 'st/concgrade',
  /** Offene Rettungswürfe zur Konzentration: `{ id, dcs }`; gilt nur, wenn `id` zu `st/conc` passt. */
  concChecks: 'st/concchecks',
} as const;

const RUN_PATH = /^run\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/;
export const parseRunPath = (path: string): { page: string; id: string } | null => {
  const m = RUN_PATH.exec(path);
  return m ? { page: m[1]!, id: m[2]! } : null;
};

/** Ein gespeicherter Lauf, gelesen. */
export interface RunEntry {
  grade?: number;
  /** Gilt der Figur selbst. */
  me: boolean;
  pick?: string;
  /** Von jemand anderem gewirkt. */
  other?: true;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isGrade = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 9;

export function readRun(v: Json | undefined): RunEntry | null {
  if (v === true) return { me: true };
  if (!isRecord(v)) return null;
  const out: RunEntry = { me: v['me'] !== false };
  if (isGrade(v['g'])) out.grade = v['g'];
  if (typeof v['pick'] === 'string' && v['pick'] !== '') out.pick = v['pick'];
  if (v['o'] === true) out.other = true;
  return out;
}

export function runValue(x: RunEntry): Json {
  const out: Record<string, Json> = {};
  if (x.grade !== undefined) out['g'] = x.grade;
  if (!x.me) out['me'] = false;
  if (x.pick !== undefined) out['pick'] = x.pick;
  if (x.other) out['o'] = true;
  return Object.keys(out).length ? out : true;
}

// ---------------------------------------------------------------- Dauer

/**
 * Wirkungsdauer in Minuten („Konzentration, bis zu 1 Stunde“ → 60, „1 Runde“ → 1, „10 Tage“ → 14400); „Bis der Zauber
 * gebannt wird“ = Infinity; null = keine lesbare Dauer („Unmittelbar“, „Besonders“).
 */
export function durationMinutes(text: string): number | null {
  if (/gebannt|dispelled/i.test(text)) return Infinity;
  const m = /(\d+)\s*(runde|minute|stunde|tag|round|hour|day)/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  if (unit === 'runde' || unit === 'round') return 1;
  if (unit === 'minute') return n;
  return n * (unit === 'stunde' || unit === 'hour' ? 60 : 1440);
}

/** Dauer je Grad eines Zaubers aus seiner Seite (Wirkung 'spellDuration'); ohne Angabe die gedruckte Wirkungsdauer. */
export function spellMinutes(p: Pick<RulesPage, 'spell' | 'rules'> | undefined, grade?: number): number | null {
  if (!p?.spell) return null;
  const g = grade ?? p.spell.level;
  let out = durationMinutes(p.spell.duration ?? '');
  let best = 0;
  for (const r of p.rules) {
    for (const e of r.rule.effects) {
      if (e.t !== 'spellDuration') continue;
      for (const s of e.steps) if (s.grade <= g && s.grade >= best) [best, out] = [s.grade, s.minutes];
    }
  }
  return out;
}

/** Ist nach einer Rast vorbei, was so lange hält? Kurze Rast = 1 Stunde, Lange Rast = 8 Stunden (SRD 5.2.1). */
export const endsWithRest = (minutes: number | null, rest: 'short' | 'long'): boolean => (minutes ?? 0) <= (rest === 'short' ? 60 : 480);

/** Braucht dieser Zauber auf diesem Grad Konzentration? */
export const needsConcentration = (sp: Pick<SpellInfo, 'concentration' | 'concentrationTo'>, grade: number): boolean => sp.concentration === true && (sp.concentrationTo === undefined || grade <= sp.concentrationTo);

// ---------------------------------------------------------------- Was laufen kann

/** Eine Wirkung, die laufen kann, samt ihrem Stand. */
export interface RunState {
  page: string;
  block: string | null;
  id: string;
  path: string;
  title: string;
  /** Aktion, die sie einschaltet ('optionAction'); fehlt = die Aktion der Seite. */
  by?: string;
  minutes: number | null;
  until?: RunUntil;
  /** Endet mit 0 TP und Kampfunfähig. */
  ends?: true;
  /** Einschalten beendet eine Konzentration. */
  noConcentration?: true;
  /** Zauber, der auf diesem Grad Konzentration verlangt. */
  concentration?: true;
  /** Gilt immer der Figur – keine Frage „Auf mich“. */
  self: boolean;
  /** Zauber (sonst Merkmal). */
  spell?: true;
  pick?: RunPick;
  /** Gestalten zur Wahl ('form'): die bekannten und alle, die der Stufe nach gehen; `formTemp` = temporäre TP beim Verwandeln. */
  forms?: { id: string; label: string; known: boolean }[];
  formTemp?: number;
  /** Text der inneren Hinweise, für die Zeile. */
  note: string;
  entry: RunEntry | null;
}

/** Gilt ein Zauber immer seinem Wirker? Reichweite „Selbst“ (auch „Selbst (Kegel …)“) oder so angegeben. */
export const spellOnSelf = (sp: Pick<SpellInfo, 'range'>, w: Pick<WhileEffect, 'self'>): boolean => w.self === true || /^\s*(?:selbst|self)\b/i.test(sp.range ?? '');

const noteOf = (w: WhileEffect): string => w.effects.flatMap((x) => (x.t === 'note' && x.text.trim() ? [x.text.trim()] : [])).join(' ');

/** Laufende Wirkung eines Merkmals. */
export function featureRun(w: WhileEffect, at: { page: string; block: string | null; title: string }, entry: RunEntry | null): RunState {
  const out: RunState = { page: at.page, block: at.block, id: w.id, path: RUN.path(at.page, w.id), title: w.label ?? at.title, minutes: w.until ? 0 : w.minutes ?? null, self: true, note: noteOf(w), entry };
  if (w.by) out.by = w.by;
  if (w.until) out.until = w.until;
  if (w.ends) out.ends = true;
  if (w.noConcentration) out.noConcentration = true;
  if (w.pick) out.pick = w.pick;
  return out;
}

/** Laufende Wirkungen einer Zauberseite (Regelbausteine 'feature' mit 'while'), in Textreihenfolge. */
export const spellWhiles = (p: RulesPage | undefined): { block: string; w: WhileEffect }[] =>
  p?.spell ? p.rules.flatMap((r) => (r.rule.variant === 'feature' ? r.rule.effects.flatMap((e) => (e.t === 'while' ? [{ block: r.id, w: e }] : [])) : [])) : [];

/** Davon das, was beim Wirken auf dem eigenen Bogen etwas einschaltet (nicht gegen andere). */
export const castRuns = (p: RulesPage | undefined): { id: string; self: boolean }[] => spellWhiles(p).flatMap(({ w }) => (w.hostile ? [] : [{ id: w.id, self: spellOnSelf(p!.spell!, w) }]));

/** Laufende Wirkung eines Zaubers mit dem Grad aus dem Eintrag. */
export function spellRun(p: RulesPage & { spell: SpellInfo }, block: string, w: WhileEffect, entry: RunEntry | null): RunState {
  const out: RunState = { ...featureRun(w, { page: p.id, block, title: p.title }, entry), spell: true, self: spellOnSelf(p.spell, w) };
  const grade = entry?.grade ?? p.spell.level;
  if (!w.until) out.minutes = w.minutes ?? spellMinutes(p, grade);
  if (needsConcentration(p.spell, grade)) out.concentration = true;
  return out;
}

/** Läuft sie noch (steht in der Zeile)? Ein Zauber mit eigener Konzentration nur, solange diese auf ihm liegt. */
export const runAlive = (r: Pick<RunState, 'concentration' | 'page' | 'entry'>, concentratingOn: string | null): boolean => r.entry !== null && (!r.concentration || r.entry.other === true || concentratingOn === r.page);

/** Gilt sie der Figur gerade? */
export const runActive = (r: Pick<RunState, 'concentration' | 'page' | 'entry'>, concentratingOn: string | null): boolean => runAlive(r, concentratingOn) && r.entry!.me;

export const concentratingOn = (e: CharEntries): string | null => {
  const v = e[RUN.concentration]?.v;
  return typeof v === 'string' && v !== '' ? v : null;
};

/** Grad der jetzigen Konzentration (nur gemerkt, wenn über dem Grundgrad gewirkt). */
export function concentrationGrade(e: CharEntries): number | undefined {
  const v = e[RUN.concGrade]?.v;
  return isRecord(v) && v['p'] === concentratingOn(e) && v['p'] !== null && isGrade(v['g']) ? v['g'] : undefined;
}

/**
 * Was gewählt ist, in die inneren Wirkungen einsetzen: eine Wirkung ohne eigene Angabe meint das Gewählte; ist noch
 * nichts gewählt, gilt sie nicht. Hinweise fallen weg (sie stehen an der Zeile).
 */
export function pickedEffects(w: Pick<WhileEffect, 'effects' | 'pick'>, picked: string | undefined): Effect[] {
  const what = w.pick?.what;
  return w.effects.flatMap((x): Effect[] => {
    if (x.t === 'note' || x.t === 'while') return [];
    if (what === 'skill') {
      const mine = (x.t === 'rollDie' && x.on.includes('check') && !x.ids?.length) || ((x.t === 'advantage' || x.t === 'checkBonus') && x.on === 'skill' && !x.ids?.length);
      if (mine) return picked ? [{ ...x, ids: [picked] } as Effect] : [];
    }
    if (what === 'ability' && (x.t === 'advantage' || x.t === 'checkBonus') && (x.on === 'ability' || x.on === 'save') && !x.ids?.length) return picked ? [{ ...x, ids: [picked] } as Effect] : [];
    if (what === 'damage' && x.t === 'resist' && !x.damage.length) return picked ? [{ ...x, damage: [picked] } as Effect] : [];
    return [x];
  });
}

// ---------------------------------------------------------------- Ein und aus

/** Einschalten (Merkmal): der Stand kommt neu, eine frühere Wahl bleibt; beendet die Konzentration, wenn nötig. */
export function startRunChanges(r: Pick<RunState, 'path' | 'noConcentration' | 'entry'>, entry: Partial<RunEntry> = {}): CharChanges {
  const pick = entry.pick ?? r.entry?.pick;
  return { [r.path]: runValue({ me: true, ...entry, ...(pick !== undefined ? { pick } : {}) }), ...(r.noConcentration ? { [RUN.concentration]: null } : {}) };
}

/** Beenden (ein Tipp). Bei einem Zauber, auf den sich die Figur konzentriert, endet auch die Konzentration. */
export function endRunChanges(r: Pick<RunState, 'path' | 'page' | 'concentration' | 'entry'>, conc: string | null): CharChanges {
  return { [r.path]: null, ...(r.concentration && !r.entry?.other && conc === r.page ? { [RUN.concentration]: null } : {}) };
}

/** „Auf mich“ an oder aus. */
export const runMeChanges = (r: Pick<RunState, 'path' | 'entry'>, me: boolean): CharChanges => ({ [r.path]: runValue({ ...(r.entry ?? {}), me }) });

/** Die Wahl (Waffe, Fertigkeit …); leer = keine. */
export function runPickChanges(r: Pick<RunState, 'path' | 'entry'>, pick: string): CharChanges {
  const { pick: _old, ...rest } = r.entry ?? { me: true };
  void _old;
  return { [r.path]: runValue(pick === '' ? rest : { ...rest, pick }) };
}

/** Zauber wirken: alles, was er laufen lässt. `me` = bei Berührung oder Ziel vorher „auf mich“ gewählt. */
export function castRunChanges(page: string, runs: readonly { id: string; self: boolean }[], grade: number, me = false): CharChanges {
  return Object.fromEntries(runs.map((r) => [RUN.path(page, r.id), runValue({ me: r.self || me, ...(grade >= 1 ? { grade } : {}) })]));
}

/** Zauber von jemand anderem auf die Figur (Segnen vom Kleriker am Tisch). */
export const otherRunChanges = (page: string, runs: readonly { id: string }[], grade: number): CharChanges => Object.fromEntries(runs.map((r) => [RUN.path(page, r.id), runValue({ me: true, other: true, ...(grade >= 1 ? { grade } : {}) })]));

/** Zauber, die jemand anderes auf die Figur wirken kann, nach Titel (ohne die, die immer dem Wirker selbst gelten). */
export const otherSpellRuns = (pages: readonly RulesPage[]): { page: string; title: string; level: number; runs: { id: string }[] }[] =>
  pages
    .flatMap((p) => {
      const runs = spellWhiles(p).filter(({ w }) => !spellOnSelf(p.spell!, w)).map(({ w }) => ({ id: w.id }));
      return runs.length ? [{ page: p.id, title: p.title, level: p.spell!.level, runs }] : [];
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'de'));

/** Was eine Rast beendet: alles, was höchstens so lange hält, und was nur bis zum nächsten Zug oder Angriff gilt. */
export function restRunEnds(runs: readonly RunState[], rest: 'short' | 'long'): RunState[] {
  return runs.filter((r) => r.entry !== null && (r.until !== undefined || endsWithRest(r.minutes, rest)));
}

/** Was mit dem eigenen Angriff endet (Zielsicher, Unsichtbarkeit): nur, was der Figur selbst gilt. */
export function attackRunEnds(runs: readonly RunState[], conc: string | null): CharChanges {
  return Object.assign({}, ...runs.filter((r) => r.until === 'attack' && r.entry?.me).map((r) => endRunChanges(r, conc))) as CharChanges;
}

// ---------------------------------------------------------------- Offene Rettungswürfe zur Konzentration

export function openChecks(e: CharEntries): number[] {
  const v = e[RUN.concChecks]?.v;
  if (!isRecord(v) || v['id'] !== concentratingOn(e) || v['id'] === null || !Array.isArray(v['dcs'])) return [];
  return v['dcs'].filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 30);
}

/** Offene Rettungswürfe setzen (leer = keine). */
export const openCheckChanges = (id: string, dcs: readonly number[]): CharChanges => ({ [RUN.concChecks]: dcs.length ? { id, dcs: [...dcs] } : null });

// ---------------------------------------------------------------- Aufräumen beim Speichern

/**
 * Jede Änderung am Bogen um das ergänzen, was mit ihr endet: Wechselt oder endet die Konzentration, enden ihre Zauber,
 * ihr gemerkter Grad und ihre offenen Rettungswürfe; ist die Figur danach bei 0 TP oder kampfunfähig (`down`), endet,
 * was damit endet (Kampfrausch). Was die Änderung selbst setzt, bleibt.
 */
export function settleRuns(changes: CharChanges, e: CharEntries, runs: readonly RunState[], down: boolean): CharChanges {
  const out: CharChanges = { ...changes };
  const live = (path: string): boolean => (e[path]?.v ?? null) !== null;
  const conc = concentratingOn(e);
  if (RUN.concentration in changes) {
    const other = changes[RUN.concentration] !== conc;
    for (const r of runs) if (other && r.concentration && r.entry && !r.entry.other && !(r.path in changes)) out[r.path] = null;
    for (const path of [RUN.concGrade, RUN.concChecks]) if (!(path in changes) && live(path)) out[path] = null;
  }
  if (down) for (const r of runs) if (r.ends && r.entry && !(r.path in changes)) out[r.path] = null;
  return out;
}
