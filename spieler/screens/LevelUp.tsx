/**
 * Aufstiegsassistent der Spieler-App (Vorbild D&D Beyond): Schritte Klasse (erhöhen oder weitere Klasse) · Trefferpunkte
 * (immer würfeln oder echten Wurf eintragen) · Merkmale (Karten mit Wahlen, Unterklasse, Attributswerterhöhung/Talent) ·
 * Zauber (src/sheet/SpellPicker, nur die Klasse der Stufe) · Zusammenfassung; „Abbrechen“ nimmt die Stufe zurück.
 * Rechnet nicht (domain/levelUp), schreibt jede Eingabe sofort.
 *
 * Bewegung nach F0 (docs/charakterbau.md, „Feinschliff“): Schrittwechsel `.anim-step`/`.anim-step-back` (nur der Inhalt),
 * Zähler `.anim-pop`, „!“ verschwindet mit `.anim-out`, der Würfel rollt etwa 400 ms. Keine eigenen Dauern.
 *
 * Vertrag: docs/charakterbau.md („Aufstieg, Klassenkombination, Zauber“, 2 und 6; „Feinschliff“, UI-A). Besitzer: UI-A.
 */
import '../levelup.css';
import { ChevronDown, ChevronLeft, ChevronRight, Dices, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { B, buildView } from '../../src/domain/build';
import { choiceChanges, deriveCharacter, type ChoiceState, type Derived } from '../../src/domain/character';
import type { CharEntries } from '../../src/domain/charDoc';
import { finishLevelUpChanges, hpRollChanges, levelUpClassOptions, levelUpPlan, rollHitDie, undoFinishedLevelChanges, addLevelChanges, withHpFollow, type LevelUpClassOption, type LevelUpPlan, type LevelUpStep } from '../../src/domain/levelUp';
import type { CharacterFieldSet } from '../../src/domain/playerProtocol';
import { playerRuleLine } from '../../src/domain/rulesClient';
import type { RulesLookup } from '../../src/domain/rulesPackage';
import type { CharChanges } from '../../src/domain/sheet';
import { spellGroups } from '../../src/domain/spellPick';
import { PulseCount, SpellPicker } from '../../src/sheet/SpellPicker';
import type { LocalChar } from '../charStore';
import type { RulesView } from '../rulesCache';
import { BuildCard } from './BuildParts';
import { PagePreview, PageText } from './RuleText';

export interface LevelUpProps {
  char: LocalChar;
  rules: RulesView;
  /** Neue Stufe (levelUp.levelUpTo) bzw. die angefangene, noch nicht fertige Stufe. */
  to: number;
  onChange: (changes: CharChanges) => void;
  /** Fertig bzw. abgebrochen (nach undoLastLevelChanges) – zurück zum Bogen. */
  onClose: () => void;
  /** Feldliste „Spielerfigur“ – für „Fertig“ (volle TP folgen dem neuen Höchstwert). */
  fieldSet?: CharacterFieldSet | null;
}

const reducedMotion = (): boolean => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

export function LevelUp(props: LevelUpProps) {
  const lookup = props.rules.lookup;
  if (!lookup) {
    return (
      <section className="center create lu-none">
        <h1>Aufstieg auf Stufe {props.to}</h1>
        <p className="lead">Das Regelwerk wird geladen … Ohne Regelwerk geht der Aufstieg nicht – der Bogen bleibt von Hand beschreibbar.</p>
        <button type="button" className="text-btn" onClick={props.onClose}>
          Zum Bogen
        </button>
      </section>
    );
  }
  return <Wizard {...props} lookup={lookup} />;
}

/** Einträge ohne die neue Stufe – für die Klassenliste („Magier 3 → 4“ statt schon 4). */
function withoutLevel(e: CharEntries, n: number): CharEntries {
  const key = B.level(n);
  if (!(key in e)) return e;
  const out: CharEntries = { ...e };
  delete out[key];
  return out;
}

function Wizard({ char, rules, to, onChange, onClose, fieldSet, lookup }: LevelUpProps & { lookup: RulesLookup }) {
  const e = char.e;
  const d = useMemo(() => deriveCharacter(lookup, e), [lookup, e]);
  const plan = useMemo(() => levelUpPlan(lookup, e, to), [lookup, e, to]);
  const before = useMemo(() => deriveCharacter(lookup, withoutLevel(e, to)), [lookup, e, to]);
  const [step, setStep] = useState<LevelUpStep>(plan.cls ? 'hp' : 'class');
  const [dir, setDir] = useState<'next' | 'back'>('next');
  const [link, setLink] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // Stand die Stufe beim Öffnen schon (vom Spielleiter angelegt oder früher angefangen), nimmt „Abbrechen“ sie nie
  // zurück – nur was dieser Aufstieg selbst angelegt hat.
  const [existed] = useState(() => buildView(char.e).levels.length >= to);

  // Fällt „Zauber“ weg (andere Klasse gewählt), steht man auf dem nächsten Schritt.
  const steps = plan.steps;
  const index = Math.max(0, steps.findIndex((s) => s.key === step));
  const current = steps[index]?.key ?? 'class';
  useEffect(() => {
    if (current !== step) setStep(current);
  }, [current, step]);

  // Nach jedem Schrittwechsel an den Anfang (Schrittleiste: der gewählte Schritt bleibt sichtbar).
  const stepsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    const bar = stepsRef.current;
    const on = bar?.querySelector<HTMLElement>('[aria-current="step"]');
    if (on && bar) bar.scrollTo({ left: bar.scrollLeft + on.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - on.offsetWidth) / 2, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [current]);

  const go = (key: LevelUpStep) => {
    const i = steps.findIndex((s) => s.key === key);
    if (i < 0 || key === current) return;
    setDir(i > index ? 'next' : 'back');
    setStep(key);
  };
  const prev = steps[index - 1] ?? null;
  const next = steps[index + 1] ?? null;
  const started = !existed && plan.cls !== null && buildView(e).levels.length === to;

  const cancel = () => {
    // Der TP-Vorrat folgte schon dem Wurf – beim Zurücknehmen folgt er wieder zurück (36/36 → 30/30).
    if (started) onChange(undoFinishedLevelChanges(lookup, fieldSet?.fields ?? [], e));
    onClose();
  };
  const finish = () => {
    const done = finishLevelUpChanges(fieldSet?.fields ?? [], d, e);
    if (Object.keys(done).length) onChange(done);
    onClose();
  };

  const body = (() => {
    switch (current) {
      case 'class':
        return (
          <ClassStep
            lookup={lookup}
            before={before}
            plan={plan}
            to={to}
            onPick={(cls) => {
              onChange(addLevelChanges(e, cls, to));
            }}
            onLink={setLink}
          />
        );
      case 'hp':
        return <HpStep plan={plan} e={e} onChange={(c) => onChange(withHpFollow(lookup, fieldSet?.fields ?? [], e, c))} />;
      case 'features':
        return <FeatureStep plan={plan} d={d} rules={rules} onChange={onChange} onLink={setLink} />;
      case 'spells':
        return <SpellStep plan={plan} d={d} rules={rules} lookup={lookup} onChange={onChange} onLink={setLink} />;
      case 'summary':
        return <SummaryStep plan={plan} steps={steps} onGo={go} />;
    }
  })();

  return (
    <section className="bw lu">
      <header className="bw-head lu-head">
        <div className="bw-head-main">
          <span className="lu-title">Aufstieg auf Stufe {to}</span>
          <span className="bw-ident">{plan.cls ? `${plan.cls.title} ${plan.cls.classLevel}${plan.cls.newClass ? ' · neue Klasse' : ''}` : 'Klasse wählen'}</span>
        </div>
        {asking ? (
          <span className="lu-ask anim-in">
            <span>{started ? `Stufe ${to} zurücknehmen?` : 'Aufstieg abbrechen?'}</span>
            <button type="button" className="text-btn" onClick={() => setAsking(false)}>
              Nein
            </button>
            <button type="button" className="text-btn lu-ask-yes" onClick={cancel}>
              Ja
            </button>
          </span>
        ) : (
          <button type="button" className="text-btn bw-to-sheet" onClick={() => (started ? setAsking(true) : onClose())}>
            Abbrechen
          </button>
        )}
      </header>

      <nav className="bw-steps lu-steps" aria-label="Schritte" ref={stepsRef}>
        {steps.map((s, i) => (
          <button key={s.key} type="button" className={s.key === current ? 'bw-on' : ''} aria-current={s.key === current ? 'step' : undefined} disabled={!plan.cls && s.key !== 'class'} onClick={() => go(s.key)}>
            <span className="lu-step-n">{i + 1}</span>
            {s.label}
            {s.key !== 'summary' && <Bang open={s.open} />}
          </button>
        ))}
      </nav>

      <div className="bw-body lu-body">
        <div key={current} className={dir === 'next' ? 'anim-step' : 'anim-step-back'}>
          {body}
        </div>
      </div>

      <footer className="bw-nav lu-nav">
        <button type="button" className="bw-arrow" disabled={!prev} onClick={() => prev && go(prev.key)}>
          <ChevronLeft size={18} aria-hidden />
          {prev?.label ?? ''}
        </button>
        {next ? (
          <button type="button" className="bw-arrow lu-next" disabled={!plan.cls} onClick={() => go(next.key)}>
            {next.label}
            <ChevronRight size={18} aria-hidden />
          </button>
        ) : (
          <button type="button" className="main-btn lu-done" onClick={finish}>
            Fertig – zum Bogen
          </button>
        )}
      </footer>

      {link && <PagePreview rules={rules} page={link} onLink={setLink} onClose={() => setLink(null)} />}
    </section>
  );
}

// ---------------------------------------------------------------- Kleinigkeiten

/** „!“ an einem Schritt; wird es erfüllt, blendet es kurz aus (`.anim-out`), statt einfach zu verschwinden. */
function Bang({ open }: { open: number }) {
  const [leaving, setLeaving] = useState(false);
  const was = useRef(open);
  useEffect(() => {
    if (was.current > 0 && open === 0) {
      setLeaving(true);
      const t = window.setTimeout(() => setLeaving(false), 200);
      was.current = open;
      return () => window.clearTimeout(t);
    }
    was.current = open;
    return undefined;
  }, [open]);
  if (open > 0)
    return (
      <span className="bw-bang" aria-label={open === 1 ? '1 offen' : `${open} offen`}>
        !
      </span>
    );
  if (leaving)
    return (
      <span className="bw-bang anim-out" aria-hidden>
        !
      </span>
    );
  return null;
}

/** Zähler „1/2 gewählt“ wie in der Zauberwahl (PulseCount: `.anim-pop`, kurz gold, wenn er voll wird). */
function Counter({ done, total, label }: { done: number; total: number; label: string }) {
  return <PulseCount text={`${label} ${done}/${total}`} full={total > 0 && done >= total} className="lu-count" />;
}

// ---------------------------------------------------------------- 1. Klasse

function ClassRow({ o, on, to, onPick, onLink }: { o: LevelUpClassOption; on: boolean; to: number; onPick: () => void; onLink: () => void }) {
  const sub = o.current > 0 ? `Stufe ${o.current} → ${o.current + 1}` : `neue Klasse · Charakterstufe ${to}`;
  return (
    <li className={`lu-class${on ? ' lu-on' : ''}`}>
      <button type="button" className="bw-row lu-class-row" aria-pressed={on} onClick={onPick}>
        <span className="bw-row-main">
          <span className="bw-row-title">{o.title}</span>
          <span className="bw-row-sub">
            {sub}
            {o.hitDie > 0 ? ` · Trefferwürfel W${o.hitDie}` : ''}
          </span>
        </span>
        {on && <span className="lu-check anim-pop">gewählt</span>}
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
      <button type="button" className="rt-link lu-look" onClick={onLink}>
        Ansehen
      </button>
    </li>
  );
}

function ClassStep({ lookup, before, plan, to, onPick, onLink }: { lookup: RulesLookup; before: Derived; plan: LevelUpPlan; to: number; onPick: (cls: string) => void; onLink: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const chosen = plan.cls?.page ?? null;
  const all = useMemo(() => levelUpClassOptions(lookup, before, query), [lookup, before, query]);
  const mine = all.filter((o) => o.group === 'mine');
  const others = all.filter((o) => o.group !== 'mine');
  // Weitere Klassen aufgeklappt, wenn eine gewählt ist oder gesucht wird.
  const [more, setMore] = useState(() => chosen !== null && !mine.some((o) => o.page === chosen));
  const groups = [...new Set(others.map((o) => o.group))];
  return (
    <div className="bw-step lu-step">
      <h2>Welche Klasse steigt auf?</h2>
      <p className="bw-summary">Eine deiner Klassen erhöhen oder eine weitere Klasse dazunehmen. Du kannst die Wahl hier jederzeit tauschen.</p>
      {mine.length > 0 && (
        <>
          <h3 className="bw-h">Deine Klassen</h3>
          <ul className="lu-list">
            {mine.map((o) => (
              <ClassRow key={o.page} o={o} on={o.page === chosen} to={to} onPick={() => onPick(o.page)} onLink={() => onLink(o.page)} />
            ))}
          </ul>
        </>
      )}
      <button type="button" className="lu-more-btn" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
        Weitere Klasse hinzufügen
      </button>
      <div className="anim-fold" data-open={more || undefined}>
        <div>
          <p className="bw-summary lu-mc-note">Klassenkombination: Du bekommst nur einen Teil der Übungen der neuen Klasse. Voraussetzungen stehen als Hinweis dabei – nichts ist gesperrt.</p>
          <label className="bw-search">
            <Search size={16} aria-hidden />
            <input type="search" placeholder="Klasse suchen" value={query} onChange={(ev) => setQuery(ev.target.value)} aria-label="Klasse suchen" />
          </label>
          {others.length === 0 && <p className="quiet bw-empty">{query ? 'Keine Klasse gefunden.' : 'Das Regelwerk hat keine weitere Klasse.'}</p>}
          {groups.map((g) => (
            <div key={g} className="bw-group">
              {groups.length > 1 && <h3>{g}</h3>}
              <ul className="lu-list">
                {others
                  .filter((o) => o.group === g)
                  .map((o) => (
                    <ClassRow key={o.page} o={o} on={o.page === chosen} to={to} onPick={() => onPick(o.page)} onLink={() => onLink(o.page)} />
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      {plan.multiclass && plan.cls && (
        <div className="lu-panel anim-in" key={plan.cls.page}>
          <h3 className="bw-h">{plan.cls.title} als weitere Klasse</h3>
          <p className="bw-line">{plan.multiclass.gains.join(' · ')}</p>
          {plan.multiclass.hints.map((h) => (
            <p key={h} className="lu-hint">
              {h}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 2. Trefferpunkte

/** Würfel mit kurzem Rollen (F0: etwa 400 ms, Schritte von 70 ms), danach das Ergebnis mit `.anim-pop`. */
function useDice(): { face: number | null; rolling: boolean; roll: (die: number, done: (n: number) => void) => void } {
  const [face, setFace] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearInterval(timer.current), []);
  const roll = (die: number, done: (n: number) => void) => {
    // Das Ergebnis gilt sofort (auch wenn der Schritt während des Rollens verlassen wird); nur die Anzeige rollt.
    const result = rollHitDie(die, Math.random);
    done(result);
    if (reducedMotion()) {
      setFace(null);
      return;
    }
    window.clearInterval(timer.current);
    setRolling(true);
    let ticks = 0;
    timer.current = window.setInterval(() => {
      ticks += 1;
      if (ticks >= 6) {
        window.clearInterval(timer.current);
        setRolling(false);
        setFace(null);
        return;
      }
      setFace(rollHitDie(die, Math.random));
    }, 70);
  };
  return { face, rolling, roll };
}

const signedPart = (n: number): string => (n >= 0 ? `+ ${n}` : `− ${-n}`);

function HpStep({ plan, e, onChange }: { plan: LevelUpPlan; e: CharEntries; onChange: (c: CharChanges) => void }) {
  const { die, roll, con, gain } = plan.hp;
  const dice = useDice();
  const [raw, setRaw] = useState(roll === null ? '' : String(roll));
  const [popKey, setPopKey] = useState(0);
  useEffect(() => {
    if (!dice.rolling) setRaw(roll === null ? '' : String(roll));
  }, [roll, dice.rolling]);
  const save = (n: number | null) => {
    onChange(hpRollChanges(e, plan.level, n));
    setPopKey((k) => k + 1);
  };
  const shown = dice.rolling ? dice.face : roll;
  const base = roll === null ? null : Math.max(1, roll + con);
  const hpLine = plan.summary.find((s) => s.startsWith('TP '));
  return (
    <div className="bw-step lu-step">
      <h2>Trefferpunkte</h2>
      <p className="bw-summary">
        {plan.cls?.title}: Trefferwürfel W{die || '?'}. Würfle ihn hier oder trage deinen echten Wurf ein – dazu kommt dein Konstitutionsmodifikator ({signedPart(con).replace(' ', '')}), mindestens 1.
      </p>
      <div className="lu-hp">
        <div className={`lu-die${dice.rolling ? ' lu-rolling' : ''}`} aria-hidden={dice.rolling || undefined}>
          <span key={dice.rolling ? 'r' : `v${popKey}`} className={dice.rolling ? 'lu-die-face' : 'lu-die-face anim-pop'}>
            {shown ?? '–'}
          </span>
          <span className="lu-die-label">W{die || '?'}</span>
        </div>
        <div className="lu-hp-side">
          <button type="button" className="main-btn lu-roll" disabled={die <= 0 || dice.rolling} onClick={() => dice.roll(die, (n) => save(n))}>
            <Dices size={18} aria-hidden />
            {roll === null ? `Würfeln (1W${die || '?'})` : 'Neu würfeln'}
          </button>
          <label className="lu-real">
            <span>Echter Wurf</span>
            <input
              type="text"
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              placeholder={`1–${die || '?'}`}
              value={dice.rolling ? '' : raw}
              disabled={dice.rolling}
              onChange={(ev) => {
                const v = ev.target.value.replace(/[^0-9]/g, '').slice(0, 3);
                setRaw(v);
                save(v === '' ? null : Number(v));
              }}
            />
          </label>
        </div>
      </div>
      {/* Nur das Ergebnis wird angesagt, nicht die rollenden Zahlen. */}
      <div role="status">
        {roll !== null && base !== null && !dice.rolling && (
          <p key={`sum${popKey}`} className="lu-hp-sum anim-in">
            {roll} {signedPart(con)} = <strong>{base}</strong>
            {gain !== null && gain !== base && <span className="lu-hp-extra"> · zusammen mit weiteren Boni (z. B. Merkmale) {gain >= 0 ? `+${gain}` : gain} TP</span>}
          </p>
        )}
      </div>
      {hpLine && <p className="bw-line">{hpLine}</p>}
      {plan.hints
        .filter((h) => h.startsWith('Wurf '))
        .map((h) => (
          <p key={h} className="lu-hint">
            {h}
          </p>
        ))}
    </div>
  );
}

// ---------------------------------------------------------------- 3. Merkmale

const isOpenChoice = (c: ChoiceState): boolean => c.missing > 0 && !c.choice.optional;

/** Unterklasse setzen: choiceChanges schreibt unter `sub/<Klasse>` die Kennung als Text. */
const subclassChanges = (c: ChoiceState, id: string | null): CharChanges => choiceChanges(c.path, id ? [id] : []);

function SubclassPick({ c, rules, onChange, onLink }: { c: ChoiceState; rules: RulesView; onChange: (ch: CharChanges) => void; onLink: (id: string) => void }) {
  const picked = c.picked[0] ?? null;
  return (
    <section className="lu-panel lu-sub">
      <div className="lu-sub-head">
        <h3 className="bw-h">Unterklasse</h3>
        <Bang open={isOpenChoice(c) ? 1 : 0} />
      </div>
      {c.options.length === 0 && <p className="quiet">Das Regelwerk hat für diese Klasse noch keine Unterklasse.</p>}
      <ul className="lu-list">
        {c.options.map((o) => {
          const p = o.page ? rules.lookup?.page(o.page) : null;
          const info = (p ? p.summary || playerRuleLine(p) : '') || o.note || '';
          const on = o.id === picked;
          return (
            <li key={o.id} className={`lu-class${on ? ' lu-on' : ''}`}>
              <button type="button" className="bw-row lu-class-row" aria-pressed={on} onClick={() => onChange(subclassChanges(c, on ? null : o.id))}>
                <span className="bw-row-main">
                  <span className="bw-row-title">{o.label}</span>
                  {info && <span className="lu-sub-info">{info}</span>}
                  {o.hint && <span className="lu-hint">{o.hint}</span>}
                </span>
                {on && <span className="lu-check anim-pop">gewählt</span>}
              </button>
              {o.page && (
                <button type="button" className="rt-link lu-look" onClick={() => onLink(o.page!)}>
                  Ansehen
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function FeatureStep({ plan, d, rules, onChange, onLink }: { plan: LevelUpPlan; d: Derived; rules: RulesView; onChange: (c: CharChanges) => void; onLink: (id: string) => void }) {
  const sub = plan.subclass;
  const cards = plan.cards.filter((c) => !(sub && c.builtin && c.choices.length === 1 && c.choices[0]?.path === sub.path));
  const all = [...plan.choices, ...(sub ? [sub] : [])].filter((c) => !c.choice.optional);
  const done = all.filter((c) => !isOpenChoice(c)).length;
  return (
    <div className="bw-step lu-step">
      <div className="lu-step-head">
        <h2>Neu auf dieser Stufe</h2>
        {all.length > 0 && <Counter done={done} total={all.length} label="Wahlen" />}
      </div>
      {sub && <SubclassPick c={sub} rules={rules} onChange={onChange} onLink={onLink} />}
      {cards.length === 0 && !sub && <p className="quiet">Auf dieser Stufe kommt kein neues Merkmal dazu – nur Trefferpunkte{plan.summary.some((s) => s.startsWith('Übungsbonus') && s.includes('→')) ? ' und Übungsbonus' : ''}.</p>}
      <div className="lu-cards">
        {cards.map((card) => (
          <div key={card.key} className="anim-in">
            <BuildCard card={card} rules={rules} d={d} onChange={onChange} onLink={onLink} />
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 4. Zauber

function SpellStep({ plan, d, rules, lookup, onChange, onLink }: { plan: LevelUpPlan; d: Derived; rules: RulesView; lookup: RulesLookup; onChange: (c: CharChanges) => void; onLink: (id: string) => void }) {
  const groups = useMemo(() => spellGroups(d, lookup), [d, lookup]);
  const total = plan.spells.reduce((n, c) => n + c.count, 0);
  const picked = plan.spells.reduce((n, c) => n + Math.min(c.count, c.picked.length), 0);
  return (
    <div className="bw-step lu-step">
      <div className="lu-step-head">
        <h2>Zauber</h2>
        {total > 0 && <Counter done={picked} total={total} label="Neu" />}
      </div>
      <p className="bw-summary">Die ganze Liste deiner Klasse – oben stehen die Zähler, auch für das, was diese Stufe neu bringt.</p>
      <SpellPicker groups={groups} only={plan.cls?.page} onChange={onChange} onLink={onLink} text={(page) => <PageText rules={rules} page={page} onLink={onLink} />} />
    </div>
  );
}

// ---------------------------------------------------------------- 5. Zusammenfassung

function SummaryStep({ plan, steps, onGo }: { plan: LevelUpPlan; steps: LevelUpPlan['steps']; onGo: (s: LevelUpStep) => void }) {
  const open = steps.filter((s) => s.key !== 'summary' && s.open > 0);
  const hints = plan.hints.filter((h) => !h.startsWith('Wurf '));
  return (
    <div className="bw-step lu-step">
      <h2>Stufe {plan.level}</h2>
      {plan.cls && (
        <p className="lu-sum-class">
          {plan.cls.title} {plan.cls.classLevel}
          {plan.cls.newClass ? ' · neue Klasse' : ''}
        </p>
      )}
      <ul className="lu-sum">
        {plan.summary.map((s, i) => (
          <li key={s} className="anim-in" style={{ animationDelay: `calc(var(--dur-fast) * ${Math.min(i, 6) / 4})` }}>
            {s}
          </li>
        ))}
      </ul>
      {open.length > 0 && (
        <>
          <h3 className="bw-h">Noch offen</h3>
          <ul className="lu-open">
            {open.map((s) => (
              <li key={s.key}>
                <button type="button" className="lu-open-row" onClick={() => onGo(s.key)}>
                  <span className="bw-bang">!</span>
                  {s.key === 'hp' ? 'Trefferpunkte: Wurf fehlt' : `${s.label}: ${s.open === 1 ? '1 offene Wahl' : `${s.open} offene Wahlen`}`}
                  <ChevronRight size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <p className="bw-line">Du kannst trotzdem fertig werden – Offenes bleibt im Bogen unter „Charakterbau“ stehen.</p>
        </>
      )}
      {hints.length > 0 && (
        <ul className="lu-hints">
          {hints.map((h) => (
            <li key={h} className="lu-hint">
              {h}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
