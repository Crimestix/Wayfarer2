/**
 * Arten der Mitschrift: wie der Spielleiter eine eigene Zeile festhält – „Begegnung“, „Abmachung“, „Gerücht“ …
 * Eine Art ist nur eine Marke an der Zeile. Sie ändert nichts an Seiten und verlangt nichts; ohne Art ist
 * die Zeile eine Notiz. Reine Daten und Rechnung.
 */
import { normalize } from './search';

export type LogMark =
  | 'meeting' | 'decision' | 'fight' | 'rest' | 'downtime' | 'quote'
  | 'change' | 'fate' | 'whereabouts' | 'discovery' | 'rumor' | 'lore'
  | 'promise' | 'attitude' | 'bond'
  | 'loot' | 'trade' | 'condition' | 'milestone' | 'wish' | 'transformation' | 'companion'
  | 'clue' | 'reveal' | 'knowledge' | 'writing' | 'guess';

export type MarkGroup = 'table' | 'world' | 'people' | 'party' | 'secrets';

export const MARK_GROUPS: readonly { id: MarkGroup; label: string }[] = [
  { id: 'table', label: 'Am Tisch' },
  { id: 'world', label: 'Die Welt' },
  { id: 'people', label: 'Zwischen Leuten' },
  { id: 'party', label: 'Die Gruppe' },
  { id: 'secrets', label: 'Geheimnisse' },
];

/** Stand einer Zeile, die offen bleiben kann (Abmachung, Gerücht). */
export type LogStatus = 'open' | 'yes' | 'no';

export interface MarkDef {
  id: LogMark;
  group: MarkGroup;
  label: string;
  /** Eine Zeile Erklärung für die Auswahl. */
  hint: string;
  /** Was im Eingabefeld steht, sobald die Art gewählt ist. */
  placeholder: string;
  /** Weitere Wörter, über die „/“ die Art findet (klein, ohne Akzente). */
  words: readonly string[];
  /** Gewicht für den Rückblick: 5 = trägt den Abend, 0 = kommt dort nicht vor. */
  weight: number;
  /** Beschriftung der drei Stände, wenn die Art einen Stand hat. */
  status?: Record<LogStatus, string>;
}

