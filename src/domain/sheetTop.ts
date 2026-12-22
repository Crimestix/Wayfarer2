/**
 * Kopf und obere Hälfte des Bogens (Teil A): kleine reine Rechnungen für Würfelausdrücke, TP-Vorschau, Anpassung der
 * höchsten TP, Bewegungsarten, Übungen nach Art, Verteidigungen mit Herkunft, Erschöpfung und die Vorschau der Rasten.
 * Die Komponenten in src/sheet/parts rechnen nicht selbst, sie rufen diese Funktionen.
 *
 * Grundlage: Modell (domain/sheet) und Spielteil (domain/sheetPlay). Eigene Werte gehen vor; nichts sperrt.
 */
import type { CharEntries } from './charDoc';
import { DAMAGE_TYPES } from './ruleBlocks';
import { hpSetChanges, STATE, type AbilityKey, type CharChanges, type HpState, type SheetModel } from './sheet';
import { EXHAUSTION_MAX, restExhaustion, restInspiration, shortRestHeal, type DefenseRow, type SaveNote, type SheetPlay, type Tracker } from './sheetPlay';

// ---------------------------------------------------------------- Zahlen und Würfel

/** Zahl aus „+3“, „−1“, „14“, „9 m“; null = keine. */
export function numberOf(text: string | undefined | null): number | null {
  if (!text) return null;
  const m = /^\s*([+\-−]?)\s*(\d+)/.exec(text);
  if (!m) return null;
  return (m[1] === '-' || m[1] === '−' ? -1 : 1) * Number(m[2]);
}

/** „+3“, „−1“, „+0“. */
const signed = (n: number): string => (n < 0 ? `−${-n}` : `+${n}`);

/**
 * Ausdruck für einen W20-Wurf mit dem gezeigten Bonus („+3“ → „W20+3“); Erschöpfung zieht `penalty` ab (2024: 2 je
 * Stufe auf jede W20-Prüfung). Ohne lesbaren Bonus: null (dann kein Würfelknopf).
 */
export function d20Expr(bonusText: string | undefined | null, penalty = 0): string | null {
  const n = numberOf(bonusText);
  if (n === null) return null;
  const total = n - Math.max(0, penalty);
  return total === 0 ? 'W20' : `W20${total > 0 ? '+' : '-'}${Math.abs(total)}`;
}

/** Beschriftung des Wurfs („Stärke“, mit Erschöpfung „Stärke (Erschöpfung −2)“). */
export const rollLabel = (name: string, penalty: number): string => (penalty > 0 ? `${name} (Erschöpfung −${penalty})` : name);

/** Modifikator eines Attributs aus dem Modell (für die Kurze Rast: Kon); 0, wenn keiner da ist. */
export function abilityMod(m: SheetModel, key: AbilityKey): number {
  return numberOf(m.abilities.find((a) => a.key === key)?.mod?.text) ?? 0;
}

// ---------------------------------------------------------------- Trefferpunkte

/** Was eine Heilung bzw. ein Schaden um `amount` ergäbe (Vorschau im TP-Fenster). Schaden frisst zuerst temporäre TP. */
export function hpPreview(hp: HpState, amount: number): { heal: number; damage: number; temp: number } {
  const n = Math.max(0, Math.floor(amount));
  const absorbed = Math.min(hp.temp, n);
  return {
    heal: Math.min(hp.max, Math.max(hp.cur, hp.cur + n)),
    damage: Math.max(0, hp.cur - (n - absorbed)),
    temp: hp.temp - absorbed,
  };
}

/**
 * Höchste TP für das TP-Fenster: `base` = Höchstzahl ohne Anpassung (eigene vor Regel), `rule` = Höchstzahl nach dem
 * Regelwerk ohne Anpassung (null = Bogen von Hand), `adjust` = Anpassung. Die gespeicherte Höchstzahl enthält die
 * Anpassung schon; ihr Grundwert ist daher gespeicherte Höchstzahl − Anpassung.
 */
export function hpMaxInfo(hp: HpState, derivedMax: number | null): { base: number | null; rule: number | null; adjust: number } {
  const adjust = hp.maxMod ?? 0;
  const rule = hp.base ?? derivedMax;
  const base = hp.set ? Math.max(1, hp.max - adjust) : rule;
  return { base, rule, adjust };
}

