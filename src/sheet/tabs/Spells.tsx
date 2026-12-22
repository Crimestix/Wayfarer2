/**
 * Reiter Zauber (Vorbild D&D Beyond, nur Aufbau): Kopf je Zauberklasse (Zaubermod, Zauberangriff, Zauber-SG), Suche,
 * Filter nach Grad, je Grad eine Tabelle (Name, Zeit, Reichweite, Treffer/SG, Wirkung, Hinweise: Dauer, Konzentration,
 * Ritual, Komponenten) mit den Zauberplätzen als Kästchen, Art (vorbereitet, immer vorbereitet, bekannt, von Hand) und
 * eigenen Nutzungen bei Zaubern aus Merkmalen. Antippen öffnet das Zauberfenster (Text, Wirken mit Gradwahl); Treffer
 * und Wirkung antippen würfelt. Zauber aus dem Regelwerk dazunehmen oder ganz eigene von Hand anlegen. Hat die Figur
 * Zauberwahlen aus ihren Regelbausteinen, öffnet „Zauber wählen“ das Fenster mit der Zauberwahl wie im Bau – auch an
 * einem Grad ohne Zauber.
 */
import './Spells.css';
import { ListChecks, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AbilityKey } from '../../domain/ruleBlocks';
import { castTimeShort, hitRollExpr, levelShort, lineCast, ownEntries, playCtx, spellCandidates, spellMeta, spellNotes, spellPages, spellsView, type SpellItem } from '../../domain/sheetActions';
import { deriveCharacter } from '../../domain/character';
import { ownSpellChanges, playRollMode } from '../../domain/sheetPlay';
import { effectRolls, gainKind } from '../../domain/sheetRolls';
import { isSpellChoice } from '../../domain/spellPick';
import { Boxes, restLabel, SignMark } from '../parts/common';
import type { PartProps, SheetCtx } from '../parts/types';
import { OwnPanel, type OwnOpen } from './AttackPanel';

