/**
 * Bausteine des Bauassistenten: Auswahlliste mit Suche (Klasse, Hintergrund, Spezies), Merkmalskarte mit „!“ und
 * Auswahlfeldern, die Verteilung der Attributswerte des Hintergrunds. Gerechnet wird in src/domain (character,
 * buildWizard); hier nur Anzeige und Eingaben.
 */
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { useState } from 'react';
import { abilitySpread, changeSpread, choicesText, levelText, optionText, profLines, slotCount, spreadChanges, type Spread, type WizardCard } from '../../src/domain/buildWizard';
import { choiceSlotChanges, headRule, ruleList, type ChoiceState } from '../../src/domain/character';
import { ABILITY_KEYS, type AbilityKey, type RuleVariant } from '../../src/domain/ruleBlocks';
import { ruleSummary } from '../../src/domain/ruleForm';
import type { RulesLookup } from '../../src/domain/rulesPackage';
import { ABILITIES, type CharChanges } from '../../src/domain/sheet';
import type { RulesView } from '../rulesCache';
import { PageText } from './RuleText';

const abilityLabel = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.label ?? k;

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
  if (!lookup) return null;

  if (preview) {
    const p = lookup.page(preview);
    const pickButton = (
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
    );
    const head = headRule(p);
    const title = (id: string) => lookup.page(id)?.title ?? null;
    return (
      <div className="bw-preview">
        <button type="button" className="text-btn bw-back" onClick={() => setPreview(null)}>
          ‹ Zur Liste
        </button>
        <h2>{p?.title}</h2>
        {head && <p className="bw-summary">{ruleSummary(head.rule, title)}</p>}
        {pickButton}
        {head && !rules.text(preview)?.facts && profLines(lookup, head.rule).map((l) => <p key={l} className="bw-line">{l}</p>)}
        {p && <PageText rules={rules} page={p.id} onLink={onLink} />}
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
            <input type="search" placeholder={words.search} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={words.search} />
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
                        <span className="bw-row-title">{p.title}</span>
                        <span className="bw-row-sub">{p.summary ?? g.group}</span>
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

/** Je Stück ein Auswahlfeld; unter dem Gewählten sein Zusatz und Hinweis, „Ansehen“ bei einer Seite. */
export function ChoiceField({ c, onChange, onLink }: { c: ChoiceState; onChange: (ch: CharChanges) => void; onLink: (id: string) => void }) {
  if (c.choice.from.from === 'abilities' && c.choice.id === 'abilities' && c.count === 3 && c.choice.from.maxPer === 2) return <SpreadField c={c} onChange={onChange} />;
  const n = slotCount(c);
  const label = c.choice.label || 'Wahl';
  return (
    <div className={c.missing > 0 && !c.choice.optional ? 'bw-choice bw-open' : 'bw-choice'}>
      <div className="bw-choice-head">
        <span>{label}</span>
        <span className="bw-choice-count">
          {c.picked.length} / {c.count}
          {c.choice.optional ? ' · freiwillig' : ''}
        </span>
      </div>
      {Array.from({ length: n }, (_, i) => {
        const value = c.picked[i] ?? '';
        const opt = c.options.find((o) => o.id === value);
        return (
          <div key={i} className="bw-slot">
            <select
              value={value}
              aria-label={`${label} ${i + 1}`}
              onChange={(e) => onChange(choiceSlotChanges(c, i, e.target.value || null))}
            >
              <option value="">– wählen –</option>
              {value && !opt && <option value={value}>{value} (nicht mehr im Regelwerk)</option>}
              {c.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {optionText(o)}
                </option>
              ))}
            </select>
            {opt && (opt.note || opt.hint || opt.page) && (
              <p className="bw-slot-note">
                {[opt.note, opt.hint].filter(Boolean).join(' · ')}
                {opt.page && (
                  <button type="button" className="rt-link" onClick={() => onLink(opt.page!)}>
                    Ansehen
                  </button>
                )}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** „+2 / +1“ oder „+1 / +1 / +1“ aus den drei Attributen des Hintergrunds. */
function SpreadField({ c, onChange }: { c: ChoiceState; onChange: (ch: CharChanges) => void }) {
  const [hint, setHint] = useState<Spread | null>(null);
  const cur = abilitySpread(c.picked, hint);
  const only = c.choice.from.from === 'abilities' && c.choice.from.only?.length ? c.choice.from.only : [...ABILITY_KEYS];
  const set = (spread: Spread, slots: (AbilityKey | null)[]) => {
    setHint(spread);
    onChange(spreadChanges(c.path, spread, slots));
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
        <label key={i} className="bw-slot bw-spread">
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

/** Merkmalskarte: Name, Stufe, Wahlen, „!“; aufgeklappt Regeltext (gekürzt) und Auswahlfelder. */
export function BuildCard({
  card,
  rules,
  onChange,
  onLink,
}: {
  card: WizardCard;
  rules: RulesView;
  onChange: (ch: CharChanges) => void;
  onLink: (id: string) => void;
}) {
  const [open, setOpen] = useState(card.open > 0);
  const lookup: RulesLookup | null = rules.lookup;
  const head = card.own && card.page ? headRule(lookup?.page(card.page)) : null;
  // Karte einer Klasse selbst: ihre Grundlagen (Übungen, Fertigkeitenwahl) statt des ganzen Klassentextes.
  const classHead = head?.rule.variant === 'class';
  const meta = [levelText(card.level), card.choices.length ? choicesText(card.choices.length) : ''].filter(Boolean).join(' · ');
  return (
    <section className={card.open > 0 ? 'bw-card bw-card-open' : 'bw-card'}>
      <button type="button" className="bw-card-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
        <span className="bw-card-title">
          {classHead ? `${card.title} – Grundlagen` : card.title}
          <span className="bw-card-meta">{meta}</span>
        </span>
        {card.open > 0 && (
          <span className="bw-bang" aria-label="Offene Wahl">
            !
          </span>
        )}
      </button>
      {open && (
        <div className="bw-card-body">
          {classHead && head && lookup && profLines(lookup, head.rule).map((l) => <p key={l} className="bw-line">{l}</p>)}
          {card.page && !classHead && <PageText rules={rules} page={card.page} section={card.block ? card.title : null} onLink={onLink} facts={false} />}
          {card.notes.map((n) => (
            <p key={n} className="bw-note">
              {n}
            </p>
          ))}
          {card.choices.map((c) => (
            <ChoiceField key={c.path} c={c} onChange={onChange} onLink={onLink} />
          ))}
        </div>
      )}
    </section>
  );
}