/**
 * Höchst-TP-Anpassung setzen (`st/hpmaxmod`, 0 = keine): höchste TP = Grundwert + Anpassung. Der Grundwert ist die
 * Höchstzahl ohne Anpassung (eine eigene Höchstzahl geht vor der Regel). Gespeichert wird die Höchstzahl samt
 * Anpassung, damit Werte-Block und Spieltisch dieselbe Zahl zeigen.
 */
export function hpAdjustChanges(hp: HpState, base: number, adjust: number): CharChanges {
  const a = Math.trunc(adjust);
  const max = Math.max(1, base + a);
  const pool = hpSetChanges(hp, { max, cur: Math.min(hp.cur, max) });
  const was = hp.maxMod ?? 0;
  return { ...pool, ...(a !== was ? { [`st/${STATE.hpMaxMod}`]: a !== 0 ? a : null } : {}) };
}

/** Höchste TP von Hand überschreiben: beendet eine Anpassung. */
export function hpMaxOverrideChanges(hp: HpState, max: number): CharChanges {
  return { ...hpSetChanges(hp, { max }), ...(hp.maxMod !== undefined ? { [`st/${STATE.hpMaxMod}`]: null } : {}) };
}

/** Die abweichende Höchstzahl wieder auf den Regelwert setzen (`hp.rule`); wer voll war, bleibt voll. */
export function hpToRuleChanges(hp: HpState): CharChanges {
  if (hp.rule === undefined) return {};
  return hpSetChanges(hp, { max: hp.rule, cur: hp.cur >= hp.max ? hp.rule : Math.min(hp.cur, hp.rule) });
}

/** Ganze Zahl mit Vorzeichen lesen („+5“, „−3“, „4“, leer = 0); null = unlesbar. */
export function parseSigned(raw: string): number | null {
  const t = raw.trim().replace(/−/g, '-').replace(/\s+/g, '');
  if (t === '') return 0;
  if (!/^[+-]?\d{1,4}$/.test(t)) return null;
  return Number(t);
}

/** Höchste TP aus der Ableitung (Vorrat {cur, max} am TP-Feld); null = keine. */
export function derivedHpMax(values: Record<string, unknown> | undefined, fieldId: string): number | null {
  const v = values?.[fieldId];
  if (v && typeof v === 'object' && 'max' in v && typeof (v as { max: unknown }).max === 'number') return (v as { max: number }).max;
  return typeof v === 'number' ? v : null;
}

// ---------------------------------------------------------------- Bewegung

export interface SpeedLine {
  label: string;
  text: string;
}

const SPEED_LABELS = ['Fliegen', 'Schwimmen', 'Klettern', 'Graben'];
const fmtM = (m: number): string => `${String(Math.round(m * 100) / 100).replace('.', ',')} m`;

/**
 * Bewegungsarten aus dem Text der Bewegung („9 m, Fliegen 9 m“) – Gehen zuerst. Erschöpfung zieht `penalty` Meter ab
 * (nur Anzeige). Weitere Arten aus dem Spielteil (`play.speeds`, schon mit Abzug) ergänzen, was der Text nicht nennt.
 */
export function speedLines(speedText: string, extra: SheetPlay['speeds'], penalty: number): SpeedLine[] {
  const out: SpeedLine[] = [];
  const lessBy = (seg: string): string => {
    if (penalty <= 0) return seg;
    const m = /(\d+(?:[.,]\d+)?)\s*m\b/.exec(seg);
    if (!m) return seg;
    const v = Math.max(0, Number(m[1]!.replace(',', '.')) - penalty);
    return seg.replace(m[0], fmtM(v));
  };
  // Ein Komma vor einer Ziffer ist das Dezimalkomma („13,5 m“), kein Trenner.
  for (const raw of speedText.split(/;|,(?!\d)/)) {
    const seg = raw.trim();
    if (!seg) continue;
    const label = SPEED_LABELS.find((l) => seg.startsWith(l));
    if (label) out.push({ label, text: lessBy(seg.slice(label.length).trim()) });
    else out.push({ label: out.length === 0 ? 'Gehen' : '', text: lessBy(seg) });
  }
  for (const x of extra) if (!out.some((o) => o.label === x.label)) out.push({ label: x.label, text: x.text.startsWith(x.label) ? x.text.slice(x.label.length).trim() : x.text });
  return out;
}