export function Spells({ s }: PartProps) {
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<number | 'all'>('all');
  const [own, setOwn] = useState<OwnOpen | null>(null);
  const [adding, setAdding] = useState(false);
  const ctx = useMemo(() => playCtx(s.m), [s.m]);
  const owns = useMemo(() => ownEntries(s.entries), [s.entries]);
  const model = s.play.spells;
  const first = spellsView(model, owns, ctx, { query, level, play: s.play });
  // Gibt es den gewählten Grad nicht mehr (Zauber entfernt), gilt wieder „Alle“.
  const view = level !== 'all' && !first.levels.includes(level) ? spellsView(model, owns, ctx, { query, level: 'all', play: s.play }) : first;
  const shownLevel = view === first ? level : 'all';
  const attackMode = (ability: AbilityKey) => playRollMode(s.play, { kind: 'attack', ability, marks: s.play.attackAdv ?? [] });
  const nothing = view.total === 0 && model.casting.length === 0 && view.groups.length === 0;
  // Gibt es Zauberwahlen aus den Regelbausteinen? Dann „Zauber wählen“ (Fenster spellbook).
  const canPick = useMemo(() => !!s.rules && deriveCharacter(s.rules, s.entries).choices.some(isSpellChoice), [s.rules, s.entries]);
  const pickButton = canPick && !s.readOnly && (
    <button type="button" className="cs-btn cs-sp-pick" onClick={() => s.open({ kind: 'spellbook' })}>
      <ListChecks size={16} aria-hidden /> Zauber wählen
    </button>
  );

  const openSpell = (it: SpellItem) => {
    if (it.ownId) setOwn({ id: it.ownId, kind: 'spell' });
    else s.open({ kind: 'spell', page: it.row.page });
  };

  return (
    <div className="cs-sp">
      {model.casting.length > 0 && (
        <div className="cs-sp-casting">
          {model.casting.map((c) => (
            <div key={`${c.classPage ?? c.title}:${c.ability}`} className="cs-sp-cast-row">
              {(model.casting.length > 1 || c.title) && <span className="cs-sp-cast-title">{c.title || 'Zauber'}</span>}
              <div className="cs-sp-stats">
                <div className="cs-sp-stat">
                  <span className="cs-sp-stat-value">{c.mod}</span>
                  <span className="cs-sp-stat-label">Zaubermod</span>
                </div>
                <div className="cs-sp-stat">
                  <button type="button" className="cs-sp-stat-value cs-sp-roll" data-d20 aria-label={`Zauberangriff ${c.attack} würfeln`} onClick={() => s.attack('Zauber', c.attack, attackMode(c.ability))}>
                    <span className="cs-hit">
                      {c.attack}
                      <SignMark mode={attackMode(c.ability)} />
                    </span>
                  </button>
                  <span className="cs-sp-stat-label">Zauberangriff</span>
                </div>
                <div className="cs-sp-stat">
                  <span className="cs-sp-stat-value">{c.dc}</span>
                  <span className="cs-sp-stat-label">Zauber-SG</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {nothing && <p className="cs-muted cs-empty">Keine Zauber.</p>}

      {pickButton && <div className="cs-sp-pickbar">{pickButton}</div>}

      {view.total > 0 && (
        <div className="cs-sp-tools">
          <label className="cs-sp-search">
            <Search size={15} aria-hidden />
            <input className="cs-sp-search-input" type="search" value={query} placeholder="Zauber suchen" aria-label="Zauber suchen" onChange={(ev) => setQuery(ev.target.value)} autoComplete="off" enterKeyHint="search" />
          </label>
          {view.levels.length > 1 && (
            <div className="cs-sp-levels" role="radiogroup" aria-label="Grad">
              <button type="button" role="radio" aria-checked={shownLevel === 'all'} className={`cs-chip${shownLevel === 'all' ? ' cs-on' : ''}`} onClick={() => setLevel('all')}>
                Alle
              </button>
              {view.levels.map((lv) => (
                <button key={lv} type="button" role="radio" aria-checked={shownLevel === lv} className={`cs-chip${shownLevel === lv ? ' cs-on' : ''}`} onClick={() => setLevel(lv)}>
                  {lv === 0 ? 'Zaubertricks' : `${lv}.`}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {model.hints.length > 0 && (
        <ul className="cs-hints cs-sp-hints">
          {model.hints.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      )}

      {query && view.shown === 0 && <p className="cs-muted cs-empty">Kein Zauber passt zu „{query}“.</p>}

      {view.groups.map((g) => (
        <section key={g.level} className="cs-sp-group" aria-label={g.label}>
          <h3 className="cs-h cs-sp-head">
            <span className="cs-sp-head-label">{g.label}</span>
            {g.slots && g.slots.max > 0 && (
              <span className="cs-sp-slots">
                <span className="cs-sp-slots-label">Plätze</span>
                <Boxes t={g.slots} readOnly={s.readOnly} onChange={s.commit} label={`Zauberplätze ${g.label}`} />
              </span>
            )}
            {g.pact && g.pact.max > 0 && (
              <span className="cs-sp-slots">
                <span className="cs-sp-slots-label">Pakt</span>
                <Boxes t={g.pact} readOnly={s.readOnly} onChange={s.commit} label={g.pact.label} />
              </span>
            )}
          </h3>
          {g.spells.length > 0 && (
            <div className="cs-sp-table" role="table" aria-label={g.label}>
              <div className="cs-sp-tr cs-sp-thead" role="row">
                <span role="columnheader">Name</span>
                <span role="columnheader" className="cs-sp-c-time">Zeit</span>
                <span role="columnheader" className="cs-sp-c-range">Reichweite</span>
                <span role="columnheader" className="cs-sp-c-hit">Treffer/SG</span>
                <span role="columnheader" className="cs-sp-c-eff">Wirkung</span>
                <span role="columnheader" className="cs-sp-c-notes">Hinweise</span>
              </div>
              {g.spells.map((it) => (
                <SpellLine key={it.key} s={s} it={it} onOpen={() => openSpell(it)} />
              ))}
            </div>
          )}
          {g.spells.length === 0 && (
            <div className="cs-sp-none-row">
              <p className="cs-muted cs-sp-none">Keine Zauber dieses Grades.</p>
              {pickButton}
            </div>
          )}
        </section>
      ))}

      {!s.readOnly && (
        <div className="cs-sp-add">
          {adding ? (
            <AddFromRules s={s} onDone={() => setAdding(false)} />
          ) : (
            <>
              {s.rules && (
                <button type="button" className="cs-btn" onClick={() => setAdding(true)}>
                  <Plus size={16} aria-hidden /> Zauber aus dem Regelwerk
                </button>
              )}
              <button type="button" className="cs-btn" onClick={() => setOwn({ id: null, kind: 'spell' })}>
                <Plus size={16} aria-hidden /> Eigener Zauber
              </button>
            </>
          )}
        </div>
      )}

      {own && <OwnPanel s={s} open={own} onOpen={setOwn} onClose={() => setOwn(null)} />}
    </div>
  );
}

function SpellLine({ s, it, onOpen }: { s: SheetCtx; it: SpellItem; onOpen: () => void }) {
  const r = it.row;
  // Wirkung und Knopf gelten für denselben Platz: „Wirken · 3.“ zeigt und würfelt den 3. Grad.
  const line = lineCast(s.play.spells, r);
  const quick = line.cast;
  const canHit = hitRollExpr(r.toHit) !== null;
  const rolls = effectRolls(line.row, line.level);
  const main = rolls[0]?.note === '' ? rolls[0] : undefined;
  const critExpr = canHit && main?.expr ? main.expr : null;
  const notes = spellNotes(r);
  const time = castTimeShort(r);
  const meta = spellMeta(r);
  const tags: string[] = [];
  if (r.concentration) tags.push('K');
  if (r.ritual) tags.push('R');
  return (
    <div className="cs-sp-tr" role="row">
      <span className="cs-sp-c-name" role="cell">
        {!s.readOnly && r.level > 0 && (
          <button
            type="button"
            className="cs-btn cs-sp-cast-quick"
            title={quick ? `Wirken mit ${quick.label} (verbraucht einen)` : 'Nichts frei – Fenster öffnen'}
            aria-label={quick ? `${r.title} wirken mit ${quick.label}` : `${r.title}: nichts frei, Fenster öffnen`}
            onClick={() => (quick ? s.cast(quick, it) : onOpen())}
          >
            {line.label}
          </button>
        )}
        <button type="button" className="cs-link cs-sp-name" onClick={onOpen}>
          {r.title}
        </button>
        {tags.map((t) => (
          <span key={t} className="cs-sp-tag" title={t === 'K' ? 'Konzentration' : 'Ritual'} aria-label={t === 'K' ? 'Konzentration' : 'Ritual'}>
            {t}
          </span>
        ))}
        <span className="cs-sp-meta">
          {meta}
          <span className="cs-sp-narrow">{[time, r.range].filter(Boolean).map((x, i) => (meta || i > 0 ? ` · ${x}` : x)).join('')}</span>
        </span>
        {r.uses && r.uses.max > 0 && (
          <span className="cs-sp-uses">
            <Boxes t={r.uses} readOnly={s.readOnly} onChange={s.commit} label={`${r.title}: Nutzungen`} />
            {r.uses.rest && <span className="cs-sp-rest">{restLabel(r.uses)}</span>}
          </span>
        )}
      </span>
      <span className="cs-sp-c-time" role="cell">
        {time}
      </span>
      <span className="cs-sp-c-range" role="cell">
        {r.range || '–'}
      </span>
      <span className="cs-sp-c-hit" role="cell">
        {canHit ? (
          <button type="button" className="cs-sp-roll" data-d20 aria-label={`${r.title}: Angriff ${r.toHit} würfeln`} onClick={() => s.attack(r.title, r.toHit, r.roll, { damage: critExpr })}>
            <span className="cs-hit">
              {r.toHit}
              <SignMark mode={r.roll} />
            </span>
          </button>
        ) : (
          <span className="cs-sp-val">{r.save ?? r.toHit ?? '–'}</span>
        )}
      </span>
      <span className="cs-sp-c-eff" role="cell">
        {rolls.length === 0 && <span className="cs-sp-val cs-sp-eff">–</span>}
        {rolls.map((x, i) =>
          x.expr ? (
            <button key={i} type="button" className="cs-sp-roll cs-sp-eff" title={x.note || undefined} aria-label={`${r.title}: ${x.text} ${x.type} würfeln${x.note ? ` (${x.note})` : ''}`} onClick={() => (x === main && critExpr ? s.attackDamage(r.title, critExpr) : s.roll(`${r.title} – ${x.type || 'Wirkung'}${x.note ? ` (${x.note})` : ''}`, x.expr!, undefined, { gain: gainKind(x.type) }))}>
              {i > 0 ? `+ ${x.text}` : x.text}
              {x.type && <span className="cs-sp-type">{x.type}</span>}
            </button>
          ) : (
            <span key={i} className="cs-sp-val cs-sp-eff">
              {x.text}
              {x.type && <span className="cs-sp-type">{x.type}</span>}
            </span>
          ),
        )}
      </span>
      <span className="cs-sp-c-notes" role="cell">
        {notes.join(' · ')}
      </span>
    </div>
  );
}

/** Zauber aus dem Regelwerk dazunehmen (spell/<Seite>): Suche nach Name, Antippen nimmt ihn als „von Hand“ dazu. */
function AddFromRules({ s, onDone }: { s: SheetCtx; onDone: () => void }) {
  const [q, setQ] = useState('');
  const have = useMemo(() => spellPages(s.play.spells), [s.play.spells]);
  const found = spellCandidates(s.rules, q, have);
  return (
    <div className="cs-sp-adder">
      <div className="cs-sp-adder-head">
        <label className="cs-sp-search">
          <Search size={15} aria-hidden />
          <input className="cs-sp-search-input" type="search" value={q} autoFocus placeholder="Zauber im Regelwerk suchen" aria-label="Zauber im Regelwerk suchen" onChange={(ev) => setQ(ev.target.value)} autoComplete="off" enterKeyHint="search" />
        </label>
        <button type="button" className="cs-btn" onClick={onDone}>
          Fertig
        </button>
      </div>
      {q.trim().length >= 2 && found.length === 0 && <p className="cs-muted cs-sp-none">Nichts gefunden.</p>}
      {found.length > 0 && (
        <ul className="cs-list">
          {found.map((p) => (
            <li key={p.id} className="cs-row">
              <span className="cs-row-name">{p.title}</span>
              <span className="cs-sp-found-level">{levelShort(p.spell?.level ?? 0)}</span>
              <button type="button" className="cs-icon" aria-label={`${p.title} dazunehmen`} title="Dazunehmen" onClick={() => s.commit(ownSpellChanges(p.id, 'prepared'))}>
                <Plus size={18} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
