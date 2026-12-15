/**
 * Feldart „Rechnung“ im Baustein Werte: ein Wert, der sich aus anderen Feldern desselben Blocks ergibt, z. B.
 * `abrunden((Stä - 10) / 2)`. Von Hand gelesen (kein `eval`, keine Abhängigkeit). Grammatik: siehe `StatField.expr`.
 *
 * Fehler blockieren nie: Es gibt dann kein Ergebnis, nur einen ruhigen Hinweis („Rechnung: unbekanntes Feld „STA““).
 * Das Ergebnis wird nie gespeichert – es entsteht beim Anzeigen jedes Mal neu.
 */
import { normalize } from './search';
import { parseNumber, valueOf, valueText, type StatField, type Stats, type StatValue } from './stats';

export type FormulaResult = { value: number } | { hint: string };

type Fn = 'abrunden' | 'aufrunden' | 'min' | 'max';

type Expr =
  | { k: 'num'; v: number }
  | { k: 'field'; name: string }
  | { k: 'neg'; a: Expr }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; a: Expr; b: Expr }
  | { k: 'call'; fn: Fn; args: Expr[] };

const FUNCTIONS: Record<string, Fn> = { abrunden: 'abrunden', aufrunden: 'aufrunden', min: 'min', max: 'max' };

type Token =
  | { t: 'num'; v: number }
  | { t: 'word'; v: string }
  | { t: 'name'; v: string }
  | { t: 'op'; v: '+' | '-' | '*' | '/' }
  | { t: '(' }
  | { t: ')' }
  | { t: ',' };

const hint = (text: string): { hint: string } => ({ hint: `Rechnung: ${text}` });

const OPS: Record<string, '+' | '-' | '*' | '/'> = { '+': '+', '-': '-', '−': '-', '–': '-', '*': '*', '×': '*', '·': '*', '/': '/', ':': '/' };

/** Zeichen eines Namens als Wort: Buchstaben (auch Umlaute), Ziffern, `_`. */
const WORD_START = /[\p{L}_]/u;
const WORD_PART = /[\p{L}\p{N}_]/u;

/** Steht in der Argumentliste ab `open` („(“) auf oberster Ebene ein „;“? Dann trennt „;“, und „,“ ist Dezimalzeichen. */
function usesSemicolon(src: string, open: number): boolean {
  let depth = 0;
  for (let k = open; k < src.length; k++) {
    const c = src[k];
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return false;
    else if (c === ';' && depth === 1) return true;
  }
  return false;
}

function tokenize(src: string): Token[] | { hint: string } {
  const out: Token[] = [];
  // Offene Klammern: true = Argumentliste einer Funktion, in der „,“ die Werte trennt (nicht Dezimalzeichen ist).
  const frames: boolean[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/\d/.test(c)) {
      // Dezimalzeichen „,“ oder „.“ nur direkt zwischen Ziffern – „min(1, 5)“ bleibt zwei Werte. In der Argumentliste
      // einer Funktion trennt „,“ immer („min(1,5)“ = 1 und 5); wer dort „1,5“ meint, trennt mit „;“ oder schreibt „1.5“.
      const comma = frames[frames.length - 1] !== true;
      const m = (comma ? /^\d+(?:[.,]\d+)?/ : /^\d+(?:\.\d+)?/).exec(src.slice(i))!;
      out.push({ t: 'num', v: Number(m[0].replace(',', '.')) });
      i += m[0].length;
      continue;
    }
    if (c === '[') {
      const end = src.indexOf(']', i + 1);
      if (end < 0) return hint('„[“ ohne „]“');
      const name = src.slice(i + 1, end).trim();
      if (name === '') return hint('leere Klammer „[]“');
      out.push({ t: 'name', v: name });
      i = end + 1;
      continue;
    }
    if (WORD_START.test(c)) {
      let j = i + 1;
      while (j < src.length && WORD_PART.test(src[j]!)) j++;
      out.push({ t: 'word', v: src.slice(i, j) });
      i = j;
      continue;
    }
    const op = OPS[c];
    if (op) out.push({ t: 'op', v: op });
    else if (c === '(') {
      const prev = out[out.length - 1];
      frames.push(prev?.t === 'word' && FUNCTIONS[normalize(prev.v)] !== undefined && !usesSemicolon(src, i));
      out.push({ t: c });
    } else if (c === ')') {
      frames.pop();
      out.push({ t: c });
    }
    else if (c === ',' || c === ';') out.push({ t: ',' });
    else return hint(`unerwartetes Zeichen „${c}“`);
    i++;
  }
  return out;
}