// ---------------------------------------------------------------- Übungen und Training

export interface ProfGroup {
  label: string;
  items: string[];
}

const PROF_KINDS = ['Rüstung', 'Waffen', 'Werkzeuge', 'Sprachen'];

/**
 * Übungen nach Art (Vorbild: Rüstung, Waffen, Werkzeuge, Sprachen) aus dem Text „Rüstung: …; Waffen: …; Werkzeuge: …“
 * und dem Text der Sprachen. Was keiner Art zugeordnet ist, steht unter „Weitere“. Leere Arten fehlen.
 */
export function proficiencyGroups(profText: string, languagesText: string): ProfGroup[] {
  const map = new Map<string, string[]>();
  const add = (label: string, list: string) => {
    const items = list.split(/,/).map((x) => x.trim()).filter(Boolean);
    if (items.length) map.set(label, [...(map.get(label) ?? []), ...items]);
  };
  for (const raw of profText.split(/[;\n]/)) {
    const seg = raw.trim();
    if (!seg) continue;
    const m = /^([^:]{1,30}):\s*(.*)$/.exec(seg);
    const label = m ? PROF_KINDS.find((k) => m[1]!.trim().toLowerCase() === k.toLowerCase()) : undefined;
    if (m && label) add(label, m[2]!);
    else add('Weitere', seg);
  }
  add('Sprachen', languagesText);
  const order = [...PROF_KINDS, 'Weitere'];
  return order.filter((k) => map.has(k)).map((k) => ({ label: k, items: map.get(k)! }));
}

// ---------------------------------------------------------------- Rettungswürfe

/** Hinweise aus Merkmalen für einen Rettungswurf (gezielt) bzw. für alle („all“). */
export function saveNotesFor(notes: readonly SaveNote[], key: AbilityKey | 'all'): SaveNote[] {
  return notes.filter((n) => (key === 'all' ? n.abilities === 'all' : n.abilities !== 'all' && n.abilities.includes(key)));
}

// ---------------------------------------------------------------- Verteidigungen

/** Eigene Verteidigungen (freier Text, eine je Zeile oder durch Komma getrennt). */
export const OWN_DEFENSES = 'st/defenses';

export const ownDefensesText = (e: CharEntries): string => {
  const v = e[OWN_DEFENSES]?.v;
  return typeof v === 'string' ? v : '';
};

/** Eigene Verteidigungen setzen (leer löscht). */
export function ownDefensesChanges(raw: string): CharChanges {
  const v = raw.replace(/\s+$/u, '');
  return { [OWN_DEFENSES]: v.trim() === '' ? null : v };
}

export interface DefenseGroup {
  label: string;
  items: { label: string; source: string }[];
}

const DEFENSE_KINDS: { kind: DefenseRow['kind']; label: string }[] = [
  { kind: 'resistance', label: 'Resistenzen' },
  { kind: 'immunity', label: 'Immunitäten' },
  { kind: 'vulnerability', label: 'Anfälligkeiten' },
  { kind: 'condition', label: 'Zustandsimmunitäten' },
];

/** Ab so vielen Schadensarten aus einer Quelle steht statt der Liste „alle Schadensarten“. */
const MANY_DAMAGE = DAMAGE_TYPES.length - 3;

function shortDefenses(items: DefenseGroup['items']): DefenseGroup['items'] {
  const known = new Set(DAMAGE_TYPES.map((t) => t.label));
  const out: DefenseGroup['items'] = [];
  for (const source of new Set(items.map((i) => i.source))) {
    const mine = items.filter((i) => i.source === source);
    const have = new Set(mine.map((i) => i.label).filter((l) => known.has(l)));
    if (have.size < MANY_DAMAGE) out.push(...mine);
    else {
      const rest = DAMAGE_TYPES.filter((t) => !have.has(t.label)).map((t) => t.label);
      out.push({ label: `alle Schadensarten${rest.length ? ` außer ${rest.join(', ')}` : ''}`, source }, ...mine.filter((i) => !known.has(i.label)));
    }
  }
  return out;
}

