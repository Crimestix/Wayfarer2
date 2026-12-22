/**
 * Zauberwahl als Baustein für Bau (Schritt „Zauber“), Aufstieg (Schritt „Zauber“) und Bogen (Fenster „spellbook“):
 * je Gruppe (Zauberklasse, andere Quelle) Kopf mit Zauberattribut/Angriff/SG, Zähler „2/3 gewählt“, Suche, Filter nach
 * Grad (vorgegeben: nur erreichbare Grade, der Rest unter „Höhere Grade zeigen“), Liste mit Häkchen; jede Zeile klappt
 * mit dem Regeltext auf. Schon Vorhandenes ist ruhig mit Grund nicht wählbar, zu viele sind nur ein Hinweis. Rechnet
 * nicht selbst (domain/spellPick), meldet Änderungen über `onChange`.
 *
 * Bewegung nach Vertrag F0: Zähler `.anim-pop` und kurz gold beim Vollwerden, Häkchen `.anim-pop`, Aufklappen
 * `.anim-fold` (die Klassen stehen in spieler/styles.css; in Weltwerk ohne Bewegung).
 *
 * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber“, 4 und 6; Feinschliff UB3). Besitzer: UI-B.
 */
import './SpellPicker.css';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { normalize } from '../domain/search';
import { ABILITIES, type CharChanges } from '../domain/sheet';
import { quotaFull, quotaText, spellOptionMatches, spellToggleChanges, type SpellGroup, type SpellOption, type SpellQuota } from '../domain/spellPick';

export interface SpellPickerProps {
  /** domain/spellPick: spellGroups(deriveCharacter(rules, e), rules). */
  groups: readonly SpellGroup[];
  /** Nur diese Gruppe zeigen (Aufstieg: die Klasse der neuen Stufe); fehlt = alle. */
  only?: string;
  onChange: (changes: CharChanges) => void;
  /** Regeltext eines Zaubers öffnen (Vorschau); fehlt = kein „Ansehen“. */
  onLink?: (page: string) => void;
  /** Regeltext eines Zaubers zum Aufklappen in der Zeile (vom Gastgeber gezeichnet); fehlt = nur „Ansehen“. */
  text?: (page: string) => ReactNode;
  readOnly?: boolean;
}

const gradeLabel = (n: number): string => (n === 0 ? 'Zaubertrick' : `${n}. Grad`);
const gradeChip = (n: number): string => (n === 0 ? 'Zaubertricks' : `${n}.`);
const signedNum = (n: number): string => (n >= 0 ? `+${n}` : `−${-n}`);

function quotaTitle(q: SpellQuota): string {
  if (q.kind === 'cantrips') return 'Zaubertricks';
  if (q.kind === 'book') return 'Zauberbuch';
  return q.mode === 'prepared' ? 'Vorbereitete Zauber' : 'Bekannte Zauber';
}

/** Zeigt beim ersten Zeichnen nichts; jede spätere Änderung von `value` gibt einen neuen Schlüssel (neu einhängen = neu abspielen). */
function useChangeKey(value: unknown): number {
  const [n, setN] = useState(0);
  const last = useRef(value);
  useEffect(() => {
    if (Object.is(last.current, value)) return;
    last.current = value;
    setN((x) => x + 1);
  }, [value]);
  return n;
}

/**
 * Zähler „2/3 gewählt“: springt bei jeder Änderung kurz (`.anim-pop`) und leuchtet einmal kurz gold, wenn er voll wird.
 * Auch für die Wahlen im Bauassistenten (spieler/screens/BuildParts).
 */
export function PulseCount({ text, full, className }: { text: string; full: boolean; className?: string }) {
  const pop = useChangeKey(text);
  const fill = useChangeKey(full);
  const glow = full && fill > 0;
  return (
    <span key={pop} className={`sp-pick-count${pop ? ' anim-pop' : ''}${full ? ' sp-pick-count-full' : ''}${className ? ` ${className}` : ''}`}>
      {text}
      {glow && (
        <span key={fill} className="sp-pick-glow" aria-hidden>
          {text}
        </span>
      )}
    </span>
  );
}

