/**
 * Seitenfenster eines Angriffs (Vorbild): Art, angelegt, geübt, Reichweite, Treffer und Schaden (antippen würfelt),
 * Eigenschaften, Meisterschaft, Gewicht, Kosten, Hinweise, Regeltext; bei Waffen aus dem Inventar Anlegen/Ablegen,
 * Verschieben (in einen Behälter) und Entfernen. Dazu `OwnPanel`: eigene Angriffe, Aktionen und Zauber von Hand anlegen und ändern (Name, Text, Werte) – wird
 * von den Reitern Aktionen und Zauber selbst geöffnet (eigene Einträge haben keine Seite).
 */
import { useMemo, useState, type ReactNode } from 'react';
import { ABILITIES, itemChanges, removeItemChanges, type RollMode } from '../../domain/sheet';
import {
  addOwnChanges,
  damageRollExpr,
  hitRollExpr,
  OWN_KINDS,
  ownAttackRow,
  ownAbilityChanges,
  ownChanges,
  ownEntries,
  ownSpellRow,
  playCtx,
  removeOwnChanges,
  type OwnEntry,
  type OwnKey,
  type OwnKind,
} from '../../domain/sheetActions';
import { containerChoices, critDamage, formatKg, itemPlayChanges, type AttackRow } from '../../domain/sheetPlay';
import { canCrit, effectRolls, gainKind, type EffectRoll } from '../../domain/sheetRolls';
import { ACTIVATIONS, RESTS } from '../../domain/ruleBlocks';
import { Panel } from '../parts/Panel';
import { Boxes, restLabel, SignMark } from '../parts/common';
import type { PanelProps, SheetCtx } from '../parts/types';
import { SheetInput } from '../SheetInput';
import { CastBox } from './SpellPanel';