/**
 * Verteidigungen nach Art mit Herkunft (aus `play.defenses`). Ohne Spielteil, aber mit älterer Ableitung
 * („Resistenz: Feuer“) zählen deren Zeilen; eigene stehen zuletzt unter „Eigene“.
 */
export function defenseGroups(rows: readonly DefenseRow[], legacy: readonly string[], own: string): DefenseGroup[] {
  const out: DefenseGroup[] = [];
  for (const k of DEFENSE_KINDS) {
    const items = rows.filter((r) => r.kind === k.kind).map((r) => ({ label: r.label, source: r.source }));
    if (items.length) out.push({ label: k.label, items: k.kind === 'condition' ? items : shortDefenses(items) });
  }
  if (!rows.length && legacy.length) out.push({ label: 'Aus dem Regelwerk', items: legacy.map((l) => ({ label: l, source: '' })) });
  const mine = own
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((label) => ({ label, source: '' }));
  if (mine.length) out.push({ label: 'Eigene', items: mine });
  return out;
}

/**
 * Was Schaden gerade halbiert, für die Zeile neben „Schaden“: „Resistenz: Hiebschaden (Kampfrausch)“. Welche Art der
 * Treffer hat, weiß nur der Spieler – darum ein Angebot, nie von selbst. null = nichts.
 */
export function resistanceText(play: Pick<SheetPlay, 'defenses' | 'conditions'>, own: string): string | null {
  const rows = play.defenses.filter((r) => r.kind === 'resistance').map((r) => ({ label: r.label, source: r.source }));
  const parts: string[] = [];
  if (play.conditions.active.includes('petrified')) parts.push('alle Schadensarten (Versteinert)');
  const bySource = new Map<string, string[]>();
  for (const i of shortDefenses(rows)) bySource.set(i.source, [...(bySource.get(i.source) ?? []), i.label]);
  for (const [source, labels] of bySource) parts.push(`${labels.join(', ')}${source ? ` (${source})` : ''}`);
  for (const line of own.split(/[\n,]/).map((x) => x.trim())) if (/resisten/i.test(line)) parts.push(line.replace(/^resistenz(en)?( gegen|:)?\s*/i, '') || line);
  return parts.length ? `Resistenz: ${parts.join(' · ')}` : null;
}

/** Halber Schaden (Resistenz), abgerundet. */
export const halfDamage = (amount: number): number => Math.floor(Math.max(0, amount) / 2);

// ---------------------------------------------------------------- Zustände

/** Wirkung der Erschöpfung (2024): −2 je Stufe auf W20-Prüfungen, −1,5 m Bewegung je Stufe, Stufe 6 = Tod. */
export function exhaustionEffect(level: number): string {
  const n = Math.min(EXHAUSTION_MAX, Math.max(0, Math.floor(level)));
  if (n === 0) return 'Keine Erschöpfung.';
  if (n >= EXHAUSTION_MAX) return 'Stufe 6: Die Figur stirbt.';
  return `W20-Prüfungen −${2 * n} · Bewegung −${fmtM(1.5 * n)}`;
}

// ---------------------------------------------------------------- Rasten

/** Ein Trefferwürfel-Stapel für die Kurze Rast: Name, Würfel, übrig. */
export interface HitDiceRow {
  classPage: string;
  label: string;
  die: number;
  max: number;
  used: number;
  left: number;
}

export function hitDiceRows(play: SheetPlay, classTitle: (page: string) => string): HitDiceRow[] {
  return play.hitDice.map((h) => {
    const title = classTitle(h.classPage);
    return { classPage: h.classPage, label: title ? `W${h.die} · ${title}` : `W${h.die}`, die: h.die, max: h.max, used: h.used, left: Math.max(0, h.max - h.used) };
  });
}

/** „W10+2“ – Ausdruck je Trefferwürfel mit Kon-Mod (Anzeige). */
export const hitDieText = (die: number, conMod: number): string => (conMod === 0 ? `W${die}` : `W${die}${conMod > 0 ? '+' : '−'}${Math.abs(conMod)}`);

/** Würfe lesen (leere Felder zählen nicht; Unlesbares auch nicht); begrenzt auf 1…Seiten. */
export function readRolls(raws: readonly string[], die: number): number[] {
  return raws.flatMap((r) => {
    const t = r.trim();
    if (!/^\d{1,3}$/.test(t)) return [];
    const n = Number(t);
    return n >= 1 && n <= die ? [n] : [];
  });
}