export function SpellPicker({ groups, only, onChange, onLink, text, readOnly }: SpellPickerProps) {
  const shown = only ? groups.filter((g) => g.key === only || g.classPage === only || g.key.startsWith(`${only}|`)) : groups;
  if (!shown.length) return <p className="sp-pick-empty">Hier gibt es keine Zauber zu wählen.</p>;
  return (
    <div className="sp-pick">
      {shown.map((g) => (
        <GroupView key={g.key} g={g} onChange={onChange} onLink={onLink} text={text} readOnly={readOnly ?? false} />
      ))}
    </div>
  );
}

function GroupView({
  g,
  onChange,
  onLink,
  text,
  readOnly,
}: {
  g: SpellGroup;
  onChange: (ch: CharChanges) => void;
  onLink: ((page: string) => void) | undefined;
  text: ((page: string) => ReactNode) | undefined;
  readOnly: boolean;
}) {
  const [query, setQuery] = useState('');
  const [grade, setGrade] = useState<number | 'all'>('all');
  const [higher, setHigher] = useState(false);
  // Zauberbuch vor den vorbereiteten Zaubern: erst ins Buch, dann daraus vorbereiten.
  const quotas = [g.cantrips, g.book, g.spells].filter((q): q is SpellQuota => q !== null);
  const all = quotas.flatMap((q) => q.options);
  const hasHigher = all.some((o) => !o.reachable);
  const grades = [...new Set(all.filter((o) => higher || o.reachable).map((o) => o.level))].sort((a, b) => a - b);
  const curGrade = grade !== 'all' && grades.includes(grade) ? grade : 'all';
  const q = normalize(query.trim());
  const visible = (o: SpellOption): boolean => (higher || o.reachable || o.picked) && (curGrade === 'all' || o.level === curGrade) && (q === '' || spellOptionMatches(o, q));
  const ability = g.ability ? (ABILITIES.find((a) => a.key === g.ability)?.label ?? g.ability) : null;
  const facts = [
    ability,
    g.attack !== null ? `Angriff ${signedNum(g.attack)}` : null,
    g.dc !== null ? `SG ${g.dc}` : null,
    g.maxGrade !== null && g.maxGrade > 0 ? `bis ${g.maxGrade}. Grad` : null,
  ].filter((x): x is string => x !== null);
  const many = all.length > 8;

  return (
    <section className="sp-pick-group anim-in" aria-label={g.title}>
      <header className="sp-pick-head">
        <h3>{g.title}</h3>
        {facts.length > 0 && <span className="sp-pick-facts">{facts.join(' · ')}</span>}
      </header>

      {g.always.length > 0 && (
        <div className="sp-pick-always">
          <span className="sp-pick-sub">Immer vorbereitet</span>
          <ul>
            {g.always.map((a) => (
              <li key={a.page}>
                {onLink ? (
                  <button type="button" className="sp-pick-link" onClick={() => onLink(a.page)}>
                    {a.title}
                  </button>
                ) : (
                  <span>{a.title}</span>
                )}
                <span className="sp-pick-dim">
                  {gradeLabel(a.level)} · {a.source}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {many && (
        <div className="sp-pick-tools">
          <label className="sp-pick-search">
            <Search size={15} aria-hidden />
            <input
              type="search"
              value={query}
              placeholder="Zauber suchen"
              aria-label={`Zauber suchen (${g.title})`}
              onChange={(ev) => setQuery(ev.target.value)}
              autoComplete="off"
              enterKeyHint="search"
            />
          </label>
          {grades.length > 1 && (
            <div className="sp-pick-chips" role="radiogroup" aria-label="Grad">
              <button type="button" role="radio" aria-checked={curGrade === 'all'} className={curGrade === 'all' ? 'sp-pick-chip sp-pick-on' : 'sp-pick-chip'} onClick={() => setGrade('all')}>
                Alle
              </button>
              {grades.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={curGrade === n} className={curGrade === n ? 'sp-pick-chip sp-pick-on' : 'sp-pick-chip'} onClick={() => setGrade(n)}>
                  {gradeChip(n)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {quotas.map((quota) => (
        <QuotaView key={quota.kind} quota={quota} visible={visible} onChange={onChange} onLink={onLink} text={text} readOnly={readOnly} />
      ))}

      {hasHigher && (
        <button type="button" className="sp-pick-more" aria-expanded={higher} onClick={() => setHigher(!higher)}>
          {higher ? 'Nur erreichbare Grade zeigen' : 'Höhere Grade zeigen'}
        </button>
      )}

      {g.hints.length > 0 && (
        <ul className="sp-pick-hints">
          {g.hints.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function QuotaView({
  quota,
  visible,
  onChange,
  onLink,
  text,
  readOnly,
}: {
  quota: SpellQuota;
  visible: (o: SpellOption) => boolean;
  onChange: (ch: CharChanges) => void;
  onLink: ((page: string) => void) | undefined;
  text: ((page: string) => ReactNode) | undefined;
  readOnly: boolean;
}) {
  const rows = quota.options.filter(visible);
  const hidden = quota.options.length - rows.length;
  const full = quotaFull(quota);
  return (
    <div className="sp-pick-quota">
      <div className="sp-pick-quota-head">
        <span className="sp-pick-sub">{quotaTitle(quota)}</span>
        <PulseCount text={quotaText(quota)} full={full} className={quota.picked > quota.total ? 'sp-pick-over' : ''} />
      </div>
      {quota.kind === 'book' && <p className="sp-pick-dim sp-pick-note">Ins Zauberbuch kommen Zauber ab dem 1. Grad; sie stehen beim Vorbereiten oben.</p>}
      {rows.length === 0 ? (
        <p className="sp-pick-dim sp-pick-note">{quota.options.length === 0 ? 'Die Liste dieser Klasse ist leer – der Spielleiter ergänzt sie im Regelwerk.' : 'Nichts passt zur Auswahl.'}</p>
      ) : (
        <ul className="sp-pick-list">
          {rows.map((o) => (
            <SpellRow key={o.id} o={o} full={full} readOnly={readOnly} onToggle={() => onChange(spellToggleChanges(quota, o.id))} onLink={onLink} text={text} />
          ))}
        </ul>
      )}
      {hidden > 0 && rows.length > 0 && <p className="sp-pick-dim sp-pick-note">{hidden === 1 ? '1 weiterer ausgeblendet' : `${hidden} weitere ausgeblendet`}</p>}
    </div>
  );
}

function SpellRow({
  o,
  full,
  readOnly,
  onToggle,
  onLink,
  text,
}: {
  o: SpellOption;
  full: boolean;
  readOnly: boolean;
  onToggle: () => void;
  onLink: ((page: string) => void) | undefined;
  text: ((page: string) => ReactNode) | undefined;
}) {
  const [open, setOpen] = useState(false);
  // Einmal geöffnet bleibt der Text eingehängt, damit auch das Zuklappen gleitet.
  const [ever, setEver] = useState(false);
  const taken = !o.picked && (o.taken?.length ?? 0) > 0;
  const tick = useChangeKey(o.picked);
  const meta = [gradeLabel(o.level), o.note].filter(Boolean).join(' · ');
  const cls = ['sp-pick-row', o.picked ? 'sp-pick-picked' : '', taken ? 'sp-pick-taken' : '', !o.reachable ? 'sp-pick-far' : ''].filter(Boolean).join(' ');
  return (
    <li className={cls}>
      <div className="sp-pick-line">
        <button
          type="button"
          className="sp-pick-check"
          role="checkbox"
          aria-checked={o.picked}
          aria-label={`${o.title} ${o.picked ? 'abwählen' : 'wählen'}`}
          disabled={readOnly || taken}
          title={taken ? o.hint : full && !o.picked ? 'Schon alle gewählt – trotzdem wählbar (Hinweis im Zähler)' : undefined}
          onClick={onToggle}
        >
          <span key={tick} className={tick ? 'sp-pick-box anim-pop' : 'sp-pick-box'}>
            {o.picked && <Check size={14} strokeWidth={3} aria-hidden />}
          </span>
        </button>
        <button
          type="button"
          className="sp-pick-main"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setEver(true);
          }}
        >
          <span className="sp-pick-title">{o.title}</span>
          <span className="sp-pick-meta">{meta}</span>
          {o.hint && <span className="sp-pick-hint">{o.hint}</span>}
        </button>
        <ChevronDown size={16} className={open ? 'sp-pick-chev sp-pick-chev-open' : 'sp-pick-chev'} aria-hidden />
      </div>
      <div className="anim-fold sp-pick-fold" data-open={open ? '' : undefined}>
        <div>
          {(open || ever) && (
            <div className="sp-pick-text">
              {text?.(o.id)}
              {onLink && (
                <button type="button" className="sp-pick-link" onClick={() => onLink(o.id)}>
                  Ansehen
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
