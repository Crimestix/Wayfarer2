/**
 * Bauassistent der Spieler-App nach dem Vorbild D&D Beyond (docs/charakterbau.md Entscheidung 9, Vertrag § 8):
 * oben Bild und Name, darunter die Schrittleiste Einstellungen · 1. Klasse · 2. Hintergrund · 3. Spezies · 4. Attribute ·
 * 5. Ausrüstung · Was nun, unten vor/zurück. Jede Eingabe geht sofort als Änderung hinaus (Ausgang wie der Bogen);
 * nichts ist Pflicht, nichts sperrt – offene Wahlen tragen nur ein „!“.
 */
import { ChevronLeft, ChevronRight, ImagePlus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ABILITY_METHODS, abilityMethodOf, B, buildView, POINT_BUY_BUDGET, type AbilityMethod } from '../../src/domain/build';
import { missingBasics, nextStep, switchBackgroundChanges, switchClassChanges, openByStep, POINT_BUY_OPTIONS, prevStep, profLines, rollOptions, signed, standardOptions, stepCards, upcomingCards, WIZARD_STEPS, wizardStepOf, type WizardStep } from '../../src/domain/buildWizard';
import { characterDerived, hasCharacterRules } from '../../src/domain/campaignRules';
import {
  abilityBonusChanges,
  abilityMethodChanges,
  abilityMethodHints,
  abilityScoreChanges,
  deriveCharacter,
  equipChanges,
  finishBuildChanges,
  headRule,
  openChoices,
  pointBuySpent,
  roll4d6,
  rollsChanges,
  speedText,
  type Derived,
} from '../../src/domain/character';
import { viewOf, type CharEntries } from '../../src/domain/charDoc';
import type { CharacterFieldSet } from '../../src/domain/playerProtocol';
import { inviteImageUrl } from '../../src/domain/playerSession';
import { ABILITY_KEYS, SENSES, type AbilityKey } from '../../src/domain/ruleBlocks';
import { ruleSummary } from '../../src/domain/ruleForm';
import type { RulesLookup } from '../../src/domain/rulesPackage';
import { ABILITIES, findField, imageChanges, nameChanges, valueChanges, type CharChanges } from '../../src/domain/sheet';
import { SheetInput } from '../../src/sheet/SheetInput';
import type { LocalChar } from '../charStore';
import type { RulesView } from '../rulesCache';
import type { PlayerInvite } from '../session';
import { BuildCard, ChoiceField, RulePicker } from './BuildParts';
import { PagePreview, PageText } from './RuleText';
import { chooseImage } from './Sheet';

const short = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.short ?? k;
const label = (k: AbilityKey): string => ABILITIES.find((a) => a.key === k)?.label ?? k;

export interface BuildProps {
  invite: PlayerInvite;
  char: LocalChar;
  fieldSet: CharacterFieldSet | null;
  rules: RulesView;
  onChange: (changes: CharChanges) => void;
  /** Zum Bogen (Assistent schließen). */
  onClose: () => void;
  /** Ohne Regelwerk weiter (Bogen von Hand). */
  onSkip: () => void;
  onNotice: (text: string) => void;
}

export function Build(props: BuildProps) {
  const { rules } = props;
  if (rules.status !== 'ready' || !rules.lookup) return <NoRules {...props} />;
  if (!hasCharacterRules(rules.lookup)) return <NoRules {...props} empty />;
  return <Wizard {...props} lookup={rules.lookup} />;
}

function NoRules({ rules, onSkip, onClose, empty }: BuildProps & { empty?: boolean }) {
  const text = empty
    ? 'Das freigegebene Regelwerk enthält noch keine Klasse. Der Spielleiter legt sie in Weltwerk mit „/Klasse“ an – auf einer Seite im Bereich Regelwerk – und gibt das Regelwerk neu frei.'
    : rules.status === 'none'
      ? 'Der Spielleiter hat das Regelwerk noch nicht freigegeben. Sobald er es tut, geht der Charakterbau hier weiter.'
      : rules.status === 'error'
        ? rules.error
        : 'Das Regelwerk wird geladen …';
  return (
    <section className="center create bw-none">
      <h1>Charakterbau</h1>
      <p className="lead">{text}</p>
      <button type="button" className="main-btn" onClick={onSkip}>
        Ohne Regelwerk weiter
      </button>
      <button type="button" className="text-btn" onClick={onClose}>
        Zum Bogen
      </button>
    </section>
  );
}