/** Heilung der Kurzen Rast aus allen Würfen (Vorschau). */
export function shortRestPreviewHeal(rolls: readonly number[], conMod: number, hp: HpState | null): { heal: number; to: number | null } {
  const heal = shortRestHeal(rolls, conMod);
  return { heal, to: hp && hp.set ? Math.min(hp.max, hp.cur + heal) : null };
}

const restOf = (t: Tracker): string => t.label;

/** Was die Kurze Rast außer der Heilung zurückgibt (Vorschau): Zähler der Kurzen Rast, teilweise die der Langen. */
export function shortRestPreview(play: SheetPlay, inspired = false): string[] {
  const out: string[] = [];
  const insp = inspired ? [] : restInspiration(play, 'short');
  if (insp.length) out.push(`Heldische Inspiration (${insp.join(', ')})`);
  const ex = play.conditions.exhaustion;
  const less = ex > 0 ? restExhaustion(play, 'short') : [];
  if (less.length) out.push(`Erschöpfung ${ex} → ${ex - 1} (${less.join(', ')})`);
  for (const t of play.trackers) {
    if (t.used <= 0 || t.path.startsWith('hd/')) continue;
    if (t.rest === 'short') out.push(`${restOf(t)}: ${t.regain ?? 'alle'} zurück`);
    else if (t.rest === 'long' && t.shortRegain) out.push(`${restOf(t)}: ${Math.min(t.used, t.shortRegain)} zurück`);
  }
  return out;
}

/** Was die Lange Rast zurücksetzt (Vorschau vor dem Bestätigen), aus dem Ergebnis von `longRestChanges`. */
export function longRestPreview(changes: CharChanges, hp: HpState | null, play: SheetPlay): string[] {
  const out: string[] = [];
  const reduced = hp && hp.set && hp.maxMod !== undefined && hp.maxMod < 0 ? hp.maxMod : 0;
  if (hp && reduced < 0) out.push(`Höchste TP wieder normal: ${hp.max} → ${hp.max - reduced}`);
  if (hp && hp.set && (hp.cur < hp.max || reduced < 0)) out.push(`Trefferpunkte: ${hp.cur} → ${hp.max - reduced}`);
  if (hp && hp.temp > 0 && 'st/tempHp' in changes) out.push(`Temporäre TP (${hp.temp}) enden`);
  if ('st/deathOk' in changes || 'st/deathFail' in changes || 'st/stable' in changes) out.push('Todesrettungswürfe zurückgesetzt');
  const back = (t: Tracker): boolean => t.used > 0 && t.path in changes;
  const hd = play.hitDice.filter(back);
  if (hd.length) out.push(`Trefferwürfel zurück: ${hd.map((h) => `${h.used} × W${h.die}`).join(', ')}`);
  const slots = play.trackers.filter((t) => t.path.startsWith('slot/') && back(t));
  if (slots.length) out.push(`Zauberplätze zurück: ${slots.map((t) => `${t.label} (${t.used})`).join(', ')}`);
  const trackers = [...play.trackers, ...(play.idleTrackers ?? [])];
  // Teilweise zurück (Ladungen 1W6+1): in der Änderung steht, wie viele verbraucht bleiben.
  for (const t of trackers) if (t.path.startsWith('use/') && back(t)) out.push(`${t.owner ? `${t.owner} – ` : ''}${t.label}: ${t.used - Number(changes[t.path] ?? 0)} zurück`);
  const known = new Set(trackers.map((t) => t.path));
  const orphans = Object.keys(changes).filter((p) => /^(use|slot|hd)\//.test(p) && !known.has(p));
  if (orphans.length) out.push(orphans.length === 1 ? '1 weiterer Zähler zurück' : `${orphans.length} weitere Zähler zurück`);
  const ex = play.conditions.exhaustion;
  if (ex > 0) out.push(`Erschöpfung ${ex} → ${ex - 1}`);
  if (changes['st/inspiration'] === true) out.push(`Heldische Inspiration (${restInspiration(play, 'long').join(', ')})`);
  return out;
}

/** Vorzeichen-Text für Anzeigen (z. B. die Anpassung der höchsten TP). */
export const signedText = signed;
