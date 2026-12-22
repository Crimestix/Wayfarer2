/**
 * Was der Spielleiter selbst aus einem Regelbaustein entfernt hat (`gone` am Baustein): „Regeln auffrischen“ schlägt es
 * nicht wieder vor und schreibt es nicht zurück, auch wenn der Seitentext oder das SRD es weiter hergäbe. Gemerkt wird
 * beim Bearbeiten im Formular (withGone); vor dem Ergänzen fällt es aus der heutigen Lesung heraus (withoutGone). Fügt er
 * es selbst wieder hinzu, gilt es nicht mehr als entfernt. Rein.
 *
 * Schlüssel: Wirkungen nach ihrem Platz (`e|sense|darkvision@`), Wahlen nach ihrer Kennung (`c|skills`), Möglichkeiten
 * einer Liste ohne Wirkung (`c|stil/bogen`), einzelne Angaben daran (`…#uses`), Felder des Bausteins (`f|feat`).
 */
import { effectSlot, stable } from './pasteRefresh';
import { emptyEffect } from './ruleForm';
import type { Choice, Effect, RuleBlock } from './ruleBlocks';

/** Mehr merkt sich ein Baustein nicht (die ältesten fallen weg). */
const GONE_MAX = 200;
type Fields = Record<string, unknown>;

/** Platz einer Wirkung. Zähler zählen nach ihrem Namen: ihre Kennung wechselt je nach Lesung (`u3`, `kampfrausch`). */
function effectKey(e: Effect, all: readonly Effect[]): string {
  const at = `@${e.level ?? ''}`;
  switch (e.t) {
    case 'uses':
      return `e|uses|${e.label?.trim() || e.id}${at}`;
    case 'action':
      return `e|action|${e.activation}${at}`;
    case 'spell':
      return `e|spell|${e.spell}${at}`;
    case 'grant':
      return `e|grant|${e.page}${at}`;
    case 'refill':
    case 'onInitiative': {
      const own = all.find((x) => x.t === 'uses' && x.id === e.target);
      return `e|${e.t}|${own?.t === 'uses' ? own.label?.trim() || e.target : e.target}${at}`;
    }
    default:
      return `e|${effectSlot(e) ?? stable(e)}`;
  }
}
const choiceKey = (c: Choice): string => `c|${c.id}`;
const optionKey = (c: Choice, option: string): string => `${choiceKey(c)}/${option}`;

/** Felder des Kopfes, die sich aus Text oder SRD wieder füllen ließen. */
const HEAD_FIELDS = ['feat', 'equipment', 'multiclass'] as const;
const isFilled = (v: unknown): boolean => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0);

/** Frisch hinzugefügt und noch nicht ausgefüllt: sagt nichts über das, was die Seite hergibt. Eine Vorgabe, die schon
 * etwas bedeutet („Bonusaktion“), zählt dagegen – so steht sie auch auf vielen Seiten. */
function isBlank(e: Effect): boolean {
  const { level: _level, ...bare } = e;
  return stable(bare) === stable(emptyEffect(e.t)) && Object.values(bare).some((v) => v === '' || (Array.isArray(v) && v.length === 0));
}

/** Alles Vorhandene als Schlüssel; Angaben (`#feld`) nur dort, wo es sie gibt. */
function keysOf(rule: RuleBlock): Set<string> {
  const out = new Set<string>();
  const fields = (key: string, x: object) => {
    for (const [k, v] of Object.entries(x)) if (isFilled(v)) out.add(`${key}#${k}`);
  };
  for (const e of rule.effects) {
    if (isBlank(e)) continue;
    const key = effectKey(e, rule.effects);
    out.add(key);
    fields(key, e);
  }
  for (const c of rule.choices) {
    out.add(choiceKey(c));
    fields(choiceKey(c), c.from);
    if (c.from.from === 'list') for (const o of c.from.options) if (o.effects.length) out.add(optionKey(c, o.id));
  }
  for (const f of HEAD_FIELDS) if (isFilled((rule as unknown as Fields)[f])) out.add(`f|${f}`);
  return out;
}

/** Nach einer Bearbeitung von Hand: `next` samt dem, was dabei gegenüber `before` weggefallen ist. */
export function withGone<R extends RuleBlock>(before: RuleBlock, next: R): R {
  const now = keysOf(next);
  // Eine Angabe zählt einzeln nur, solange ihre Wirkung bzw. Wahl noch da ist.
  const lost = [...keysOf(before)].filter((k) => !now.has(k) && (!k.includes('#') || now.has(k.slice(0, k.indexOf('#')))));
  const gone = [...new Set([...(before.gone ?? []), ...lost])].filter((k) => !now.has(k)).slice(-GONE_MAX);
  const { gone: _old, ...rest } = next;
  return (gone.length ? { ...rest, gone } : rest) as R;
}

/** Hat der Spielleiter dieses Feld des Bausteins selbst geleert? */
export const fieldGone = (rule: { gone?: unknown }, field: (typeof HEAD_FIELDS)[number]): boolean => Array.isArray(rule.gone) && rule.gone.includes(`f|${field}`);

/** Heutige Lesung (`fresh`) ohne das, was der Spielleiter an diesem Baustein entfernt hat. */
export function withoutGone<R extends RuleBlock>(fresh: R, old: RuleBlock): R {
  if (!old.gone?.length) return fresh;
  const gone = new Set(old.gone);
  const lean = <T extends object>(key: string, x: T): T => {
    const cut = Object.keys(x).filter((k) => gone.has(`${key}#${k}`));
    return cut.length ? (Object.fromEntries(Object.entries(x).filter(([k]) => !cut.includes(k))) as T) : x;
  };
  const effects = fresh.effects
    .map((e) => ({ e, key: effectKey(e, fresh.effects) }))
    .filter((x) => !gone.has(x.key))
    .map((x) => lean(x.key, x.e));
  const choices = fresh.choices
    .filter((c) => !gone.has(choiceKey(c)))
    .map((c) => {
      const from = lean(choiceKey(c), c.from);
      if (from.from !== 'list') return { ...c, from };
      return { ...c, from: { ...from, options: from.options.map((o) => (gone.has(optionKey(c, o.id)) ? { ...o, effects: [] } : o)) } };
    });
  return { ...fresh, effects, choices };
}