/** Die Arten in der Reihenfolge der Auswahl. */
export const MARKS: readonly MarkDef[] = [
  { id: 'meeting', group: 'table', label: 'Begegnung', hint: 'Die Gruppe trifft jemanden', placeholder: 'Wen trifft die Gruppe?', words: ['treffen', 'trifft', 'kennenlernen'], weight: 3 },
  { id: 'decision', group: 'table', label: 'Entscheidung', hint: 'Was die Gruppe beschlossen hat', placeholder: 'Was wurde entschieden?', words: ['beschluss', 'wahl'], weight: 5 },
  { id: 'fight', group: 'table', label: 'Kampf', hint: 'Gegen wen, und wie es ausging', placeholder: 'Gegen wen, und wie ging es aus?', words: ['gefecht', 'schlacht', 'angriff'], weight: 4 },
  { id: 'rest', group: 'table', label: 'Rast', hint: 'Kurze oder lange Rast', placeholder: 'Kurze oder lange Rast?', words: ['schlaf', 'lager', 'pause'], weight: 0 },
  { id: 'downtime', group: 'table', label: 'Freie Zeit', hint: 'Was die Gruppe zwischen den Abenteuern tut', placeholder: 'Wie lange, und wer tut was?', words: ['zeit', 'auszeit', 'pause'], weight: 1 },
  { id: 'quote', group: 'table', label: 'Zitat', hint: 'Ein Satz, der wörtlich bleiben soll', placeholder: 'Wer sagte was?', words: ['sagt', 'sagte', 'spruch'], weight: 2 },
  { id: 'change', group: 'world', label: 'Veränderung', hint: 'Etwas in der Welt ist jetzt anders', placeholder: 'Was ist jetzt anders?', words: ['welt', 'anders', 'wandel'], weight: 3 },
  { id: 'fate', group: 'world', label: 'Schicksal', hint: 'Jemand stirbt, verschwindet oder taucht wieder auf', placeholder: 'Wer, und was ist geschehen?', words: ['tot', 'tod', 'stirbt', 'verschollen', 'lebt'], weight: 5 },
  { id: 'whereabouts', group: 'world', label: 'Verbleib', hint: 'Jemand ist jetzt an einem anderen Ort', placeholder: 'Wer ist jetzt wo?', words: ['aufenthalt', 'umzug', 'wo'], weight: 2 },
  { id: 'discovery', group: 'world', label: 'Entdeckung', hint: 'Ein Ort oder eine Sache wurde gefunden', placeholder: 'Was wurde entdeckt?', words: ['entdeckt', 'fund', 'gefunden'], weight: 5 },
  {
    id: 'rumor', group: 'world', label: 'Gerücht', hint: 'Gehört, aber nicht geprüft', placeholder: 'Was erzählt man sich?', words: ['geruecht', 'gerede', 'hoerensagen'], weight: 3,
    status: { open: 'ungeprüft', yes: 'stimmt', no: 'falsch' },
  },
  { id: 'lore', group: 'world', label: 'Weltwissen', hint: 'Eine Tatsache der Welt, am Tisch festgelegt', placeholder: 'Was steht jetzt fest?', words: ['wissen', 'tatsache', 'kanon'], weight: 3 },
  {
    id: 'promise', group: 'people', label: 'Abmachung', hint: 'Versprechen, Auftrag oder Schuld – bleibt offen, bis sie abgehakt ist', placeholder: 'Wer hat wem was zugesagt?', words: ['auftrag', 'versprechen', 'schuld', 'handel', 'pakt'], weight: 5,
    status: { open: 'offen', yes: 'gehalten', no: 'gebrochen' },
  },
  { id: 'attitude', group: 'people', label: 'Haltung', hint: 'Wie jemand jetzt zur Gruppe steht', placeholder: 'Wer steht jetzt wie zur Gruppe?', words: ['ruf', 'einstellung', 'freund', 'feind'], weight: 2 },
  { id: 'bond', group: 'people', label: 'Beziehung', hint: 'Eine Verbindung beginnt oder endet', placeholder: 'Wer ist jetzt wie mit wem verbunden?', words: ['verbindung', 'buendnis', 'bund'], weight: 3 },
  { id: 'loot', group: 'party', label: 'Beute', hint: 'Was die Gruppe bekommen hat', placeholder: 'Was hat die Gruppe bekommen?', words: ['gold', 'schatz', 'fund'], weight: 2 },
  { id: 'trade', group: 'party', label: 'Handel', hint: 'Gekauft oder verkauft', placeholder: 'Was wurde gekauft oder verkauft?', words: ['kauf', 'verkauf', 'laden', 'einkauf'], weight: 1 },
  { id: 'condition', group: 'party', label: 'Zustand', hint: 'Jemand ist vergiftet, verflucht, verletzt …', placeholder: 'Wer ist jetzt in welchem Zustand?', words: ['gift', 'fluch', 'krank', 'verletzt'], weight: 2 },
  { id: 'milestone', group: 'party', label: 'Meilenstein', hint: 'Ein Aufstieg oder ein großer Schritt', placeholder: 'Was wurde erreicht?', words: ['stufe', 'aufstieg', 'level'], weight: 4 },
  { id: 'wish', group: 'party', label: 'Wunsch', hint: 'Was sich jemand am Tisch wünscht', placeholder: 'Wer wünscht sich was?', words: ['ziel', 'spielerwunsch'], weight: 4 },
  { id: 'transformation', group: 'party', label: 'Verwandlung', hint: 'Jemand ist nicht mehr, was er war', placeholder: 'Wer hat sich wie verwandelt?', words: ['verwandelt', 'gestalt'], weight: 4 },
  { id: 'companion', group: 'party', label: 'Begleiter', hint: 'Ein Tier oder Wesen kommt dazu oder geht', placeholder: 'Wer kommt dazu oder geht?', words: ['tier', 'gefaehrte', 'gefolge'], weight: 3 },
  { id: 'clue', group: 'secrets', label: 'Hinweis', hint: 'Die Gruppe hat eine Spur gefunden', placeholder: 'Welche Spur hat die Gruppe gefunden?', words: ['spur', 'indiz'], weight: 4 },
  { id: 'reveal', group: 'secrets', label: 'Enthüllung', hint: 'Ein Geheimnis ist heraus', placeholder: 'Welches Geheimnis ist heraus?', words: ['geheimnis', 'aufgedeckt', 'enthuellt'], weight: 5 },
  { id: 'knowledge', group: 'secrets', label: 'Wissen', hint: 'Jemand erfährt etwas', placeholder: 'Wer erfährt was?', words: ['erfaehrt', 'erfahren', 'weiss'], weight: 3 },
  { id: 'writing', group: 'secrets', label: 'Schriftstück', hint: 'Ein Brief oder Aushang im Wortlaut', placeholder: 'Was steht geschrieben?', words: ['brief', 'aushang', 'zettel', 'nachricht'], weight: 3 },
  { id: 'guess', group: 'secrets', label: 'Vermutung', hint: 'Was die Spieler glauben', placeholder: 'Was vermuten die Spieler?', words: ['theorie', 'verdacht', 'glauben'], weight: 2 },
];