/** Eine Rechnung lesen. Ohne Fehler der Rechenbaum, sonst ein Hinweis. */
export function parseFormula(src: string): { expr: Expr } | { hint: string } {
  if (src.trim() === '') return hint('noch leer');
  const tokens = tokenize(src);
  if (!Array.isArray(tokens)) return tokens;
  let pos = 0;
  const peek = () => tokens[pos];
  const fail = (text: string): never => {
    throw new ParseError(text);
  };
  const describe = (t: Token | undefined) => (!t ? 'Ende' : t.t === 'num' ? `„${t.v}“` : t.t === 'word' || t.t === 'name' || t.t === 'op' ? `„${t.v}“` : `„${t.t}“`);

  const sum = (): Expr => {
    let a = product();
    for (let t = peek(); t?.t === 'op' && (t.v === '+' || t.v === '-'); t = peek()) {
      pos++;
      a = { k: 'bin', op: t.v, a, b: product() };
    }
    return a;
  };
  const product = (): Expr => {
    let a = unary();
    for (let t = peek(); t?.t === 'op' && (t.v === '*' || t.v === '/'); t = peek()) {
      pos++;
      a = { k: 'bin', op: t.v, a, b: unary() };
    }
    return a;
  };
  const unary = (): Expr => {
    const t = peek();
    if (t?.t === 'op' && (t.v === '-' || t.v === '+')) {
      pos++;
      const a = unary();
      return t.v === '-' ? { k: 'neg', a } : a;
    }
    return atom();
  };
  const atom = (): Expr => {
    const t = peek();
    if (!t) return fail('Wert fehlt am Ende');
    pos++;
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'name') return { k: 'field', name: t.v };
    if (t.t === '(') {
      const inner = sum();
      if (peek()?.t !== ')') fail('„)“ fehlt');
      pos++;
      return inner;
    }
    if (t.t === 'word') {
      const fn = FUNCTIONS[normalize(t.v)];
      if (!fn) return { k: 'field', name: t.v };
      if (peek()?.t !== '(') return fail(`„${t.v}“ braucht Klammern, z. B. ${fn}(…)`);
      pos++;
      const args: Expr[] = [];
      if (peek()?.t !== ')') {
        args.push(sum());
        while (peek()?.t === ',') {
          pos++;
          args.push(sum());
        }
      }
      if (peek()?.t !== ')') fail('„)“ fehlt');
      pos++;
      if ((fn === 'abrunden' || fn === 'aufrunden') && args.length !== 1) fail(`${fn} braucht genau einen Wert`);
      if (args.length === 0) fail(`${fn} braucht mindestens einen Wert`);
      return { k: 'call', fn, args };
    }
    return fail(`unerwartetes ${describe(t)}`);
  };

  try {
    const expr = sum();
    if (pos < tokens.length) return hint(`unerwartetes ${describe(peek())}`);
    return { expr };
  } catch (e) {
    if (e instanceof ParseError) return hint(e.message);
    throw e;
  }
}

class ParseError extends Error {}

/** Werte der Felder, die eine Rechnung braucht – nach Namen (über `normalize`). */
type Lookup = (name: string) => FormulaResult;

function evaluate(expr: Expr, lookup: Lookup): FormulaResult {
  switch (expr.k) {
    case 'num':
      return { value: expr.v };
    case 'field':
      return lookup(expr.name);
    case 'neg': {
      const a = evaluate(expr.a, lookup);
      return 'hint' in a ? a : { value: -a.value };
    }
    case 'bin': {
      const a = evaluate(expr.a, lookup);
      if ('hint' in a) return a;
      const b = evaluate(expr.b, lookup);
      if ('hint' in b) return b;
      if (expr.op === '/' && b.value === 0) return hint('Teilen durch 0');
      const v = expr.op === '+' ? a.value + b.value : expr.op === '-' ? a.value - b.value : expr.op === '*' ? a.value * b.value : a.value / b.value;
      return Number.isFinite(v) ? { value: v } : hint('Ergebnis zu groß');
    }
    case 'call': {
      const vals: number[] = [];
      for (const x of expr.args) {
        const r = evaluate(x, lookup);
        if ('hint' in r) return r;
        vals.push(r.value);
      }
      // Kleine Rechenfehler (0,1 + 0,2) sollen beim Runden nicht über eine Grenze kippen.
      const tidy = (n: number) => Math.round(n * 1e9) / 1e9;
      if (expr.fn === 'abrunden') return { value: Math.floor(tidy(vals[0]!)) };
      if (expr.fn === 'aufrunden') return { value: Math.ceil(tidy(vals[0]!)) };
      return { value: expr.fn === 'min' ? Math.min(...vals) : Math.max(...vals) };
    }
  }
}

/** Hat das Feld eine Vorgabe als Rechnung, die gerade gilt (Zahl ohne eigenen Wert und ohne feste Vorgabe)? */
const autoApplies = (stats: Stats, f: StatField): boolean => f.type === 'number' && !!f.auto && valueOf(stats, f) === undefined;

/**
 * Ergebnisse aller Rechnungen eines Werte-Blocks (nach Kennung des Feldes). `fields` sind die Felder, die der Block
 * zeigt. Darin stehen die Felder der Art „Rechnung“ – und Zahlen ohne eigenen Wert, deren Vorgabe eine Rechnung ist
 * (`auto`): ihr Ergebnis ist dann der gezeigte Wert.
 */
