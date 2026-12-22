/**
 * Zauberfenster (Vorbild): Grad, Schule, Art (vorbereitet, immer vorbereitet …), Treffer/SG und Wirkung (antippen
 * würfelt), Wirken mit Gradwahl (verbraucht einen Platz bzw. eine eigene Nutzung; nichts sperrt), Zeitaufwand,
 * Reichweite, Komponenten, Dauer, Konzentration, Ritual, Herkunft und der volle Regeltext (mit höheren Graden).
 * Von Hand dazugenommene Zauber lassen sich hier wieder vom Bogen nehmen.
 */
import { useState } from 'react';
import { type CastOption, castOptions, concentrationHint, defaultCast, effectAt, levelShort, MODE_LABELS, rowForCast, shownCastLevel, upcastHint } from '../../domain/sheetActions';
import { ownSpellChanges, type SpellRow } from '../../domain/sheetPlay';
import { effectRolls } from '../../domain/sheetRolls';
import { Panel } from '../parts/Panel';
import { Boxes, restLabel } from '../parts/common';
import type { PanelProps, SheetCtx } from '../parts/types';
import { Fact, RollPair } from './AttackPanel';

export function SpellPanel({ s, req }: PanelProps<'spell'>) {
  const found = s.play.spells.levels.flatMap((l) => l.spells).find((x) => x.page === req.page) ?? null;
  const page = s.rules?.page(req.page);
  const info = page?.spell;
  const [confirm, setConfirm] = useState(false);
  // Gewählte Möglichkeit und zuletzt gewirkter Grad: nach dem Wirken bleibt der verbrauchte Grad stehen (Wurf mit ihm),
  // statt auf den nächsten freien Platz zu springen.
  const [pick, setPick] = useState<string | null>(null);
  const [castLevel, setCastLevel] = useState<number | null>(null);
  const options = found ? castOptions(s.play.spells, found) : [];
  // Aus Ladungen oder eigener Nutzung gelten Boni nicht, die einen Zauberplatz verlangen.
  const row = found && rowForCast(found, options.find((o) => o.key === pick) ?? defaultCast(options));
  const title = row?.title ?? page?.title ?? s.m.derived?.spells.find((x) => x.page === req.page)?.title ?? 'Zauber';
  const level = row?.level ?? info?.level ?? 0;
  const school = row?.school ?? info?.school ?? '';
  const sub = [levelShort(level), school, row ? MODE_LABELS[row.mode] : ''].filter(Boolean).join(' · ');
  const shown = row ? shownCastLevel(options, pick, castLevel, row.level) : level;
  const effect = row ? effectAt(row, shown) : '';
  const upLabel = row && shown > row.level ? `Wirkung (${levelShort(shown)})` : 'Wirkung';
  return (
    <Panel title={title} sub={sub} onClose={s.close}>
      <div className="cs-act-panel">
        {row && <RollPair s={s} name={title} toHit={row.toHit} save={row.save} {...(row.roll ? { mode: row.roll } : {})} rolls={effectRolls(row, shown)} damageLabel={upLabel} />}
        {row && upcastHint(row, shown) && <p className="cs-hint">Auf {row.level === 0 ? 'deiner Stufe' : 'diesem Grad'} ändert sich mehr – siehe Regeltext.</p>}
        {row?.bonuses && <p className="cs-hint">Eingerechnet: {row.bonuses.join(', ')}</p>}
        {row?.maybe?.map((t) => (
          <p key={t} className="cs-hint">
            {t}
          </p>
        ))}
        {row?.otherSources && <p className="cs-hint">Gerechnet mit der besseren Klasse. Auch über {row.otherSources.join(' · ')}</p>}
        {row && (
          <CastBox
            s={s}
            row={found!}
            ownId={null}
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
export function CastBox({ s, row, ownId, pick: outerPick, onPick, onCast }: { s: SheetCtx; row: SpellRow; ownId: string | null; pick?: string | null; onPick?: (key: string) => void; onCast?: (o: CastOption) => void }) {
  const options = castOptions(s.play.spells, row);
  const [ownPick, setOwnPick] = useState<string | null>(null);
  const [me, setMe] = useState(false);
  const pick = outerPick !== undefined ? outerPick : ownPick;
  if (options.length === 0) return <p className="cs-hint cs-sp-cast-none">Keine Zauberplätze für diesen Grad.</p>;
  const chosen = options.find((o) => o.key === pick) ?? defaultCast(options);
  if (!chosen) return null;
  const ends = concentrationHint(s.play, { row, ownId }, chosen.level);
  // Zauber auf ein Ziel: gilt er der eigenen Figur? Sonst rechnet am Bogen nichts mit (später in der Zeile „Läuft“ änderbar).
  const askMe = !s.readOnly && ownId === null && (row.runs ?? []).some((r) => !r.self);
  const freeText = (n: number) => (n === Infinity ? '' : n === 1 ? '1 frei' : `${n} frei`);
  return (
    <div className="cs-sp-cast">
      {options.length > 1 && (
        <div className="cs-seg" role="radiogroup" aria-label="Wirken mit">
          {options.map((o) => (
            <button key={o.key} type="button" role="radio" aria-checked={chosen.key === o.key} className={`cs-seg-btn cs-sp-cast-opt${chosen.key === o.key ? ' cs-on' : ''}`} onClick={() => {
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
            s.cast(chosen, { row, ownId }, me);
            // Die Wahl festschreiben: nach dem Verbrauch springt sie nicht auf den nächsten freien Platz.
            setOwnPick(chosen.key);
            onCast?.(chosen);
          }}
        >
          Wirken{options.length === 1 && chosen.tracker ? ` (${chosen.label})` : ''}
        </button>
        {askMe && (
          <button type="button" className={`cs-run-me${me ? ' cs-on' : ''}`} aria-pressed={me} title="Gilt der Zauber deiner Figur?" onClick={() => setMe(!me)}>
            Auf mich
          </button>
        )}
        {chosen.tracker && chosen.free === 0 && <span className="cs-hint">Kein Platz mehr frei.</span>}
        {ends && <span className="cs-hint">{ends}.</span>}
      </div>
    </div>
  );
}
