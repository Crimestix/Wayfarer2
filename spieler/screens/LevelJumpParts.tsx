/**
 * Mehrere Stufen auf einmal (Vertrag docs/charakterbau.md, „Mehrere Stufen auf einmal“): Bausteine, die Neubau
 * (Build.tsx, Schritt Klasse) und Aufstieg (LevelUp.tsx) teilen – Stufen-Auswahl mit Verteilung auf Klassen und die
 * Liste der Trefferpunkte mit „Alle würfeln“. Rechnet nicht selbst (domain/levelJump), jede Handlung ist genau eine
 * Änderung (`onWrite`; der Aufrufer legt withHpFollow darüber).
 *
 * Bewegung nach F0: Würfel rollen etwa 400 ms (Schritte von 70 ms), bei „Alle würfeln“ alle Zeilen gleichzeitig, das
 * Ergebnis mit `.anim-pop`; neue Zeilen `.anim-in`, „Klasse hinzufügen“ klappt mit `.anim-fold` auf. Bei „weniger
 * Bewegung“ steht das Ergebnis sofort da.
 */
import '../levelup.css';
import { ChevronDown, ChevronRight, Dices, Minus, Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildView } from '../../src/domain/build';
import { deriveCharacter } from '../../src/domain/character';
import type { CharEntries } from '../../src/domain/charDoc';
import { entriesUpTo, levelUpClassOptions, rollHitDie } from '../../src/domain/levelUp';
import { addClassAlloc, allocRows, fixedHp, jumpAlloc, jumpRolls, keepRolls, levelJumpChanges, setAllocCount, setJumpTotal, type HpRow, type JumpRolls, type LevelRange } from '../../src/domain/levelJump';
import type { RulesLookup } from '../../src/domain/rulesPackage';
import type { CharChanges } from '../../src/domain/sheet';
import { SheetInput } from '../../src/sheet/SheetInput';
import { reducedMotion } from './BuildParts';

/** Würfeln: so lange wechseln die Zahlen, in diesen Schritten (Vertrag F0: etwa 400 ms, 60–80 ms). */
const ROLL_TICKS = 6;
const ROLL_TICK_MS = 70;

// ---------------------------------------------------------------- Stufen und Klassen

/**
 * Würfe, die beim Senken der Stufe aus der Figur gingen, je Figur gemerkt (solange die App offen ist, auch über
 * Schrittwechsel): beim Wiedererhöhen kommen sie zurück (levelJump.keepRolls).
 */
const keptRolls = new Map<string, JumpRolls>();

/**
 * „Stufe 3 → [7 ▾]“ (Aufstieg) bzw. „Stufe [7 ▾]“ (Neubau), darunter je Klasse „Kämpfer 3 → 5 [– +]“ und
 * „+ Klasse hinzufügen“. Bietet die Stufen bis `range.max` (20) an – der Spieler stellt sie selbst ein, wie bei D&D Beyond.
 */