function Wizard({ invite, char, fieldSet, rules, lookup, onChange, onClose, onNotice }: BuildProps & { lookup: RulesLookup }) {
  const e = char.e;
  const d = useMemo(() => deriveCharacter(lookup, e), [lookup, e]);
  const open = useMemo(() => openByStep(d), [d]);
  const [step, setStep] = useState<WizardStep>('class');
  const [link, setLink] = useState<string | null>(null);
  const view = viewOf(e);
  const picture = view.image ? inviteImageUrl(invite, view.image) : null;

  const stepsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    // Der gewählte Schritt bleibt in der Schrittleiste sichtbar (auf dem Handy ist sie breiter als der Schirm).
    const on = stepsRef.current?.querySelector<HTMLElement>('[aria-current="step"]');
    const bar = stepsRef.current;
    if (on && bar) bar.scrollTo({ left: bar.scrollLeft + on.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [step]);

  const go = (s: WizardStep | null) => {
    if (s) setStep(s);
  };
  // „Bogen“ oben und „Zum Bogen“ unter „Was nun“ tun dasselbe: TP eintragen, Figur als gebaut merken.
  const finish = () => {
    onChange(finishBuildChanges(fieldSet?.fields ?? [], d, e));
    onClose();
  };

  const body = (() => {
    switch (step) {
      case 'settings':
        return <SettingsStep e={e} onChange={onChange} />;
      case 'class':
        return <ClassStep d={d} e={e} rules={rules} lookup={lookup} onChange={onChange} onLink={setLink} />;
      case 'background':
        return <OriginStep variant="background" d={d} e={e} rules={rules} lookup={lookup} onChange={onChange} onLink={setLink} />;
      case 'species':
        return <OriginStep variant="species" d={d} e={e} rules={rules} lookup={lookup} onChange={onChange} onLink={setLink} />;
      case 'abilities':
        return <AbilitiesStep d={d} e={e} fieldSet={fieldSet} lookup={lookup} onChange={onChange} onLink={setLink} />;
      case 'equipment':
        return <EquipmentStep d={d} e={e} lookup={lookup} onChange={onChange} />;
      case 'done':
        return (
          <DoneStep
            d={d}
            onGo={setStep}
            onFinish={finish}
          />
        );
    }
  })();

  return (
    <section className="bw">
      <header className="bw-head">
        <button
          type="button"
          className="bw-portrait"
          aria-label="Bild wählen"
          onClick={() => {
            void chooseImage(invite).then((r) => {
              if (!r) return;
              if ('hash' in r) onChange(imageChanges(r.hash));
              else onNotice(r.error);
            });
          }}
        >
          {picture ? <img src={picture} alt="" /> : <ImagePlus size={20} aria-hidden />}
        </button>
        <div className="bw-head-main">
          <SheetInput className="bw-name" value={view.name} label="Name der Figur" placeholder="Name" idleMs={800} accept={(raw) => raw.trim() !== ''} onCommit={(raw) => onChange(nameChanges(raw.trim()))} />
          <span className="bw-ident">{[d.identity.species, d.identity.class, d.identity.background].filter(Boolean).join(' · ') || 'Charakterbau'}</span>
        </div>
        <button type="button" className="text-btn bw-to-sheet" onClick={finish}>
          Bogen
        </button>
      </header>

      <nav className="bw-steps" aria-label="Schritte" ref={stepsRef}>
        {WIZARD_STEPS.map((s) => (
          <button key={s.key} type="button" className={s.key === step ? 'bw-on' : ''} aria-current={s.key === step ? 'step' : undefined} onClick={() => setStep(s.key)}>
            {s.label}
            {s.key !== 'done' && open[s.key] > 0 && <span className="bw-bang">!</span>}
          </button>
        ))}
      </nav>

      <div className="bw-body">{body}</div>

      <footer className="bw-nav">
        <button type="button" className="bw-arrow" disabled={!prevStep(step)} onClick={() => go(prevStep(step))}>
          <ChevronLeft size={18} aria-hidden />
          {WIZARD_STEPS.find((s) => s.key === prevStep(step))?.short ?? ''}
        </button>
        <button type="button" className="bw-arrow" disabled={!nextStep(step)} onClick={() => go(nextStep(step))}>
          {WIZARD_STEPS.find((s) => s.key === nextStep(step))?.short ?? ''}
          <ChevronRight size={18} aria-hidden />
        </button>
      </footer>

      {link && <PagePreview rules={rules} page={link} onLink={setLink} onClose={() => setLink(null)} />}
    </section>
  );
}

interface StepProps {
  d: Derived;
  e: CharEntries;
  rules: RulesView;
  lookup: RulesLookup;
  onChange: (ch: CharChanges) => void;
  onLink: (id: string) => void;
}

// ---------------------------------------------------------------- Einstellungen

/** Verfahren der Attribute (vorbelegt Standardreihe, Entscheidung 6). */
function MethodField({ e, onChange }: { e: CharEntries; onChange: (ch: CharChanges) => void }) {
  const method = abilityMethodOf(buildView(e));
  return (
    <label className="bw-field">
      <span>Verfahren der Attribute</span>
      <select value={method} onChange={(ev) => onChange(abilityMethodChanges(e, ev.target.value as AbilityMethod))}>
        {ABILITY_METHODS.map((m) => (
          <option key={m.key} value={m.key}>
            {m.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function SettingsStep({ e, onChange }: { e: CharEntries; onChange: (ch: CharChanges) => void }) {
  const view = viewOf(e);
  return (
    <div className="bw-step">
      <label className="bw-field">
        <span>Name der Figur</span>
        <SheetInput value={view.name} label="Name der Figur" placeholder="Name" idleMs={800} accept={(raw) => raw.trim() !== ''} onCommit={(raw) => onChange(nameChanges(raw.trim()))} />
      </label>
      <MethodField e={e} onChange={onChange} />
      <p className="quiet">Beides lässt sich jederzeit ändern. Weiter mit „Klasse“.</p>
    </div>
  );
}

// ---------------------------------------------------------------- 1. Klasse

function ClassStep({ d, e, rules, lookup, onChange, onLink }: StepProps) {
  const cls = d.classes[0] ?? null;
  const [picking, setPicking] = useState(false);
  if (!cls || picking) {
    return (
      <RulePicker
        rules={rules}
        variant="class"
        current={cls?.page ?? null}
        onLink={onLink}
        onCancel={cls ? () => setPicking(false) : undefined}
        onPick={(id) => {
          onChange(switchClassChanges(lookup, e, id));
          setPicking(false);
        }}
      />
    );
  }
  const cards = stepCards(d, 'class');
  const later = upcomingCards(d, 'class');
  const subPages = lookup.children(cls.page).filter((p) => headRule(p)?.rule.variant === 'subclass');
  const subChosen = d.choices.some((c) => c.path === B.subclass(cls.page));
  return (
    <div className="bw-step">
      <div className="bw-level">
        <span>Charakterstufe</span>
        <strong>{d.level}</strong>
        <span className="quiet">Aufstieg später – nach Freigabe des Spielleiters</span>
      </div>
      <div className="bw-hp">
        <div>
          <span>Höchste TP</span>
          <strong>{d.hp.max || '–'}</strong>
        </div>
        <div>
          <span>Trefferwürfel</span>
          <strong>{d.hp.hitDice || '–'}</strong>
        </div>
      </div>
      <div className="bw-chosen">
        <div>
          {cls.subclass && <span className="bw-sub">{cls.subclass.title}</span>}
          <h2>{cls.title}</h2>
          <span className="quiet">Stufe {cls.level}</span>
        </div>
        <button type="button" className="text-btn" onClick={() => setPicking(true)}>
          Klasse ändern
        </button>
      </div>
      {!subChosen && cls.level < cls.subclassLevel && subPages.length > 0 && (
        <p className="bw-line">
          Unterklasse ab Stufe {cls.subclassLevel}: {subPages.map((p) => p.title).join(', ')}
        </p>
      )}
      {cards.map((c) => (
        <BuildCard key={c.key} card={c} rules={rules} onChange={onChange} onLink={onLink} />
      ))}
      {later.length > 0 && (
        <details className="bw-later">
          <summary>Auf höheren Stufen ({later.length})</summary>
          <ul>
            {later.map((f) => (
              <li key={f.key}>
                <button type="button" className="rt-link" onClick={() => onLink(f.page)}>
                  {f.title}
                </button>
                <span className="quiet"> · {f.level}. Stufe</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 2. Hintergrund, 3. Spezies

function OriginStep({ variant, d, e, rules, lookup, onChange, onLink }: StepProps & { variant: 'background' | 'species' }) {
  const cur = variant === 'background' ? d.background : d.species;
  const path = variant === 'background' ? B.background : B.species;
  const [picking, setPicking] = useState(false);
  if (!cur || picking) {
    return (
      <RulePicker
        rules={rules}
        variant={variant}
        current={cur?.page ?? null}
        onLink={onLink}
        onCancel={cur ? () => setPicking(false) : undefined}
        onPick={(id) => {
          if (id !== cur?.page) onChange(variant === 'background' ? switchBackgroundChanges(lookup, e, id) : { [path]: id });
          setPicking(false);
        }}
      />
    );
  }
  const head = headRule(lookup.page(cur.page));
  const title = (id: string) => lookup.page(id)?.title ?? null;
  const cards = stepCards(d, variant);
  return (
    <div className="bw-step">
      <div className="bw-chosen">
        <div>
          <h2>{cur.title}</h2>
          {head && <span className="quiet">{ruleSummary(head.rule, title)}</span>}
        </div>
        <button type="button" className="text-btn" onClick={() => setPicking(true)}>
          {variant === 'background' ? 'Hintergrund ändern' : 'Spezies ändern'}
        </button>
      </div>
      {variant === 'background' && head && profLines(lookup, head.rule).map((l) => (
        <p key={l} className="bw-line">
          {l}
        </p>
      ))}
      <PageText rules={rules} page={cur.page} onLink={onLink} />
      {cards.map((c) => (
        <BuildCard key={c.key} card={c} rules={rules} onChange={onChange} onLink={onLink} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- 4. Attribute

function AbilitiesStep({ d, e, fieldSet, lookup, onChange, onLink }: Omit<StepProps, 'rules'> & { fieldSet: CharacterFieldSet | null }) {
  const v = buildView(e);
  const method: AbilityMethod = abilityMethodOf(v);
  const hints = abilityMethodHints(e);
  const spent = pointBuySpent(v.base);
  const [dice, setDice] = useState<number[][]>([]);
  const fields = fieldSet?.fields ?? [];
  const sheetD = useMemo(() => (fieldSet ? characterDerived(lookup, fieldSet.fields, e) : null), [lookup, fieldSet, e]);
  const own = viewOf(e).values;
  const bgChoice = d.background ? d.choices.find((c) => c.path === B.choice(d.background!.page, 'abilities', 1)) : undefined;

  const scoreInput = (k: AbilityKey) => {
    const val = v.base[k];
    const set = (raw: string) => onChange(abilityScoreChanges(e, k, raw === '' ? null : Number(raw)));
    if (method === 'standard' || method === 'pointbuy' || method === 'roll') {
      const opts = method === 'standard' ? standardOptions(v.base, k, short) : method === 'pointbuy' ? POINT_BUY_OPTIONS : rollOptions(v.rolls, v.base, k);
      return (
        <select value={val ?? ''} onChange={(ev) => set(ev.target.value)} aria-label={label(k)}>
          <option value="">–</option>
          {val !== undefined && !opts.some((o) => o.value === val) && <option value={val}>{val}</option>}
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    }
    return <SheetInput className="bw-num" value={val === undefined ? '' : String(val)} label={label(k)} inputMode="numeric" accept={(raw) => raw.trim() === '' || /^\d{1,2}$/.test(raw.trim())} onCommit={(raw) => set(raw.trim())} />;
  };

  return (
    <div className="bw-step">
      <MethodField e={e} onChange={onChange} />

      {method === 'pointbuy' && (
        <p className="bw-points">
          Verbleibende Punkte <strong>{spent === null ? '–' : POINT_BUY_BUDGET - spent}</strong> / {POINT_BUY_BUDGET}
        </p>
      )}

      {method === 'roll' && (
        <div className="bw-rolls">
          <div className="bw-rolls-row">
            {Array.from({ length: 6 }, (_, i) => (
              <SheetInput
                key={i}
                className="bw-num"
                value={v.rolls[i] === undefined ? '' : String(v.rolls[i])}
                label={`Wurf ${i + 1}`}
                inputMode="numeric"
                accept={(raw) => raw.trim() === '' || /^\d{1,2}$/.test(raw.trim())}
                onCommit={(raw) => {
                  const next = Array.from({ length: 6 }, (_, j) => (j === i ? (raw.trim() === '' ? null : Number(raw)) : v.rolls[j] ?? null));
                  onChange(rollsChanges(next.filter((x): x is number => x !== null)));
                }}
              />
            ))}
          </div>
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              if (v.rolls.length && !window.confirm('Neu würfeln? Die bisherigen Würfe werden ersetzt (zugeordnete Werte bleiben stehen).')) return;
              const r = Array.from({ length: 6 }, () => roll4d6(Math.random));
              setDice(r.map((x) => x.dice));
              onChange(rollsChanges(r.map((x) => x.total)));
            }}
          >
            {v.rolls.length ? 'Neu würfeln (4W6)' : 'Würfeln (4W6, niedrigster fällt weg)'}
          </button>
          {dice.length > 0 && <p className="quiet bw-dice">{dice.map((ds) => ds.join('·')).join('   ')}</p>}
          <p className="quiet">Echte Würfe gehen auch: oben eintragen, dann unten zuordnen.</p>
        </div>
      )}

      <div className="bw-scores">
        {ABILITY_KEYS.map((k) => (
          <label key={k} className="bw-score">
            <span>{label(k)}</span>
            {scoreInput(k)}
            <span className="bw-score-total">Gesamt {d.abilities[k].total ?? '–'}</span>
          </label>
        ))}
      </div>

      {hints.map((h) => (
        <p key={h} className="bw-note">
          {h}
        </p>
      ))}

      {bgChoice && (
        <section className="bw-card bw-card-plain">
          <h3>Attributswerte ({d.background!.title})</h3>
          <ChoiceField c={bgChoice} onChange={onChange} onLink={onLink} />
        </section>
      )}

      <h3 className="bw-h">Rechentafel</h3>
      {ABILITY_KEYS.map((k) => {
        const a = d.abilities[k];
        const field = findField(fields, k, [short(k), label(k)]);
        const ownValue = field ? own[field.id] : undefined;
        const ownText = typeof ownValue === 'number' || typeof ownValue === 'string' ? String(ownValue) : '';
        return (
          <details key={k} className="bw-calc">
            <summary>
              <span>{label(k)}</span>
              <strong>{ownText || (a.total ?? '–')}</strong>
              <span className="quiet">{a.mod === null ? '' : signed(a.mod)}</span>
            </summary>
            <dl>
              <div>
                <dt>Grundwert</dt>
                <dd>{a.base ?? '–'}</dd>
              </div>
              {a.bonuses.map((b, i) => (
                <div key={i}>
                  <dt>{b.title}</dt>
                  <dd>{signed(b.amount)}</dd>
                </div>
              ))}
              <div>
                <dt>Zusatzbonus</dt>
                <dd>
                  <SheetInput className="bw-num" value={a.other ? String(a.other) : ''} label={`Zusatzbonus ${label(k)}`} placeholder="0" inputMode="numeric" accept={(raw) => raw.trim() === '' || /^[-+−]?\d{1,2}$/.test(raw.trim())} onCommit={(raw) => onChange(abilityBonusChanges(k, Number(raw.trim().replace('−', '-') || 0)))} />
                </dd>
              </div>
              <div>
                <dt>Gesamt (Regel)</dt>
                <dd>
                  {a.total ?? '–'} {a.total !== null && a.total > a.max ? `(über ${a.max})` : ''}
                </dd>
              </div>
              {field && fieldSet && (
                <div>
                  <dt>Wert überschreiben</dt>
                  <dd>
                    <SheetInput className="bw-num" value={ownText} label={`${label(k)} überschreiben`} placeholder="–" inputMode="numeric" onCommit={(raw) => onChange(valueChanges(fieldSet, e, field, raw.trim(), sheetD))} />
                  </dd>
                </div>
              )}
            </dl>
          </details>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- 5. Ausrüstung

function EquipmentStep({ d, e, lookup, onChange }: Omit<StepProps, 'rules' | 'onLink'>) {
  const view = viewOf(e);
  const gp = view.state['gp'];
  return (
    <div className="bw-step">
      {d.equipment.length === 0 && <p className="quiet">Klasse und Hintergrund geben hier keine Startausrüstung vor.</p>}
      {d.equipment.map((eq) => (
        <section key={eq.source} className="bw-card bw-card-plain">
          <h3>Startausrüstung: {lookup.page(eq.source)?.title ?? eq.source}</h3>
          <div className="bw-radios" role="radiogroup">
            {eq.options.map((o) => (
              <label key={o.id} className={eq.pick === o.id ? 'bw-radio bw-on' : 'bw-radio'}>
                <input type="radio" name={`eq-${eq.source}`} checked={eq.pick === o.id} onChange={() => onChange(equipChanges(lookup, e, eq.source, o.id))} />
                <span>{o.label}</span>
              </label>
            ))}
            <label className={eq.pick === null ? 'bw-radio bw-on' : 'bw-radio'}>
              <input type="radio" name={`eq-${eq.source}`} checked={eq.pick === null} onChange={() => onChange(equipChanges(lookup, e, eq.source, null))} />
              <span>Später entscheiden</span>
            </label>
          </div>
        </section>
      ))}
      <h3 className="bw-h">Aktuelles Inventar ({view.inventory.length})</h3>
      {view.inventory.length === 0 ? (
        <p className="quiet">Noch nichts im Inventar.</p>
      ) : (
        <ul className="bw-inv">
          {view.inventory.map((it) => (
            <li key={it.id}>
              <span>{it.name || 'Ohne Namen'}</span>
              <span className="quiet">
                {it.qty > 1 ? `× ${it.qty}` : ''}
                {it.equipped ? ' · angelegt' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {typeof gp === 'number' && gp > 0 && <p className="bw-line">Gold: {gp} GM</p>}
      <p className="quiet">Gegenstände und Münzen lassen sich danach im Bogen unter „Inventar“ ändern.</p>
    </div>
  );
}

// ---------------------------------------------------------------- Was nun

function DoneStep({ d, onGo, onFinish }: { d: Derived; onGo: (s: WizardStep) => void; onFinish: () => void }) {
  const open = openChoices(d);
  const basics = missingBasics(d);
  const sense = d.senses.map((s) => `${SENSES.find((x) => x.key === s.sense)?.label ?? s.sense} ${String(s.meters).replace('.', ',')} m`);
  return (
    <div className="bw-step">
      <h2>{[d.identity.species, d.identity.class].filter(Boolean).join(' ') || 'Noch ohne Klasse'}</h2>
      <div className="bw-hp">
        <div>
          <span>TP</span>
          <strong>{d.hp.max || '–'}</strong>
        </div>
        <div>
          <span>RK</span>
          <strong>{typeof d.values.ac === 'number' ? d.values.ac : '–'}</strong>
        </div>
        <div>
          <span>Bewegung</span>
          <strong>{speedText(d.speed) || '–'}</strong>
        </div>
      </div>
      {sense.length > 0 && <p className="bw-line">Sinne: {sense.join(', ')}</p>}
      {open.length + basics.length > 0 ? (
        <>
          <h3 className="bw-h">Noch offen ({open.length + basics.length})</h3>
          <ul className="bw-open-list">
            {basics.map((b) => (
              <li key={b.step}>
                <button type="button" className="bw-row" onClick={() => onGo(b.step)}>
                  <span className="bw-row-main">
                    <span className="bw-row-title">{b.label}</span>
                    <span className="bw-row-sub">{WIZARD_STEPS.find((s) => s.key === b.step)?.short} · noch nicht gewählt</span>
                  </span>
                  <ChevronRight size={18} aria-hidden />
                </button>
              </li>
            ))}
            {open.map((c) => (
              <li key={c.path}>
                <button type="button" className="bw-row" onClick={() => onGo(wizardStepOf(c.step))}>
                  <span className="bw-row-main">
                    <span className="bw-row-title">{c.choice.label || 'Wahl'}</span>
                    <span className="bw-row-sub">
                      {WIZARD_STEPS.find((s) => s.key === wizardStepOf(c.step))?.short} · noch {c.missing}
                    </span>
                  </span>
                  <ChevronRight size={18} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <p className="quiet">Nichts ist Pflicht – Offenes lässt sich jederzeit nachholen („Charakter bearbeiten“ im Bogen).</p>
        </>
      ) : (
        <p className="bw-line">Alle Wahlen sind getroffen.</p>
      )}
      {d.hints.length > 0 && (
        <details className="bw-later">
          <summary>Hinweise ({d.hints.length})</summary>
          <ul>
            {d.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </details>
      )}
      {d.orphaned.length > 0 && <p className="quiet">{d.orphaned.length === 1 ? 'Eine frühere Wahl ist gespeichert, gilt gerade aber nicht' : `${d.orphaned.length} frühere Wahlen sind gespeichert, gelten gerade aber nicht`} (z. B. nach einem Klassenwechsel). Wählst du wieder wie vorher, gelten sie wieder.</p>}
      <div className="bw-actions">
        <button type="button" className="main-btn" onClick={onFinish}>
          Zum Bogen
        </button>
      </div>
      <p className="quiet">Deine Figur sieht der Spielleiter in Weltwerk unter „Gruppe“.</p>
    </div>
  );
}
