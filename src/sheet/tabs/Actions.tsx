/**
 * Reiter Aktionen (Vorbild D&D Beyond, nur Aufbau): Filter Alle/Angriff/Aktion/Bonusaktion/Reaktion/Andere/Begrenzt; je
 * Aktivierung ein Abschnitt mit Angriffstabelle (Name + Art, Reichweite, Treffer/SG, Schaden + Art, Hinweise), Aktionen
 * aus Merkmalen und Zaubern mit Nutzungs-Kästchen und Rast und den Grundaktionen zum Nachlesen („Aktionen im Kampf“).
 * Treffer und Schaden antippen würfelt (kleines Ergebnis im Bogen). Eigene Angriffe und Aktionen von Hand: „Eigene …
 * hinzufügen“. Gerechnet wird in domain/sheetActions und domain/sheetPlay.
 */
import './Actions.css';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { actionsView, attackNotes, damageRollExpr, hitRollExpr, ownEntries, playCtx, type ActionItem, type AttackItem } from '../../domain/sheetActions';
import { canCrit } from '../../domain/sheetRolls';
import { ACTION_FILTERS, healButtonLabel, type ActionFilter, type ResourceRow } from '../../domain/sheetPlay';
import type { CharChanges } from '../../domain/sheet';
import { initiativePlan, optionUsePlan, refillPlan, refillVia, undoChanges, type ResourcePlan } from '../../domain/sheetResources';
import { Boxes, restLabel, SignMark } from '../parts/common';
import type { PartProps, SheetCtx } from '../parts/types';
import { OwnPanel, type OwnOpen } from './AttackPanel';

