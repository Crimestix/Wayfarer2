/**
 * Bausteine des Bauassistenten (und des Aufstiegs, UI-A): Auswahlliste mit Suche (Klasse, Hintergrund, Spezies),
 * Merkmalskarte mit „!“ und Auswahlfeldern, die Verteilung der Attributswerte des Hintergrunds. Gerechnet wird in
 * src/domain (character, buildWizard, duplicates); hier nur Anzeige und Eingaben.
 *
 * Doppelwahlen (Vertrag Feinschliff UB1): was die Figur schon aus einer anderen Quelle hat, steht im Auswahlfeld grau am
 * Ende und ist dort nicht wählbar; ein schon gewähltes Doppel bleibt stehen, ist rot umrandet und nennt in einem Satz,
 * was zu tun ist. Bewegung nach F0 (spieler/styles.css): Karten klappen über `.anim-fold` auf, das „!“ blendet aus.
 */
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  changeSpread,
  choicesText,
  classLines,
  fillSpread,
  isChoiceOpen,
  levelText,
  optionText,
  profLines,
  slotCount,
  SPELLS_ELSEWHERE,
  spreadChanges,
  spreadStart,
  type Spread,
  type WizardCard,
} from '../../src/domain/buildWizard';
import { choiceSlotChanges, headRule, ruleList, type ChoiceState, type Derived } from '../../src/domain/character';
import { choiceDuplicates, duplicateText, slotGroups, slotOptions, type SlotOption } from '../../src/domain/duplicates';
import { ABILITY_KEYS, type AbilityKey, type RuleVariant } from '../../src/domain/ruleBlocks';
import { playerRuleLine } from '../../src/domain/rulesClient';
import type { RulesLookup } from '../../src/domain/rulesPackage';
import { ABILITIES, type CharChanges } from '../../src/domain/sheet';
import { PulseCount } from '../../src/sheet/SpellPicker';
import { useBackClose } from '../../src/sheet/backClose';
import type { RulesView } from '../rulesCache';
import { PageText } from './RuleText';

const abilityLabel = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.label ?? k;

/** Bewegung ausgeschaltet (Systemeinstellung)? Dann gibt es kein animationend – Ausblenden sofort. */
export const reducedMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- „!“

/** Das „!“ einer offenen Wahl: erscheint sofort, blendet beim Erfüllen kurz aus (`.anim-out`) statt zu springen. */
export function Bang({ show, label = 'Offene Wahl' }: { show: boolean; label?: string }) {
  const [state, setState] = useState<'on' | 'leaving' | 'off'>(show ? 'on' : 'off');
  useEffect(() => {
    if (show) setState('on');
    else setState((s) => (s === 'on' ? (reducedMotion() ? 'off' : 'leaving') : s));
  }, [show]);
  if (state === 'off') return null;
  return (
    <span
      className={state === 'leaving' ? 'bw-bang anim-out' : 'bw-bang'}
      aria-label={show ? label : undefined}
      aria-hidden={show ? undefined : true}
      onAnimationEnd={() => setState((s) => (s === 'leaving' ? 'off' : s))}
    >
      !
    </span>
  );
}

// ---------------------------------------------------------------- Auswahl mit Suche

const VARIANT_WORDS: Record<'class' | 'background' | 'species', { search: string; pick: string; empty: string }> = {
  class: { search: 'Klasse suchen', pick: 'Klasse wählen', empty: 'Das Regelwerk hat noch keine Klasse mit Baustein „Klasse“.' },
  background: { search: 'Hintergrund suchen', pick: 'Hintergrund wählen', empty: 'Das Regelwerk hat noch keinen Hintergrund mit Baustein „Hintergrund“.' },
  species: { search: 'Spezies suchen', pick: 'Spezies wählen', empty: 'Das Regelwerk hat noch keine Spezies mit Baustein „Spezies“.' },
};

/**
 * Liste mit Suche, gruppiert „Eigenes“ und „Regelwerk“; Antippen zeigt die Seite mit Regeltext, darunter „… wählen“.
 */