const BY_ID = new Map<string, MarkDef>(MARKS.map((m) => [m.id, m]));

export const isLogMark = (v: unknown): v is LogMark => typeof v === 'string' && BY_ID.has(v);
export const markDef = (mark: LogMark): MarkDef => BY_ID.get(mark) as MarkDef;
export const markLabel = (mark: LogMark | null): string => (mark === null ? 'Notiz' : markDef(mark).label);
export const markHasStatus = (mark: LogMark | null): boolean => mark !== null && markDef(mark).status !== undefined;

/** „offen“, „gehalten“, „stimmt“ … – leer, wenn die Art keinen Stand kennt. */
export function statusLabel(mark: LogMark | null, status: LogStatus | null): string {
  if (mark === null || status === null) return '';
  return markDef(mark).status?.[status] ?? '';
}

const isStatus = (v: unknown): v is LogStatus => v === 'open' || v === 'yes' || v === 'no';
/** Stand, wie er zur Art passt: ohne Stand null, sonst der gespeicherte oder „offen“. */
export function statusFor(mark: LogMark | null, status: unknown): LogStatus | null {
  if (!markHasStatus(mark)) return null;
  return isStatus(status) ? status : 'open';
}

/** Schreibweise fürs Suchen: klein, ohne Akzente, Umlaute als ae/oe/ue – so findet „geruecht“ und „gerücht“ dasselbe. */
function fold(s: string): string {
  return normalize(s.toLocaleLowerCase('de').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue'));
}

/**
 * Arten zur Eingabe nach „/“: zuerst, was mit der Eingabe beginnt (Name oder Stichwort), dann, was sie enthält.
 * Ohne Eingabe alle in ihrer Reihenfolge.
 */
export function matchMarks(query: string, limit = 9): MarkDef[] {
  const q = fold(query.trim());
  if (q === '') return MARKS.slice(0, limit);
  const starts: MarkDef[] = [];
  const contains: MarkDef[] = [];
  for (const m of MARKS) {
    const names = [fold(m.label), ...m.words];
    if (names.some((n) => n.startsWith(q) || n.split(' ').some((w) => w.startsWith(q)))) starts.push(m);
    else if (names.some((n) => n.includes(q))) contains.push(m);
  }
  return [...starts, ...contains].slice(0, limit);
}

/** Die eine Art, die ein Kürzel meint: der genaue Name oder ein genaues Stichwort, sonst der einzige Treffer. */
export function markForWord(word: string): LogMark | null {
  const q = fold(word.trim());
  if (q === '') return null;
  const exact = MARKS.filter((m) => fold(m.label) === q);
  if (exact.length === 1) return (exact[0] as MarkDef).id;
  const byWord = MARKS.filter((m) => m.words.includes(q));
  if (byWord.length === 1) return (byWord[0] as MarkDef).id;
  const all = matchMarks(q, MARKS.length);
  return all.length === 1 ? (all[0] as MarkDef).id : null;
}

/** Feste Regeln (keine KI): Wörter, die auf eine Art deuten. Geprüft wird der Satz in klein, mit ae/oe/ue. */
const RULES: readonly [LogMark, RegExp][] = [
  ['fate', /\b(stirbt|starb|gestorben|tot|getoetet|ermordet|gefallen|verschollen|spurlos)\b/],
  ['fight', /\b(kampf|kaempft|kaempfen|greift an|greifen an|angriff|ueberfall|besiegt|besiegen)\b/],
  ['promise', /\b(verspricht|versprechen|versprach|schwoert|schwor|abmachung|vereinbart|auftrag|beauftragt|schuldet|sagt zu)\b/],
  ['discovery', /\b(entdeckt|entdecken|stoesst auf|stossen auf|findet|finden|gefunden)\b/],
  ['rumor', /\b(geruecht|angeblich|man sagt|munkelt|heisst es|erzaehlt man)\b/],
  ['meeting', /\b(trifft|treffen auf|begegnet|begegnen|lernt .{1,40} kennen|lernen .{1,40} kennen|stellt sich vor)\b/],
  ['decision', /\b(entscheidet|entscheiden|beschliesst|beschliessen|beschlossen|entschieden)\b/],
  ['whereabouts', /\b(reist nach|zieht nach|geht nach|flieht nach|ist jetzt in|bleibt in|kehrt zurueck)\b/],
  ['loot', /\b(beute|erbeutet|goldstuecke|goldmuenzen|schatz|gm)\b/],
  ['trade', /\b(kauft|kaufen|verkauft|verkaufen|feilscht|bezahlt)\b/],
  ['knowledge', /\b(erfaehrt|erfahren|weiss nun|wissen nun)\b/],
  ['milestone', /\b(stufe \d+|steigt auf|steigen auf|aufstieg)\b/],
  ['writing', /\b(brief|aushang|steht geschrieben|zettel|inschrift)\b/],
  ['condition', /\b(vergiftet|verflucht|erkrankt|verletzt|erschoepft|bewusstlos|gelaehmt)\b/],
  ['attitude', /\b(freundlich|feindlich|feindselig|misstraut|misstrauisch|vertraut|veraergert|dankbar)\b/],
  ['companion', /\b(schliesst sich .{0,20}an|verlaesst die gruppe|begleitet die gruppe)\b/],
  ['transformation', /\b(verwandelt|verwandeln)\b/],
  ['wish', /\b(wuenscht sich|wuenschen sich)\b/],
  ['rest', /\b(rast|rasten|rastet|lagert|lagern|uebernachtet|uebernachten|schlagen .{0,20}lager auf)\b/],
  ['reveal', /\b(enthuellt|stellt sich heraus|in wahrheit|gibt zu|gesteht)\b/],
  ['clue', /\b(spur|hinweis auf|deutet auf)\b/],
];

const QUOTE = /^\s*[„“"»]|\b(sagt|sagte|ruft|rief|fluestert|fluesterte)\s*:/;
const DOUBT = /\b(nicht|nie|niemals|kein|keine|keinen|keinem|keiner|falls|wenn|wuerde|koennte|vielleicht)\b/;

/**
 * Vorschläge beim Tippen: als welche Art sich die Zeile festhalten ließe. Nur Hinweise – wer sie nicht nimmt,
 * schreibt eine Notiz. Fragen, Verneinungen und Annahmen schlagen nichts vor (außer einem wörtlichen Zitat).
 */
export function suggestMarks(text: string, limit = 3): LogMark[] {
  const t = fold(text);
  if (t.trim().length < 4) return [];
  const out: LogMark[] = [];
  if (QUOTE.test(t)) out.push('quote');
  if (!/\?[\s"“”»]*$/.test(t) && !DOUBT.test(t)) for (const [mark, rule] of RULES) if (out.length < limit && rule.test(t)) out.push(mark);
  return out.slice(0, limit);
}
