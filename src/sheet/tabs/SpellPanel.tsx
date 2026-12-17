/**
 * Zauberfenster (Vorbild): Grad, Schule, Art (vorbereitet, immer vorbereitet …), Treffer/SG und Wirkung (antippen
 * würfelt), Wirken mit Gradwahl (verbraucht einen Platz bzw. eine eigene Nutzung; nichts sperrt), Zeitaufwand,
 * Reichweite, Komponenten, Dauer, Konzentration, Ritual, Herkunft und der volle Regeltext (mit höheren Graden).
 * Von Hand dazugenommene Zauber lassen sich hier wieder vom Bogen nehmen.
 */
import { useState } from 'react';
import { type CastOption, castChanges, castOptions, defaultCast, effectAt, effectParts, levelShort, MODE_LABELS, shownCastLevel, upcastHint } from '../../domain/sheetActions';
import { ownSpellChanges, type SpellRow } from '../../domain/sheetPlay';
import { Panel } from '../parts/Panel';
import { Boxes, restLabel } from '../parts/common';
import type { PanelProps, SheetCtx } from '../parts/types';
import { Fact, RollPair } from './AttackPanel';

export function SpellPanel({ s, req }: PanelProps<'spell'>) {
  const row = s.play.spells.levels.flatMap((l) => l.spells).find((x) => x.page === req.page) ?? null;
  const page = s.rules?.page(req.page);
  const info = page?.spell;
  const [confirm, setConfirm] = useState(false);
  // Gewählte Möglichkeit und zuletzt gewirkter Grad: nach dem Wirken bleibt der verbrauchte Grad stehen (Wurf mit ihm),
  // statt auf den nächsten freien Platz zu springen.
  const [pick, setPick] = useState<string | null>(null);
  const [castLevel, setCastLevel] = useState<number | null>(null);
  const title = row?.title ?? page?.title ?? s.m.derived?.spells.find((x) => x.page === req.page)?.title ?? 'Zauber';
  const level = row?.level ?? info?.level ?? 0;
  const school = row?.school ?? info?.school ?? '';
  const sub = [levelShort(level), school, row ? MODE_LABELS[row.mode] : ''].filter(Boolean).join(' · ');
  const penalty = s.play.conditions.d20Penalty;
  const shown = row ? shownCastLevel(castOptions(s.play.spells, row), pick, castLevel, row.level) : level;
  const effect = row ? effectAt(row, shown) : '';
  const eff = effectParts(effect);
  const upLabel = row && shown > row.level ? `Wirkung (${levelShort(shown)})` : 'Wirkung';
  return (
    <Panel title={title} sub={sub} onClose={s.close}>
      <div className="cs-act-panel">
        {row && <RollPair s={s} name={title} toHit={row.toHit} save={row.save} damage={eff.dice || effect} damageType={eff.dice ? eff.type : ''} damageLabel={upLabel} penalty={penalty} />}
        {row && upcastHint(row, shown) && <p className="cs-hint">Auf diesem Grad ändert sich mehr – siehe Regeltext.</p>}
        {row && (
          <CastBox
            s={s}
            row={row}
            pick={pick}
            onPick={(key) => {
              setPick(key);
              setCastLevel(null);
            }}
            onCast={(o) => {
              setPick(o.key);
              setCastLevel(o.level);
            }}
          />
        )}
        {row?.uses && (
          <div className="cs-act-uses cs-act-uses-panel">
            <Boxes t={row.uses} readOnly={s.readOnly} onChange={s.commit} label={row.uses.label} />
            {row.uses.rest && <span className="cs-act-rest">{restLabel(row.uses)}</span>}
          </div>
        )}

        <dl className="cs-act-facts">
          <Fact label="Zeitaufwand">{row?.castingTime ?? info?.castingTime ?? ''}</Fact>
          <Fact label="Reichweite">{row?.range ?? info?.range ?? ''}</Fact>
          <Fact label="Komponenten">{row?.components ?? info?.components ?? ''}</Fact>
          <Fact label="Wirkungsdauer">{row?.duration ?? info?.duration ?? ''}</Fact>
          <Fact label="Konzentration">{(row?.concentration ?? info?.concentration) ? 'ja' : ''}</Fact>
          <Fact label="Ritual">{(row?.ritual ?? info?.ritual) ? 'ja' : ''}</Fact>
          <Fact label="Treffer/SG">{row?.save ?? row?.toHit ?? ''}</Fact>
          <Fact label={upLabel}>{effect}</Fact>
          <Fact label="Herkunft">{row?.source ?? ''}</Fact>
        </dl>

        <div className="cs-act-text">{s.ruleText?.(req.page) ?? <p className="cs-muted">Kein Regeltext vorhanden.</p>}</div>

        {row?.mode === 'own' && !s.readOnly && (
          <div className="cs-act-danger">
            {confirm ? (
              <>
                <span className="cs-muted">Vom Bogen nehmen?</span>
                <button
                  type="button"
                  className="cs-btn cs-danger"
                  onClick={() => {
                    s.commit(ownSpellChanges(req.page, null));
                    s.close();
                  }}
                >
                  Vom Bogen nehmen
                </button>
                <button type="button" className="cs-btn" onClick={() => setConfirm(false)}>
                  Behalten
                </button>
              </>
            ) : (
              <button type="button" className="cs-btn" onClick={() => setConfirm(true)}>
                Vom Bogen nehmen …
              </button>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

/**
 * Wirken mit Gradwahl: Möglichkeiten (Plätze ab dem Grad des Zaubers, Paktmagie, eigene Nutzung, Ritual) als Knöpfe mit
 * „n frei“, darunter „Wirken“. Ohne freien Platz bleibt Wirken möglich, mit ruhigem Hinweis.
 */
export function CastBox({ s, row, pick: outerPick, onPick, onCast }: { s: SheetCtx; row: SpellRow; pick?: string | null; onPick?: (key: string) => void; onCast?: (o: CastOption) => void }) {
  const options = castOptions(s.play.spells, row);
  const [ownPick, setOwnPick] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const pick = outerPick !== undefined ? outerPick : ownPick;
  if (options.length === 0) return <p className="cs-hint cs-sp-cast-none">Keine Zauberplätze für diesen Grad.</p>;
  const chosen = options.find((o) => o.key === pick) ?? defaultCast(options);
  if (!chosen) return null;
  const freeText = (n: number) => (n === Infinity ? '' : n === 1 ? '1 frei' : `${n} frei`);
  return (
    <div className="cs-sp-cast">
      {options.length > 1 && (
        <div className="cs-seg" role="radiogroup" aria-label="Wirken mit">
          {options.map((o) => (
            <button key={o.key} type="button" role="radio" aria-checked={chosen.key === o.key} className={`cs-seg-btn cs-sp-cast-opt${chosen.key === o.key ? ' cs-on' : ''}`} onClick={() => {
                setDone(null);
                setOwnPick(o.key);
                onPick?.(o.key);
              }}>
              <span>{o.label}</span>
              {o.tracker && <span className="cs-sp-cast-free">{freeText(o.free)}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="cs-sp-cast-go">
        <button
          type="button"
          className="cs-btn cs-sp-cast-btn"
          disabled={s.readOnly}
          onClick={() => {
            s.commit(castChanges(chosen));
            // Die Wahl festschreiben: nach dem Verbrauch springt sie nicht auf den nächsten freien Platz.
            setOwnPick(chosen.key);
            onCast?.(chosen);
            const left = chosen.tracker ? Math.max(0, chosen.free - 1) : null;
            setDone(left === null ? `Gewirkt (${chosen.label}).` : `Gewirkt mit ${chosen.label} – noch ${left} frei.`);
          }}
        >
          Wirken{options.length === 1 && chosen.tracker ? ` (${chosen.label})` : ''}
        </button>
        {chosen.tracker && chosen.free === 0 && <span className="cs-hint">Kein Platz mehr frei.</span>}
        {done && (
          <span className="cs-hint" role="status">
            {done}
          </span>
        )}
      </div>
    </div>
  );
}