export function RulePicker({
  rules,
  variant,
  current,
  onPick,
  onCancel,
  onLink,
}: {
  rules: RulesView;
  variant: 'class' | 'background' | 'species';
  current: string | null;
  onPick: (pageId: string) => void;
  onCancel?: () => void;
  onLink: (id: string) => void;
}) {
  const lookup = rules.lookup;
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const words = VARIANT_WORDS[variant];
  useBackClose(() => onCancel?.(), onCancel !== undefined);
  useBackClose(() => setPreview(null), preview !== null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [preview]);
  if (!lookup) return null;

  if (preview) {
    const p = lookup.page(preview);
    const head = headRule(p);
    const line = p ? playerRuleLine(p) : '';
    return (
      <div className="bw-preview anim-step" key={preview}>
        <button type="button" className="text-btn bw-back" onClick={() => setPreview(null)}>
          ‹ Zur Liste
        </button>
        <div className="bw-split">
          <div className="bw-split-main">
            <h2>{p?.title}</h2>
            {line && <p className="bw-summary">{line}</p>}
            {head &&
              !rules.text(preview)?.facts &&
              profLines(lookup, head.rule).map((l) => (
                <p key={l} className="bw-line">
                  {l}
                </p>
              ))}
            <div className="bw-actions">
              <button
                type="button"
                className="main-btn"
                onClick={() => {
                  onPick(preview);
                  setPreview(null);
                }}
              >
                {preview === current ? 'Gewählt – weiter' : words.pick}
              </button>
            </div>
          </div>
          {p && (
            <div className="bw-split-side">
              <PageText rules={rules} page={p.id} onLink={onLink} />
            </div>
          )}
        </div>
      </div>
    );
  }

  const groups = ruleList(lookup, variant as RuleVariant, query);
  const total = ruleList(lookup, variant as RuleVariant).reduce((s, g) => s + g.pages.length, 0);
  return (
    <div className="bw-picker">
      {onCancel && (
        <button type="button" className="text-btn bw-back" onClick={onCancel}>
          ‹ Abbrechen
        </button>
      )}
      {total === 0 ? (
        <p className="quiet bw-empty">{words.empty}</p>
      ) : (
        <>
          <label className="bw-search">
            <Search size={16} aria-hidden />
            <input type="search" placeholder={words.search} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={words.search} autoComplete="off" enterKeyHint="search" />
          </label>
          {groups.length === 0 && <p className="quiet bw-empty">Nichts gefunden.</p>}
          {groups.map((g) => (
            <section key={g.group} className="bw-group">
              <h3>{g.group}</h3>
              <ul>
                {g.pages.map((p) => (
                  <li key={p.id}>
                    <button type="button" className={p.id === current ? 'bw-row bw-on' : 'bw-row'} onClick={() => setPreview(p.id)}>
                      <span className="bw-row-main">
                        <span className="bw-row-title">
                          {p.title}
                          {p.id === current && <span className="bw-row-tag">gewählt</span>}
                        </span>
                        <span className="bw-row-sub">{p.summary || playerRuleLine(p) || g.group}</span>
                      </span>
                      <ChevronRight size={18} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Wahl

/**
 * Je Stück ein Auswahlfeld; unter dem Gewählten sein Zusatz und Hinweis, „Ansehen“ bei einer Seite. Mit `d` sind Doppel
 * (domain/duplicates.slotOptions) deaktiviert und gewählte Doppel markiert; `rules` macht den Abgleich der Waffen genauer.
 */
export function ChoiceField({ c, d, rules, text, onChange, onLink }: { c: ChoiceState; d?: Derived; rules?: RulesLookup | null; /** Regeltext der gewählten Möglichkeit (Abschnitt mit ihrem Namen). */ text?: (label: string) => ReactNode; onChange: (ch: CharChanges) => void; onLink: (id: string) => void }) {
  if (c.choice.from.from === 'abilities' && c.choice.id === 'abilities' && c.count === 3 && c.choice.from.maxPer === 2) return <SpreadField c={c} onChange={onChange} />;
  const lookup = rules ?? undefined;
  const n = slotCount(c);
  const label = c.choice.label || 'Wahl';
  const dups = d ? choiceDuplicates(d, c, lookup) : [];
  const open = d ? isChoiceOpen(d, c, lookup) : c.missing > 0 && !c.choice.optional;
  const filled = new Set(c.picked).size;
  const told = new Set<string>();
  return (
    <div className={open ? 'bw-choice bw-open' : 'bw-choice'}>
      <div className="bw-choice-head">
        <span>{label}</span>
        <span className="bw-choice-count">
          <PulseCount text={`${filled} / ${c.count}`} full={filled >= c.count && dups.length === 0} />
          {c.choice.optional ? ' · freiwillig' : ''}
        </span>
      </div>
      {Array.from({ length: n }, (_, i) => {
        const value = c.picked[i] ?? '';
        const opt = c.options.find((o) => o.id === value);
        const list: SlotOption[] = d ? slotOptions(d, c, i, lookup) : c.options.map((option) => ({ option, disabled: false }));
        const free = list.filter((x) => !x.disabled);
        const blocked = list.filter((x) => x.disabled);
        // Satz zum Doppel: bei „zweimal gewählt“ nur am zweiten Feld, sonst an jedem betroffenen Feld einmal.
        const dup = value ? dups.find((x) => x.id === value) : undefined;
        const dupHere = dup && (dup.twice ? c.picked.indexOf(value) !== i && !told.has(value) : !told.has(value)) ? dup : undefined;
        if (dupHere) told.add(value);
        return (
          <div key={i} className="bw-slot">
            <select
              className={dup ? 'bw-dup' : undefined}
              value={value}
              aria-label={`${label} ${i + 1}`}
              aria-invalid={dup ? true : undefined}
              onChange={(e) => onChange(choiceSlotChanges(c, i, e.target.value || null))}
            >
              <option value="">– wählen –</option>
              {value && !opt && <option value={value}>{value} (nicht mehr im Regelwerk)</option>}
              {slotGroups(free).map((g) => {
                const options = g.options.map(({ option: o }) => (
                  <option key={o.id} value={o.id}>
                    {optionText(o)}
                  </option>
                ));
                return g.title ? (
                  <optgroup key={g.title} label={g.title}>
                    {options}
                  </optgroup>
                ) : (
                  options
                );
              })}
              {blocked.length > 0 && (
                <optgroup label="Nicht wählbar">
                  {blocked.map(({ option: o, reason }) => (
                    <option key={o.id} value={o.id} disabled>
                      {reason ? `${o.label} – ${reason}` : o.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {dupHere && d && <p className="bw-dup-note anim-in">{duplicateText(d, c, dupHere, lookup)}</p>}
            {opt && !dup && (opt.note || opt.hint || opt.page) && (
              <p className="bw-slot-note">
                {[opt.note, opt.hint].filter(Boolean).join(' · ')}
                {opt.page && (
                  <button type="button" className="rt-link" onClick={() => onLink(opt.page!)}>
                    Ansehen
                  </button>
                )}
              </p>
            )}
            {opt && !opt.page && text && <div className="bw-slot-text">{text(opt.label)}</div>}
          </div>
        );
      })}
      {c.hiddenNote && <p className="bw-slot-note">{c.hiddenNote}</p>}
    </div>
  );
}

/** „+2 / +1“ oder „+1 / +1 / +1“ aus den drei Attributen des Hintergrunds. */
function SpreadField({ c, onChange }: { c: ChoiceState; onChange: (ch: CharChanges) => void }) {
  const [hint, setHint] = useState<Spread | null>(null);
  const only = c.choice.from.from === 'abilities' && c.choice.from.only?.length ? c.choice.from.only : [...ABILITY_KEYS];
  const cur = spreadStart(c.picked, hint, only);
  const set = (spread: Spread, slots: (AbilityKey | null)[]) => {
    setHint(spread);
    onChange(spreadChanges(c.path, spread, fillSpread(spread, slots, only)));
  };
  const labels = cur.spread === '2-1' ? ['+2', '+1'] : ['+1', '+1', '+1'];
  return (
    <div className={c.missing > 0 ? 'bw-choice bw-open' : 'bw-choice'}>
      <div className="bw-seg" role="radiogroup" aria-label="Verteilung">
        {(['2-1', '1-1-1'] as const).map((s) => (
          <button key={s} type="button" role="radio" aria-checked={cur.spread === s} className={cur.spread === s ? 'bw-on' : ''} onClick={() => set(s, changeSpread(cur, s))}>
            {s === '2-1' ? '+2 / +1' : '+1 / +1 / +1'}
          </button>
        ))}
      </div>
      {labels.map((l, i) => (
        <label key={`${cur.spread}-${i}`} className="bw-slot bw-spread anim-in">
          <span>{l}</span>
          <select
            value={cur.slots[i] ?? ''}
            onChange={(e) => {
              const slots = [...cur.slots];
              slots[i] = (e.target.value || null) as AbilityKey | null;
              set(cur.spread, slots);
            }}
          >
            <option value="">– Attribut –</option>
            {cur.slots[i] && !only.includes(cur.slots[i]!) && <option value={cur.slots[i]!}>{abilityLabel(cur.slots[i]!)} (nicht mehr im Regelwerk)</option>}
            {only.map((k) => (
              <option key={k} value={k}>
                {abilityLabel(k)}
                {cur.slots.some((s, j) => j !== i && s === k) ? ' – schon gewählt' : ''}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Karte

/** Aufklappzustand je Karte (für die Sitzung): einmal auf- oder zugeklappt bleibt die Karte so, auch nach Schrittwechseln. */
const cardOpenMemory = new Map<string, boolean>();

/** Karte beim nächsten Zeichnen aufgeklappt zeigen („Was nun“ → Sprung zur Karte). */
export function rememberCardOpen(key: string): void {
  cardOpenMemory.set(key, true);
}

/** Merkmalskarte: Name, Stufe, Wahlen, „!“; aufgeklappt Regeltext (gekürzt) und Auswahlfelder. */
export function BuildCard({
  card,
  rules,
  d,
  onChange,
  onLink,
  onSpells,
  gainsShown,
}: {
  card: WizardCard;
  rules: RulesView;
  /** Ableitung für Doppelwahlen (an ChoiceField weiter). */
  d?: Derived;
  onChange: (ch: CharChanges) => void;
  onLink: (id: string) => void;
  /** Zum Schritt „Zauber“ (Hinweis auf der Karte wird ein Verweis); fehlt = nur Text. */
  onSpells?: () => void;
  /** Die Übungen der weiteren Klasse stehen schon über den Karten (Aufstieg): auf der Karte nicht noch einmal. */
  gainsShown?: boolean;
}) {
  const lookup: RulesLookup | null = rules.lookup;
  const hasDup = !!d && card.choices.some((c) => choiceDuplicates(d, c, lookup ?? undefined).length > 0);
  const [open, setOpenState] = useState(() => cardOpenMemory.get(card.key) ?? (card.open > 0 || hasDup || card.notes.length > 0));
  // Erst beim ersten Aufklappen einhängen (lädt den Regeltext nur bei Bedarf); danach bleibt er, damit das Zuklappen gleitet.
  const [ever, setEver] = useState(open);
  const setOpen = (v: boolean) => {
    cardOpenMemory.set(card.key, v);
    setOpenState(v);
    if (v) setEver(true);
  };
  const head = card.own && card.page ? headRule(lookup?.page(card.page)) : null;
  // Karte einer Klasse selbst: ihre Grundlagen (Übungen, Fertigkeitenwahl) statt des ganzen Klassentextes.
  const classHead = head?.rule.variant === 'class';
  const meta = [levelText(card.level), card.choices.length ? choicesText(card.choices.length) : ''].filter(Boolean).join(' · ');
  return (
    <section className={card.open > 0 ? 'bw-card bw-card-open' : 'bw-card'} data-card={card.key}>
      <button type="button" className="bw-card-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronDown size={18} aria-hidden className={open ? 'bw-chev bw-chev-open' : 'bw-chev'} />
        <span className="bw-card-title">
          {classHead ? `${card.title} – Grundlagen` : card.title}
          <span className="bw-card-meta">{meta}</span>
        </span>
        <Bang show={card.open > 0} />
      </button>
      <div className="anim-fold" data-open={open ? '' : undefined}>
        <div>
          {(open || ever) && (
            <div className="bw-card-body">
              {classHead &&
                head &&
                lookup &&
                !gainsShown &&
                (d && card.page ? classLines(d, lookup, card.page, head.rule) : profLines(lookup, head.rule)).map((l) => (
                  <p key={l} className="bw-line">
                    {l}
                  </p>
                ))}
              {card.page && !classHead && <PageText rules={rules} page={card.page} section={card.block ? card.title : null} onLink={onLink} facts={false} />}
              {card.notes.map((n) =>
                n === SPELLS_ELSEWHERE && onSpells ? (
                  <p key={n} className="bw-note">
                    Zauber wählst du im Schritt{' '}
                    <button type="button" className="rt-link" onClick={onSpells}>
                      „Zauber“
                    </button>
                    .
                  </p>
                ) : (
                  <p key={n} className="bw-note">
                    {n}
                  </p>
                ),
              )}
              {card.choices.map((c) => (
                <ChoiceField key={c.path} c={c} {...(d ? { d } : {})} rules={lookup} {...(card.page && c.choice.from.from === 'list' ? { text: (label: string) => <PageText rules={rules} page={card.page!} section={label} onLink={onLink} facts={false} /> } : {})} onChange={onChange} onLink={onLink} />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