export function JumpEditor({
  lookup,
  e,
  range,
  mode,
  keepKey,
  onWrite,
  onLink,
}: {
  lookup: RulesLookup;
  e: CharEntries;
  range: LevelRange;
  mode: 'build' | 'levelup';
  /** Figur (für die gemerkten Würfe). */
  keepKey: string;
  onWrite: (changes: CharChanges) => void;
  onLink: (id: string) => void;
}) {
  const { base, max } = range;
  const room = Math.max(0, max - base);
  const levels = buildView(e).levels;
  const total = levels.length;
  const alloc = useMemo(() => jumpAlloc(e, base), [e, base]);
  const rows = useMemo(() => allocRows(lookup, e, base), [lookup, e, base]);
  const main = levels[base - 1]?.cls ?? levels[0]?.cls ?? '';
  const write = (next: ReturnType<typeof jumpAlloc>) => {
    const kept = keepRolls(keptRolls.get(keepKey) ?? {}, jumpRolls(e, base));
    keptRolls.set(keepKey, kept);
    const ch = levelJumpChanges(e, base, next, max, kept);
    if (Object.keys(ch).length) onWrite(ch);
  };
  // Im Aufstieg steht auch `base` zur Wahl („keine neue“), damit die Auswahl immer den echten Stand zeigt.
  const options: number[] = [];
  for (let n = mode === 'build' ? 1 : base; n <= max; n++) options.push(n);
  const value = Math.min(max, Math.max(total, options[0] ?? total));
  const showRows = mode === 'levelup' || rows.length > 1;
  return (
    <div className="lj">
      <label className="lj-level">
        <span className="lj-level-label">{mode === 'levelup' ? `Stufe ${base} →` : 'Stufe'}</span>
        <select value={value} onChange={(ev) => write(setJumpTotal(alloc, main, Number(ev.target.value) - base, room))} aria-label="Charakterstufe">
          {options.map((n) => (
            <option key={n} value={n}>
              {mode === 'levelup' && n === base ? `${n} (keine neue)` : n}
            </option>
          ))}
        </select>
      </label>

      {showRows && (
        <ul className="lj-rows">
          {rows.map((r) => {
            const count = r.to - r.from;
            return (
              <li key={r.cls} className="lj-row anim-in">
                <div className="lj-row-main">
                  <button type="button" className="rt-link lj-row-title" onClick={() => onLink(r.cls)}>
                    {r.title}
                  </button>
                  <span className="lj-row-sub">
                    {mode === 'levelup' && r.from > 0 && r.from !== r.to ? `Stufe ${r.from} → ${r.to}` : `Stufe ${r.to}`}
                    {r.newClass ? ' · neue Klasse' : ''}
                    {r.hitDie > 0 ? ` · W${r.hitDie}` : ''}
                  </span>
                </div>
                <div className="lj-stepper" role="group" aria-label={`Stufen ${r.title}`}>
                  <button type="button" aria-label={`${r.title} eine Stufe weniger`} disabled={count <= 0} onClick={() => write(setAllocCount(alloc, r.cls, count - 1, room))}>
                    <Minus size={16} aria-hidden />
                  </button>
                  <span key={r.to} className="lj-count anim-pop" aria-live="polite">
                    {r.to}
                  </span>
                  <button type="button" aria-label={`${r.title} eine Stufe mehr`} disabled={total >= max} onClick={() => write(setAllocCount(alloc, r.cls, count + 1, room))}>
                    <Plus size={16} aria-hidden />
                  </button>
                </div>
                {(r.gains.length > 0 || r.hints.length > 0) && (
                  <div className="lj-row-more">
                    {r.gains.length > 0 && <p className="lu-gains">Gibt bei Klassenkombination: {r.gains.join(' · ')}</p>}
                    {r.hints.map((h) => (
                      <p key={h} className="lu-hint">
                        {h}
                      </p>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {room > 0 && <AddClass lookup={lookup} e={e} base={base} have={rows.map((r) => r.cls)} onPick={(cls) => write(addClassAlloc(alloc, cls, room))} onLink={onLink} />}
    </div>
  );
}

/** „+ Klasse hinzufügen“: Liste der übrigen Klassen mit Suche, Voraussetzungen und „gibt“ als Hinweis (nie gesperrt). */
function AddClass({ lookup, e, base, have, onPick, onLink }: { lookup: RulesLookup; e: CharEntries; base: number; have: string[]; onPick: (cls: string) => void; onLink: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const before = useMemo(() => deriveCharacter(lookup, entriesUpTo(e, base)), [lookup, e, base]);
  const all = useMemo(() => (open ? levelUpClassOptions(lookup, before, query).filter((o) => o.group !== 'mine' && !have.includes(o.page)) : []), [open, lookup, before, query, have]);
  return (
    <div className="lj-add">
      <button type="button" className="lu-more-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
        Klasse hinzufügen
      </button>
      <div className="anim-fold" data-open={open || undefined}>
        <div>
          <p className="bw-summary lu-mc-note">Klassenkombination: Du bekommst nur einen Teil der Übungen der neuen Klasse. Voraussetzungen stehen als Hinweis dabei – nichts ist gesperrt.</p>
          <label className="bw-search">
            <Search size={16} aria-hidden />
            <input type="search" placeholder="Klasse suchen" value={query} onChange={(ev) => setQuery(ev.target.value)} aria-label="Klasse suchen" />
          </label>
          {open && all.length === 0 && <p className="quiet bw-empty">{query ? 'Keine Klasse gefunden.' : 'Das Regelwerk hat keine weitere Klasse.'}</p>}
          <ul className="lu-list">
            {all.map((o) => (
              <li key={o.page} className="lu-class">
                <button
                  type="button"
                  className="bw-row lu-class-row"
                  onClick={() => {
                    onPick(o.page);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  <span className="bw-row-main">
                    <span className="bw-row-title">{o.title}</span>
                    <span className="bw-row-sub">
                      neue Klasse{o.hitDie > 0 ? ` · Trefferwürfel W${o.hitDie}` : ''}
                    </span>
                  </span>
                  <Plus size={18} aria-hidden />
                </button>
                {(o.gains.length > 0 || o.hints.length > 0) && (
                  <div className="lu-class-more">
                    {o.gains.length > 0 && <p className="lu-gains">Gibt bei Klassenkombination: {o.gains.join(' · ')}</p>}
                    {o.hints.map((h) => (
                      <p key={h} className="lu-hint">
                        {h}
                      </p>
                    ))}
                  </div>
                )}
                <button type="button" className="rt-link lu-look" onClick={() => onLink(o.page)}>
                  Ansehen
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Trefferpunkte

/** Würfel mehrerer Zeilen: rollen gleichzeitig etwa 400 ms; das Ergebnis gilt sofort, nur die Anzeige rollt. */
function useRolling(): { faces: Record<number, number>; roll: (rows: readonly { level: number; die: number }[]) => void } {
  const [faces, setFaces] = useState<Record<number, number>>({});
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearInterval(timer.current), []);
  const roll = (rows: readonly { level: number; die: number }[]) => {
    if (reducedMotion() || !rows.length) return;
    window.clearInterval(timer.current);
    const tick = () => setFaces(Object.fromEntries(rows.map((r) => [r.level, rollHitDie(r.die, Math.random)])));
    tick();
    let n = 1;
    timer.current = window.setInterval(() => {
      n += 1;
      if (n >= ROLL_TICKS) {
        window.clearInterval(timer.current);
        setFaces({});
        return;
      }
      tick();
    }, ROLL_TICK_MS);
  };
  return { faces, roll };
}

const signedPart = (n: number): string => (n >= 0 ? `+ ${n}` : `− ${-n}`);

/**
 * Liste „Trefferpunkte“: je Stufe „Stufe 4 · Kämpfer 4 · W10“, Ergebnis „7 + 2 = 9“, Würfel und „Echter Wurf“; oben
 * „Alle würfeln (n)“ für die fehlenden. `onRoll` bekommt die Stufen (der Aufrufer würfelt mit hpRollAllChanges bzw.
 * schreibt mit hpRollChanges), `onSet` einen eingetippten Wurf (null = leeren).
 */
/**
 * TP-Höchstwert insgesamt (Wunsch 17. 12. 2026, wie „Trefferpunkte überschreiben“ bei D&D Beyond): statt der
 * Einzelwürfe eine Zahl für die jetzige Stufe. `total` = der geltende (Ableitung `hp.total`), `level` = jetzige
 * Charakterstufe, `current` = jetzige TP-Höchstzahl (Vorschlag beim Öffnen), `onTotal(null)` = zurück zu den Würfen.
 */
export interface HpTotalProps {
  total: { max: number; upTo: number } | null;
  level: number;
  current: number;
  onTotal: (max: number | null) => void;
}

/** „Fester Wert: 4“ – die Zahl nur, wenn sie für alle offenen Stufen dieselbe ist. */
const fixedLabel = (rows: readonly HpRow[]): string => {
  const values = new Set(rows.map((r) => fixedHp(r.die)));
  return values.size === 1 ? `Fester Wert: ${[...values][0]}` : 'Feste Werte';
};

export function HpList({ rows, onRoll, onFixed, onSet, title = 'Trefferpunkte', total, extra = [] }: { rows: readonly HpRow[]; onRoll: (levels: number[]) => void; /** Den festen Wert für diese Stufen eintragen. */ onFixed: (levels: number[]) => void; /** Was der Höchstwert je Stufe sonst noch wächst („Dazu +2 TP je Stufe durch Zäh.“). */ extra?: readonly string[]; onSet: (level: number, roll: number | null) => void; title?: string; total?: HpTotalProps }) {
  const { faces, roll } = useRolling();
  // Bildschirmleser: nur eine Ansage mit den Ergebnissen, nie die rollenden Zahlen.
  const [said, setSaid] = useState<number[]>([]);
  const [asking, setAsking] = useState(false);
  // Stufen im eingetragenen Höchstwert brauchen keinen Wurf und stehen nicht in der Liste.
  const shown = rows.filter((r) => !r.covered);
  const missing = shown.filter((r) => r.roll === null && r.die > 0);
  const rollRows = (list: readonly HpRow[]) => {
    onRoll(list.map((r) => r.level));
    setSaid(list.map((r) => r.level));
    roll(list.map((r) => ({ level: r.level, die: r.die })));
  };
  const rolling = Object.keys(faces).length > 0;
  const announce = rolling
    ? ''
    : shown
        .filter((r) => said.includes(r.level) && r.roll !== null && r.base !== null)
        .map((r) => `Stufe ${r.level}: ${r.roll} ${signedPart(r.con)} = ${r.base}`)
        .join('; ');
  if (!rows.length) return null;
  // Der Kasten „insgesamt“ steht da, wenn ein Wert Stufen dieser Liste abdeckt oder der Spieler ihn öffnet.
  const covers = total?.total !== null && total !== undefined && rows.some((r) => r.covered);
  const box = total && (covers || asking);
  return (
    <section className="lj-hp">
      <div className="lj-hp-head">
        <h3 className="bw-h">{title}</h3>
        {missing.length > 0 && (
          <div className="lj-hp-ways">
            <button type="button" className="main-btn lj-roll-all" onClick={() => rollRows(missing)}>
              <Dices size={18} aria-hidden />
              {missing.length === 1 ? 'Würfeln' : `Alle würfeln (${missing.length})`}
            </button>
            <button type="button" className="main-btn lj-roll-all" onClick={() => onFixed(missing.map((r) => r.level))}>
              {fixedLabel(missing)}
            </button>
          </div>
        )}
      </div>
      <p className="bw-summary">Je Stufe der Trefferwürfel der Klasse plus Konstitutionsmodifikator, mindestens 1. Würfle hier, trage deinen echten Wurf ein oder nimm den festen Wert.</p>
      {extra.map((x) => (
        <p key={x} className="bw-line">
          {x}
        </p>
      ))}
      {total && !box && (
        <button type="button" className="text-btn lj-total-open" onClick={() => setAsking(true)}>
          Würfe nicht mehr bekannt? TP-Höchstwert insgesamt eintragen
        </button>
      )}
      {total && box && <HpTotalBox {...total} covers={covers} onClose={() => setAsking(false)} />}
      <p className="lj-sr" role="status">
        {announce}
      </p>
      {shown.length > 0 && (
        <ul className="lj-hp-list">
          {shown.map((r) => (
            <HpLine key={r.level} r={r} face={faces[r.level] ?? null} onRoll={() => rollRows([r])} onSet={(v) => onSet(r.level, v)} />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * „TP-Höchstwert insgesamt auf Stufe 9: [74]“ – das Feld gilt immer für die jetzige Stufe (eine Zahl ersetzt die Würfe
 * bis dorthin); ein früher eingetragener Wert einer niedrigeren Stufe steht nur als Hinweis darunter. Gespeichert beim
 * Verlassen oder mit Enter. „Zurück zu den Einzelwürfen“ nur, wenn der Wert Stufen dieser Liste abdeckt, und erst nach
 * Rückfrage (die Zahl ist danach weg, die Würfe bleiben); sonst schließt der Knopf nur.
 */
function HpTotalBox({ total, level, current, onTotal, onClose, covers }: HpTotalProps & { covers: boolean; onClose: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const here = total !== null && total.upTo === level;
  const value = here ? String(total.max) : '';
  return (
    <div className="lj-total anim-fold">
      <label className="lj-total-row">
        <span className="lj-total-label">TP-Höchstwert insgesamt auf Stufe {level}</span>
        <SheetInput
          className="lj-real lj-total-input"
          value={value}
          label={`TP-Höchstwert insgesamt auf Stufe ${level}`}
          placeholder={current > 0 ? String(current) : 'Zahl'}
          inputMode="numeric"
          autoFocus={!here}
          accept={(raw) => /^\s*\d{1,4}\s*$/.test(raw) && Number(raw) >= 1}
          onCommit={(raw) => onTotal(Number(raw.trim()))}
        />
      </label>
      <p className="quiet">
        {total && !here
          ? `Eingetragen ist ${total.max} für Stufe ${total.upTo}; die Stufen danach kommen mit ihrem Wurf dazu (jetzt ${current}). Eine Zahl hier gilt für Stufe ${level} und ersetzt auch die Würfe danach.`
          : 'Deine höchsten TP, wie sie auf deinem bisherigen Bogen stehen – ersetzt die Würfe bis hierher. Spätere Stufen kommen mit Wurf dazu, eine höhere Konstitution zählt nach „Fertig“ wie gewohnt.'}
      </p>
      {total && covers ? (
        confirm ? (
          <p className="lj-total-confirm">
            <span>Die eingetragenen {total.max} TP (Stufe {total.upTo}) entfernen? Es gelten wieder die Einzelwürfe.</span>
            <button
              type="button"
              className="text-btn danger"
              onClick={() => {
                onTotal(null);
                setConfirm(false);
                onClose();
              }}
            >
              Entfernen
            </button>
            <button type="button" className="text-btn" onClick={() => setConfirm(false)}>
              Behalten
            </button>
          </p>
        ) : (
          <button type="button" className="text-btn" onClick={() => setConfirm(true)}>
            Zurück zu den Einzelwürfen
          </button>
        )
      ) : (
        <button type="button" className="text-btn" onClick={onClose}>
          Doch einzeln würfeln
        </button>
      )}
    </div>
  );
}

function HpLine({ r, face, onRoll, onSet }: { r: HpRow; face: number | null; onRoll: () => void; onSet: (v: number | null) => void }) {
  const rolling = face !== null;
  const [raw, setRaw] = useState(r.roll === null ? '' : String(r.roll));
  useEffect(() => {
    if (!rolling) setRaw(r.roll === null ? '' : String(r.roll));
  }, [r.roll, rolling]);
  return (
    <li className={`lj-hp-row${r.roll === null ? ' lj-hp-open' : ''}`}>
      <div className="lj-hp-main">
        <span className="lj-hp-level">Stufe {r.level}</span>
        <span className="lj-hp-sub">
          {r.title} {r.classLevel} · W{r.die || '?'}
        </span>
        {r.hint && <span className="lu-hint">{r.hint}</span>}
      </div>
      <span className="lj-hp-sum">
        {rolling ? (
          <span className="lj-hp-face" aria-hidden>
            {face}
          </span>
        ) : r.roll !== null && r.base !== null ? (
          <span key={`${r.roll}`} className="anim-pop">
            {r.roll} {signedPart(r.con)} = <strong>{r.base}</strong>
          </span>
        ) : (
          <span className="lj-hp-missing">
            <span className="bw-bang" aria-label="Wurf fehlt">
              !
            </span>
            {r.die > 0 && (
              <button type="button" className="lj-fix" aria-label={`Stufe ${r.level}: festen Wert ${fixedHp(r.die)} nehmen`} onClick={() => onSet(fixedHp(r.die))}>
                fest {fixedHp(r.die)}
              </button>
            )}
          </span>
        )}
      </span>
      <button type="button" className="lj-die" disabled={r.die <= 0 || rolling} onClick={onRoll} aria-label={r.roll === null ? `Stufe ${r.level} würfeln (1W${r.die})` : `Stufe ${r.level} neu würfeln`} title={r.roll === null ? 'Würfeln' : 'Neu würfeln'}>
        <Dices size={18} aria-hidden />
      </button>
      <input
        className="lj-real"
        type="text"
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        aria-label={`Echter Wurf Stufe ${r.level}`}
        placeholder={`1–${r.die || '?'}`}
        value={rolling ? '' : raw}
        disabled={rolling}
        onChange={(ev) => {
          const v = ev.target.value.replace(/[^0-9]/g, '').slice(0, 3);
          setRaw(v);
          onSet(v === '' ? null : Number(v));
        }}
      />
    </li>
  );
}