export function formulaResults(stats: Stats, fields: readonly StatField[]): Record<string, FormulaResult> {
  const { formulaOf, autoOf } = evaluator(stats, fields);
  const out: Record<string, FormulaResult> = {};
  for (const f of fields) {
    if (f.type === 'formula') out[f.id] = formulaOf(f);
    else if (autoApplies(stats, f)) out[f.id] = autoOf(f);
  }
  return out;
}

/**
 * Eigene Werte, die genau dem Ergebnis ihrer Vorgabe-Rechnung (`auto`) entsprechen, fallen weg – so folgen sie
 * künftig den anderen Werten (Rettungswurf = Mod, bis er geübt ist). Andere Werte bleiben unverändert.
 */
export function dropDerived(stats: Stats, fields: readonly StatField[]): Stats {
  const { autoOf } = evaluator(stats, fields);
  const drop = fields.filter((f) => {
    if (f.type !== 'number' || !f.auto) return false;
    const own = stats.values[f.id];
    if (typeof own !== 'number') return false;
    const r = autoOf(f);
    return 'value' in r && r.value === own;
  });
  if (!drop.length) return stats;
  const values = { ...stats.values };
  for (const f of drop) delete values[f.id];
  return { ...stats, values };
}

/** Rechnet Felder eines Blocks aus (mit Merken und Schutz vor Kreisen). `autoOf` rechnet die Vorgabe, auch wenn ein Wert da ist. */
function evaluator(stats: Stats, fields: readonly StatField[]): { formulaOf: (f: StatField) => FormulaResult; autoOf: (f: StatField) => FormulaResult } {
  const byName = new Map<string, StatField>();
  for (const f of fields) {
    const key = normalize(f.name.trim());
    if (key !== '' && !byName.has(key)) byName.set(key, f);
  }
  const done = new Map<string, FormulaResult>();
  const busy = new Set<string>();

  const run = (f: StatField, src: string): FormulaResult => {
    const known = done.get(f.id);
    if (known) return known;
    if (busy.has(f.id)) return hint(`Kreis über „${f.name.trim() || 'Feld'}“`);
    busy.add(f.id);
    const parsed = parseFormula(src);
    const r = 'hint' in parsed ? parsed : evaluate(parsed.expr, lookup);
    busy.delete(f.id);
    done.set(f.id, r);
    return r;
  };
  const formulaOf = (f: StatField): FormulaResult => run(f, f.expr ?? '');
  const autoOf = (f: StatField): FormulaResult => run(f, f.auto ?? '');

  const lookup: Lookup = (name) => {
    const f = byName.get(normalize(name.trim()));
    if (!f) return hint(`unbekanntes Feld „${name}“`);
    if (f.type === 'formula') return formulaOf(f);
    if (autoApplies(stats, f)) return autoOf(f);
    const v = valueOf(stats, f);
    const shown = f.name.trim();
    if (v === undefined || (typeof v === 'string' && v.trim() === '')) return hint(`„${shown}“ ist leer`);
    if (typeof v === 'number') return { value: v };
    if (typeof v === 'object') return { value: v.max };
    // Ein Bruch wie „1/8“ (Herausforderungsgrad) zählt als Zahl.
    const frac = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(v);
    const n = frac && Number(frac[2]) !== 0 ? Number(frac[1]) / Number(frac[2]) : parseNumber(v);
    return n === null ? hint(`„${shown}“ ist keine Zahl`) : { value: n };

  };

  return { formulaOf, autoOf };
}

/**
 * Eine Zahl zum Anzeigen: höchstens zwei Nachkommastellen mit Komma. Mit `sign` immer mit Vorzeichen („+2“, „−1“,
 * „+0“) – so lässt es sich auch wieder eintippen.
 */
export function formatNumber(n: number, sign = false): string {
  let r = Math.round(n * 100) / 100;
  if (Object.is(r, -0)) r = 0;
  const body = String(Math.abs(r)).replace('.', ',');
  if (r < 0) return `${sign ? '−' : '-'}${body}`;
  return sign ? `+${body}` : body;
}

/**
 * Was ein Feld zeigt: bei einer Rechnung ihr Ergebnis (sonst leer und ein Hinweis), bei einer Zahl mit Vorzeichen
 * „+2“, sonst der Wert wie eingetragen.
 */
export function shownValue(field: StatField, value: StatValue | undefined, result?: FormulaResult): { text: string; hint?: string } {
  if (field.type === 'formula') {
    if (!result) return { text: '' };
    return 'hint' in result ? { text: '', hint: result.hint } : { text: formatNumber(result.value, field.sign === true) };
  }
  if (field.type === 'number' && field.sign && typeof value === 'number') return { text: formatNumber(value, true) };
  // Zahl ohne Wert mit Vorgabe-Rechnung: ihr Ergebnis.
  if (field.type === 'number' && value === undefined && result && 'value' in result) return { text: formatNumber(result.value, field.sign === true) };

  return { text: valueText(value) };
}

/** Der Hinweis eines Ergebnisses, falls es keines gibt. */
export function resultHint(result: FormulaResult | undefined): string | undefined {
  return result && 'hint' in result ? result.hint : undefined;
}