export function Actions({ s }: PartProps) {
  const [filter, setFilter] = useState<ActionFilter>('all');
  const [own, setOwn] = useState<OwnOpen | null>(null);
  const ctx = useMemo(() => playCtx(s.m), [s.m]);
  const owns = useMemo(() => ownEntries(s.entries), [s.entries]);
  const view = actionsView(s.play, owns, ctx, filter);
  // Letzter Knopf mit Vorrat (Einsetzen, Zurückholen, Auffüllen): „Rückgängig“ stellt die Werte von vorher wieder her.
  const [undo, setUndo] = useState<{ text: string; changes: CharChanges } | null>(null);
  const apply = (plan: ResourcePlan, text: string) => {
    if (!Object.keys(plan.changes).length) {
      if (plan.hints.length) setUndo({ text: plan.hints.join(' '), changes: {} });
      return;
    }
    setUndo({ text: [text, ...plan.hints].join(' '), changes: undoChanges(s.entries, plan.changes) });
    s.commit(plan.changes);
  };
  const resButton = (r: ResourceRow) => {
    if (r.kind === 'recover') return { label: 'Plätze zurückholen …', go: () => s.open({ kind: 'resource', key: r.key, title: r.title }) };
    if (r.kind === 'convert') return { label: 'Umwandeln …', go: () => s.open({ kind: 'resource', key: r.key, title: r.title }) };
    if (r.kind === 'initiative') return { label: `Initiative: auf ${r.refillTo}`, go: () => apply(initiativePlan(r), `${r.target.label} aufgefüllt (${r.title}).`), off: r.target.max - r.target.used >= r.refillTo };
    // Zurückholen mit einem Platz: Platz im Fenster wählen; mit einem anderen Vorrat gleich hier.
    if (r.slotMin !== undefined) return { label: `Zurückholen (${refillVia(r)}) …`, go: () => s.open({ kind: 'resource', key: r.key, title: r.title }), off: r.target.used <= 0 };
    return { label: `Zurückholen (${refillVia(r)})`, go: () => apply(refillPlan(r, s.play), `${r.target.label} zurückgeholt.`), off: r.target.used <= 0 };
  };

  const openItem = (a: ActionItem) => {
    if (a.ownId) return setOwn({ id: a.ownId, kind: 'action' });
    if (!a.page) return;
    if (s.rules?.page(a.page)?.spell) return s.open({ kind: 'spell', page: a.page });
    if (a.source === '') return s.open({ kind: 'rule', page: a.page, title: a.title });
    s.open({ kind: 'feature', page: a.page, block: null });
  };
  const openAttack = (a: AttackItem) => {
    if (a.ownId) setOwn({ id: a.ownId, kind: 'attack' });
    else if (a.index !== null) s.open({ kind: 'attack', index: a.index });
  };

  return (
    <div className="cs-act">
      <div className="cs-act-filters" role="radiogroup" aria-label="Aktionen filtern">
        {ACTION_FILTERS.map((f) => (
          <button key={f.key} type="button" role="radio" aria-checked={filter === f.key} className={`cs-chip${filter === f.key ? ' cs-on' : ''}`} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>

      {undo && (
        <p className="cs-muted cs-act-undo" aria-live="polite">
          {undo.text}
          {!s.readOnly && Object.keys(undo.changes).length > 0 && (
            <>
              {' '}
              <button
                type="button"
                className="cs-btn"
                onClick={() => {
                  s.commit(undo.changes);
                  setUndo(null);
                }}
              >
                Rückgängig
              </button>
            </>
          )}
        </p>
      )}

      {view.empty && <p className="cs-muted cs-empty">{filter === 'limited' ? 'Nichts mit begrenzten Nutzungen.' : 'Hier gibt es nichts.'}</p>}

      {view.sections.map((sec) => (
        <section key={sec.activation} className="cs-act-section" aria-label={sec.label}>
          <h3 className="cs-h cs-act-head">
            <span>{sec.label}</span>
            {sec.activation === 'action' && sec.attacks.length > 0 && <span className="cs-act-per">Angriffe je Aktion: {view.attacksPerAction}</span>}
          </h3>

          {sec.attacks.length > 0 && (
            <div className="cs-act-table" role="table" aria-label={`Angriffe – ${sec.label}`}>
              <div className="cs-act-tr cs-act-thead" role="row">
                <span role="columnheader">Angriff</span>
                <span role="columnheader" className="cs-act-c-range">Reichweite</span>
                <span role="columnheader" className="cs-act-c-hit">Treffer/SG</span>
                <span role="columnheader" className="cs-act-c-dmg">Schaden</span>
                <span role="columnheader" className="cs-act-c-notes">Hinweise</span>
              </div>
              {sec.attacks.map((a) => (
                <AttackLine key={a.key} s={s} a={a} onOpen={() => openAttack(a)} />
              ))}
            </div>
          )}

          {sec.rows.length > 0 && (
            <ul className="cs-list cs-act-rows">
              {sec.rows.map((r) => (
                <li key={r.key} className="cs-act-row">
                  <div className="cs-act-row-main">
                    {r.page || r.ownId ? (
                      <button type="button" className="cs-link cs-act-name" onClick={() => openItem(r)}>
                        {r.title}
                      </button>
                    ) : (
                      <span className="cs-act-name">{r.title}</span>
                    )}
                    {r.meta && <span className="cs-act-meta">{r.meta}</span>}
                  </div>
                  {((r.uses && r.uses.max > 0) || (r.heal && r.page) || r.res?.length || r.cost) && (
                    <div className="cs-act-uses">
                      {r.usesText && <span className="cs-act-rest">{r.usesText}</span>}
                      {!r.usesText && r.uses && r.uses.max > 0 && <Boxes t={r.uses} readOnly={s.readOnly} onChange={s.commit} label={r.title} />}
                      {!r.usesText && r.uses && r.uses.max > 0 && r.uses.rest && <span className="cs-act-rest">{restLabel(r.uses)}</span>}
                      {r.heal && r.page && (
                        <button type="button" className="cs-btn cs-act-heal" onClick={() => s.open({ kind: 'heal', page: r.page!, title: r.title })}>
                          {r.consume ? 'Trinken …' : healButtonLabel(r.heal)}
                        </button>
                      )}
                      {!s.readOnly && r.cost && r.uses && (
                        <button type="button" className="cs-btn cs-act-heal" title={`Verbraucht ${r.cost}`} onClick={() => apply(optionUsePlan({ ...r, cost: r.cost }), `${r.title}: ${r.cost} verbraucht.`)}>
                          Einsetzen
                        </button>
                      )}
                      {!s.readOnly &&
                        (r.res ?? []).map((x) => {
                          const b = resButton(x);
                          return (
                            <button key={x.key} type="button" className="cs-btn cs-act-heal" disabled={b.off === true} onClick={b.go}>
                              {b.label}
                            </button>
                          );
                        })}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {sec.basic.length > 0 && (
            <div className="cs-act-basic">
              <span className="cs-act-basic-label">{sec.activation === 'action' ? 'Aktionen im Kampf' : 'Jede Figur'}</span>
              <span className="cs-act-basic-list">
                {sec.basic.map((b, i) => (
                  <span key={b.key}>
                    {b.page ? (
                      <button type="button" className="cs-link cs-act-basic-item" onClick={() => openItem(b)}>
                        {b.title}
                      </button>
                    ) : (
                      <span className="cs-act-basic-item">{b.title}</span>
                    )}
                    {i < sec.basic.length - 1 && <span className="cs-act-sep">, </span>}
                  </span>
                ))}
              </span>
            </div>
          )}
        </section>
      ))}

      {!s.readOnly && (
        <div className="cs-act-add">
          <button type="button" className="cs-btn" onClick={() => setOwn({ id: null, kind: 'attack' })}>
            <Plus size={16} aria-hidden /> Eigener Angriff
          </button>
          <button type="button" className="cs-btn" onClick={() => setOwn({ id: null, kind: 'action' })}>
            <Plus size={16} aria-hidden /> Eigene Aktion
          </button>
        </div>
      )}

      {own && <OwnPanel s={s} open={own} onOpen={setOwn} onClose={() => setOwn(null)} />}
    </div>
  );
}

/** Eine Zeile der Angriffstabelle: schmal zwei Zeilen (Name + Würfelknöpfe, darunter Art · Reichweite · Hinweise). */
function AttackLine({ s, a, onOpen }: { s: SheetCtx; a: AttackItem; onOpen: () => void }) {
  const r = a.row;
  const dmgExpr = damageRollExpr(r.damage);
  const crits = canCrit(r);
  const min = r.dieMin !== undefined ? { dieMin: r.dieMin } : {};
  const rollDamage = () => dmgExpr && (crits ? s.attackDamage(r.name, dmgExpr, min) : s.roll(`${r.name} – Schaden${r.damageType ? ` (${r.damageType})` : ''}`, dmgExpr, r.dieMin));
  const notes = attackNotes(r);
  return (
    <div className={`cs-act-tr${r.itemId && r.hints.includes('nicht angelegt') ? ' cs-act-off' : ''}`} role="row">
      <span className="cs-act-c-name" role="cell">
        <button type="button" className="cs-link cs-act-name" onClick={onOpen}>
          {r.name}
        </button>
        <span className="cs-act-meta">
          {r.kindLabel}
          <span className="cs-act-narrow">{r.range ? ` · ${r.range}` : ''}</span>
        </span>
      </span>
      <span className="cs-act-c-range" role="cell">
        {r.range || '–'}
      </span>
      <span className="cs-act-c-hit" role="cell">
        {r.rider ? null : hitRollExpr(r.toHit) ? (
          <button type="button" className="cs-act-roll" title={`${r.name}: Angriff würfeln`} aria-label={`${r.name}: Angriff ${r.toHit} würfeln`} onClick={() => s.attack(r.name, r.toHit, r.roll, { damage: crits ? dmgExpr : null, ...min, ...(r.critFrom !== undefined ? { critFrom: r.critFrom } : {}) })}>
            <span className="cs-hit">
              {r.toHit}
              <SignMark mode={r.roll} />
            </span>
          </button>
        ) : (
          <span className="cs-act-val">{r.save ?? r.toHit ?? '–'}</span>
        )}
      </span>
      <span className="cs-act-c-dmg" role="cell">
        {dmgExpr ? (
          <button type="button" className="cs-act-roll cs-act-dmg" title={`${r.name}: Schaden würfeln`} aria-label={`${r.name}: Schaden ${r.damage} ${r.damageType} würfeln`} onClick={rollDamage}>
            {r.damage}
            {r.damageType && <span className="cs-act-type">{r.damageType}</span>}
          </button>
        ) : (
          <span className="cs-act-val cs-act-dmg">
            {r.damage || '–'}
            {r.damageType && <span className="cs-act-type">{r.damageType}</span>}
          </span>
        )}
      </span>
      <span className="cs-act-c-notes" role="cell">
        {r.mastery && <span className="cs-act-mastery">{r.mastery}</span>}
        {notes.length > 0 && <span className="cs-act-notes">{notes.join(', ')}</span>}
      </span>
    </div>
  );
}