export function AttackPanel({ s, req }: PanelProps<'attack'>) {
  // Die Reihenfolge ändert sich beim Anlegen/Ablegen (Angelegtes zuerst) – das Fenster bleibt beim gewählten Angriff.
  const attacks = s.play.combat.attacks;
  const [ident] = useState(() => attackIdent(attacks[req.index]));
  const a = attacks.find((x) => attackIdent(x) === ident) ?? null;
  const [confirm, setConfirm] = useState(false);
  if (!a) {
    return (
      <Panel title="Angriff" onClose={s.close}>
        <p className="cs-muted">Diesen Angriff gibt es nicht mehr.</p>
      </Panel>
    );
  }
  const inv = a.itemId ? s.play.inventory.rows.find((r) => r.item.id === a.itemId) ?? null : null;
  const isSpell = a.kindLabel === 'Zaubertrick' && a.page !== null && s.rules?.page(a.page)?.spell !== undefined;
  return (
    <Panel title={a.name} sub={a.kindLabel} onClose={s.close}>
      <div className="cs-act-panel">
        <AttackRolls s={s} row={a} />

        {inv && (
          <div className="cs-act-toggles">
            <Toggle on={inv.item.equipped} label="Angelegt" readOnly={s.readOnly} onChange={(on) => s.commit(itemChanges(inv.item.id, { equipped: on }))} />
            {containerChoices(s.play.inventory.rows, inv.item.id).length > 0 && (
              <label className="cs-act-move">
                <span>Verschieben in</span>
                <select
                  className="cs-field cs-inv-select"
                  value={inv.container ?? ''}
                  disabled={s.readOnly}
                  onChange={(ev) => {
                    const to = ev.target.value || null;
                    s.commit(itemPlayChanges(inv.item.id, { container: to }));
                    // In einem Behälter ist die Waffe kein Angriff mehr – das Fenster schließt.
                    if (to) s.close();
                  }}
                >
                  <option value="">am Körper</option>
                  {containerChoices(s.play.inventory.rows, inv.item.id).map((c) => (
                    <option key={c.item.id} value={c.item.id}>
                      {c.item.name || 'Behälter'}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        <dl className="cs-act-facts">
          <Fact label="Art">{a.kindLabel}</Fact>
          {a.itemId && <Fact label="Geübt">{a.proficient ? 'ja' : 'nein'}</Fact>}
          <Fact label="Reichweite">{a.range}</Fact>
          <Fact label="Treffer/SG">{a.save ?? a.toHit ?? ''}</Fact>
          <Fact label="Schaden">{[a.damage, a.damageType].filter(Boolean).join(' ')}</Fact>
          <Fact label="Eigenschaften">{a.properties.join(', ')}</Fact>
          <Fact label="Meisterschaft">
            {a.mastery &&
              (a.masteryPage ? (
                <button type="button" className="cs-link cs-act-linkish" onClick={() => s.open({ kind: 'rule', page: a.masteryPage!, title: a.mastery! })}>
                  {a.mastery}
                </button>
              ) : (
                a.mastery
              ))}
          </Fact>
          {inv && <Fact label="Menge">{String(inv.item.qty)}</Fact>}
          {inv && <Fact label="Gewicht">{inv.weight !== null ? formatKg(inv.weight) : ''}</Fact>}
          {inv && <Fact label="Kosten">{inv.cost}</Fact>}
        </dl>

        {a.hints.length > 0 && (
          <ul className="cs-hints cs-act-hints">
            {a.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        )}

        {isSpell && a.page && (
          <button type="button" className="cs-btn" onClick={() => s.open({ kind: 'spell', page: a.page! })}>
            Zauber öffnen
          </button>
        )}

        <div className="cs-act-text">{a.page ? s.ruleText?.(a.page) ?? <p className="cs-muted">Kein Regeltext vorhanden.</p> : null}</div>

        {inv && !s.readOnly && (
          <div className="cs-act-danger">
            {confirm ? (
              <>
                <span className="cs-muted">Aus dem Inventar entfernen?</span>
                <button
                  type="button"
                  className="cs-btn cs-danger"
                  onClick={() => {
                    s.commit(removeItemChanges(s.entries, inv.item.id));
                    s.close();
                  }}
                >
                  Entfernen
                </button>
                <button type="button" className="cs-btn" onClick={() => setConfirm(false)}>
                  Behalten
                </button>
              </>
            ) : (
              <button type="button" className="cs-btn" onClick={() => setConfirm(true)}>
                Aus dem Inventar entfernen …
              </button>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

const attackIdent = (a: AttackRow | undefined): string => (a ? (a.itemId ? `i:${a.itemId}${a.offhand ? ':2' : ''}${a.rider ? `:${a.name}` : ''}` : `${a.kindLabel}:${a.page ?? ''}:${a.name}`) : '');

// ---------------------------------------------------------------- Kleine Bausteine (nur Teil B)

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children === '' || children === null || children === undefined || children === false) return null;
  return (
    <div className="cs-act-fact">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function Toggle({ on, label, readOnly, onChange }: { on: boolean; label: string; readOnly?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="cs-act-toggle">
      <button type="button" className={`cs-check${on ? ' cs-on' : ''}`} aria-pressed={on} aria-label={label} disabled={readOnly} onClick={() => onChange(!on)} />
      <span>{label}</span>
    </label>
  );
}

function Seg<K extends string>({ options, value, onChange, readOnly, label }: { options: readonly { key: K; label: string }[]; value: K; onChange: (k: K) => void; readOnly?: boolean; label: string }) {
  return (
    <div className="cs-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" role="radio" aria-checked={value === o.key} className={`cs-seg-btn${value === o.key ? ' cs-on' : ''}`} disabled={readOnly} onClick={() => onChange(o.key)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Würfelknöpfe eines Angriffs (Waffe, waffenlos, Zaubertrick, zusätzlicher Schaden, eigener Angriff). */
function AttackRolls({ s, row }: { s: SheetCtx; row: AttackRow }) {
  const rolls: EffectRoll[] = row.damage ? [{ text: row.damage, type: row.damageType, expr: damageRollExpr(row.damage), note: '' }] : [];
  return (
    <RollPair
      s={s}
      name={row.name}
      toHit={row.toHit}
      save={row.save}
      {...(row.roll ? { mode: row.roll } : {})}
      {...(row.critFrom !== undefined ? { critFrom: row.critFrom } : {})}
      {...(row.dieMin !== undefined ? { dieMin: row.dieMin } : {})}
      {...(row.more ? { more: row.more } : {})}
      {...(row.ammo ? { ammo: row.ammo } : {})}
      rolls={rolls}
      crits={canCrit(row)}
    />
  );
}

/**
 * Treffer/SG und jeder Schadensteil als große Würfelknöpfe oben im Fenster. Der Grund für Vorteil oder Nachteil steht
 * darunter; „kritisch“ würfelt den Schaden mit doppelten Würfeln (auch für echte Würfel am Tisch).
 */
export function RollPair({ s, name, toHit, save, mode, critFrom, dieMin, rolls, crits, more = [], ammo, damageLabel = 'Schaden' }: { /** Andere Schadenswürfe derselben Waffe (zweihändig). */ more?: NonNullable<AttackRow['more']>; ammo?: NonNullable<AttackRow['ammo']>; s: SheetCtx; name: string; toHit: string | null; save: string | null; mode?: RollMode; critFrom?: number; dieMin?: number; rolls: readonly EffectRoll[]; crits?: boolean; damageLabel?: string }) {
  const canHit = hitRollExpr(toHit) !== null;
  const min = dieMin !== undefined ? { dieMin } : {};
  // Der erste Teil gehört zum Treffer; späterer Schaden (eigener Rettungswurf, nächster Zug) wird nie verdoppelt.
  const main = rolls[0]?.note === '' ? rolls[0] : undefined;
  const critExpr = (crits ?? canHit) && main?.expr && !/Heilung/.test(main.type) ? main.expr : null;
  if (!toHit && !save && !rolls.length) return null;
  return (
    <>
      <div className="cs-act-rollpair">
        {(toHit || save) && (
          <div className="cs-act-big">
            {canHit ? (
              <button type="button" className="cs-act-roll cs-act-big-value" data-d20 onClick={() => s.attack(name, toHit, mode, { damage: critExpr, ...min, ...(ammo ? { ammo } : {}), ...(critFrom !== undefined ? { critFrom } : {}) })} aria-label={`${name}: Angriff würfeln`}>
                <span className="cs-hit">
                  {toHit}
                  <SignMark mode={mode} />
                </span>
              </button>
            ) : (
              <span className="cs-act-big-value">{save ?? toHit}</span>
            )}
            <span className="cs-act-big-label">{canHit ? 'Treffer' : 'Rettungswurf'}</span>
          </div>
        )}
        {rolls.map((r, i) => (
          <div key={i} className="cs-act-big">
            {r.expr ? (
              <button type="button" className="cs-act-roll cs-act-big-value" onClick={() => (r === main && critExpr ? s.attackDamage(name, critExpr, min) : s.roll(`${name} – ${r.type || damageLabel}${r.note ? ` (${r.note})` : ''}`, r.expr!, dieMin, { gain: gainKind(r.type) }))} aria-label={`${name}: ${r.type || damageLabel} würfeln`}>
                {r.text}
              </button>
            ) : (
              <span className="cs-act-big-value">{r.text}</span>
            )}
            <span className="cs-act-big-label">{[r.type || damageLabel, r.note].filter(Boolean).join(' – ')}</span>
          </div>
        ))}
        {more.map((x) => {
          const expr = damageRollExpr(x.damage);
          return expr ? (
            <div key={x.label} className="cs-act-big">
              <button type="button" className="cs-act-roll cs-act-big-value" onClick={() => s.attackDamage(`${name} ${x.label}`, expr, x.dieMin !== undefined ? { dieMin: x.dieMin } : {})} aria-label={`${name}: Schaden ${x.label} würfeln`}>
                {x.damage}
              </button>
              <span className="cs-act-big-label">{x.label}</span>
            </div>
          ) : null;
        })}
        {critExpr && (
          <button type="button" className="cs-link cs-act-crit" onClick={() => s.attackDamage(name, critExpr, { ...min, crit: true })}>
            kritisch: {critDamage(critExpr)}
          </button>
        )}
      </div>
      {canHit && mode?.hint && <p className="cs-hint cs-act-why">{mode.hint}</p>}
    </>
  );
}

// ---------------------------------------------------------------- Eigene Einträge von Hand

/** Welcher eigene Eintrag offen ist; id null = neu anlegen. */
export interface OwnOpen {
  id: string | null;
  kind: OwnKind;
}

const ABILITY_OPTS: readonly { key: string; label: string }[] = [{ key: '', label: 'keins' }, ...ABILITIES.map((a) => ({ key: a.key, label: a.short }))];
const SPELL_ABILITY_OPTS: readonly { key: string; label: string }[] = [{ key: '', label: 'wie die Klasse' }, ...ABILITIES.map((a) => ({ key: a.key, label: a.short }))];
const SPELL_HIT_OPTS: readonly { key: string; label: string }[] = [
  { key: '', label: 'keiner' },
  { key: 'atk', label: 'Zauberangriff' },
  ...ABILITIES.map((a) => ({ key: `save-${a.key}`, label: `Rettungswurf ${a.short}` })),
];
const LEVEL_OPTS = Array.from({ length: 10 }, (_, i) => ({ key: String(i), label: i === 0 ? 'Zaubertrick' : `${i}.` }));

const KIND_LABEL: Record<OwnKind, string> = { attack: 'Eigener Angriff', action: 'Eigene Aktion', spell: 'Eigener Zauber' };

export function OwnPanel({ s, open, onOpen, onClose }: { s: SheetCtx; open: OwnOpen; onOpen: (o: OwnOpen) => void; onClose: () => void }) {
  const owns = useMemo(() => ownEntries(s.entries), [s.entries]);
  const o = open.id ? owns.find((x) => x.id === open.id) ?? null : null;
  if (open.id === null) return <OwnNew s={s} kind={open.kind} onOpen={onOpen} onClose={onClose} />;
  if (!o) {
    return (
      <Panel title={KIND_LABEL[open.kind]} onClose={onClose}>
        <p className="cs-muted">Dieser Eintrag ist entfernt.</p>
      </Panel>
    );
  }
  return <OwnEdit s={s} o={o} onClose={onClose} />;
}

function OwnNew({ s, kind: kind0, onOpen, onClose }: { s: SheetCtx; kind: OwnKind; onOpen: (o: OwnOpen) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<OwnKind>(kind0);
  const create = () => {
    const id = s.newId();
    const c = addOwnChanges(id, kind, name);
    if (!Object.keys(c).length) return;
    s.commit(c);
    onOpen({ id, kind });
  };
  return (
    <Panel title={KIND_LABEL[kind]} sub="von Hand" onClose={onClose}>
      <form
        className="cs-act-form"
        onSubmit={(ev) => {
          ev.preventDefault();
          create();
        }}
      >
        <label className="cs-act-label">
          Name
          <input className="cs-field cs-act-input" value={name} autoFocus placeholder={kind === 'spell' ? 'Name des Zaubers' : 'Name'} onChange={(ev) => setName(ev.target.value)} enterKeyHint="done" autoComplete="off" />
        </label>
        <div className="cs-act-label">
          Art
          <Seg options={OWN_KINDS} value={kind} onChange={setKind} label="Art" />
        </div>
        <button type="submit" className="cs-btn" disabled={!name.trim()}>
          Anlegen
        </button>
      </form>
    </Panel>
  );
}

function OwnEdit({ s, o, onClose }: { s: SheetCtx; o: OwnEntry; onClose: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const ctx = playCtx(s.m);
  const ro = s.readOnly;
  const set = (k: OwnKey, v: string | number | boolean | null) => s.commit(ownChanges(o.id, { [k]: v }));
  const text = (k: OwnKey, label: string, value: string, placeholder?: string) => (
    <label className="cs-act-label">
      {label}
      <SheetInput className="cs-field cs-act-input" value={value} label={label} placeholder={placeholder} readOnly={ro} onCommit={(raw) => set(k, raw)} />
    </label>
  );
  const spell = o.kind === 'spell';
  const atkRow = spell ? null : ownAttackRow(o, ctx, s.play);
  const spRow = spell ? ownSpellRow(o, s.play.spells, ctx, s.play) : null;
  const sub = spell ? (o.level === 0 ? 'Zaubertrick · von Hand' : `${o.level}. Grad · von Hand`) : `${ACTIVATIONS.find((a) => a.key === o.activation)?.label ?? ''} · von Hand`;

  return (
    <Panel title={o.name} sub={sub} onClose={onClose}>
      <div className="cs-act-panel">
        {atkRow && (o.kind === 'attack' || atkRow.toHit || atkRow.save || atkRow.damage) && <AttackRolls s={s} row={atkRow} />}
        {spRow && <RollPair s={s} name={o.name} toHit={spRow.toHit} save={spRow.save} {...(spRow.roll ? { mode: spRow.roll } : {})} rolls={effectRolls(spRow, o.level)} damageLabel="Wirkung" />}
        {spRow && <CastBox s={s} row={spRow} ownId={o.id} />}

        {o.uses && (
          <div className="cs-act-uses cs-act-uses-panel">
            <Boxes t={o.uses} readOnly={ro} onChange={s.commit} label={o.name} />
            <span className="cs-act-rest">{restLabel(o.uses)}</span>
          </div>
        )}

        <div className="cs-act-form">
          {text('name', 'Name', o.name)}
          {!spell && (
            <div className="cs-act-label">
              Art
              <Seg options={OWN_KINDS.filter((k) => k.key !== 'spell')} value={o.kind} onChange={(k) => set('kind', k)} readOnly={ro} label="Art" />
            </div>
          )}
          {!spell && (
            <div className="cs-act-label">
              Wann
              <Seg options={ACTIVATIONS} value={o.activation} onChange={(k) => set('act', k)} readOnly={ro} label="Wann" />
            </div>
          )}

          {spell && (
            <>
              <div className="cs-act-label">
                Grad
                <Seg options={LEVEL_OPTS} value={String(o.level)} onChange={(k) => set('lvl', Number(k))} readOnly={ro} label="Grad" />
              </div>
              {text('school', 'Schule', o.school, 'Hervorrufung …')}
              {text('time', 'Zeitaufwand', o.castingTime, 'Aktion, Bonusaktion, 1 Minute …')}
            </>
          )}
          {text('range', 'Reichweite', o.range, spell ? '36 m, Selbst, Berührung …' : '1,5 m, 18/72 m …')}

          {spell ? (
            <>
              {text('comp', 'Komponenten', o.components, 'V, G, M (…)')}
              {text('dur', 'Wirkungsdauer', o.duration, 'Unmittelbar, 1 Minute …')}
              <div className="cs-act-toggles">
                <Toggle on={o.concentration} label="Konzentration" readOnly={ro} onChange={(on) => set('conc', on)} />
                <Toggle on={o.ritual} label="Ritual" readOnly={ro} onChange={(on) => set('rit', on)} />
              </div>
              <label className="cs-act-label">
                Angriff oder Rettungswurf
                <select className="cs-field cs-act-input" value={o.hit} disabled={ro} onChange={(ev) => set('hit', ev.target.value)}>
                  {SPELL_HIT_OPTS.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="cs-act-label">
                Zauberattribut
                <Seg options={SPELL_ABILITY_OPTS} value={o.ability ?? ''} onChange={(k) => set('abil', k || null)} readOnly={ro} label="Zauberattribut" />
              </div>
              {text('dmg', 'Wirkung', o.damage, '3W6 Feuer, Heilung 1W8 …')}
            </>
          ) : (
            <>
              <div className="cs-act-label">
                Attribut für Treffer
                <Seg options={ABILITY_OPTS} value={o.ability ?? ''} onChange={(k) => s.commit(ownAbilityChanges(o, ABILITIES.find((a) => a.key === k)?.key ?? null))} readOnly={ro} label="Attribut für Treffer" />
              </div>
              {o.ability ? (
                <div className="cs-act-toggles">
                  <Toggle on={o.proficient} label="Geübt (+ ÜB)" readOnly={ro} onChange={(on) => set('prof', on)} />
                  <Toggle on={o.damageMod} label="Mod auf den Schaden" readOnly={ro} onChange={(on) => set('dmod', on)} />
                </div>
              ) : (
                text('hit', 'Treffer oder SG', o.hit, '+5 oder SG 13 Ges')
              )}
              {text('dmg', 'Schaden', o.damage, '1W8 Hieb')}
            </>
          )}

          <div className="cs-act-row-2">
            <label className="cs-act-label cs-act-label-num">
              Nutzungen
              <SheetInput className="cs-field cs-act-input cs-num" value={o.usesMax ? String(o.usesMax) : ''} label="Nutzungen" placeholder="–" inputMode="numeric" readOnly={ro} accept={(v) => /^\s*\d{0,2}\s*$/.test(v)} onCommit={(raw) => set('uses', raw.trim() === '' ? null : Number(raw))} />
            </label>
            {o.usesMax > 0 && (
              <div className="cs-act-label">
                zurück nach
                <Seg options={RESTS} value={o.rest} onChange={(k) => set('rest', k)} readOnly={ro} label="Rast" />
              </div>
            )}
          </div>

          <label className="cs-act-label">
            Text
            <SheetInput className="cs-field cs-act-input cs-act-textarea" value={o.text} label="Text" placeholder="Was es tut, wie im Buch …" multiline idleMs={1000} readOnly={ro} onCommit={(raw) => set('text', raw)} />
          </label>
        </div>

        {!ro && (
          <div className="cs-act-danger">
            {confirm ? (
              <>
                <span className="cs-muted">Diesen Eintrag entfernen?</span>
                <button
                  type="button"
                  className="cs-btn cs-danger"
                  onClick={() => {
                    s.commit(removeOwnChanges(s.entries, o.id));
                    onClose();
                  }}
                >
                  Entfernen
                </button>
                <button type="button" className="cs-btn" onClick={() => setConfirm(false)}>
                  Behalten
                </button>
              </>
            ) : (
              <button type="button" className="cs-btn" onClick={() => setConfirm(true)}>
                Entfernen …
              </button>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
