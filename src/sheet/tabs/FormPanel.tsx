/**
 * Seitenfenster „Tiergestalt“: eine bekannte Gestalt antippen verwandelt (verbraucht eine Nutzung, gibt die temporären
 * TP, die Zeile „Läuft“ zeigt das Tier). Läuft sie schon, stehen oben die Werte des Tiers. Andere Gestalten, die der
 * Stufe nach gehen, liegen eingeklappt darunter – nichts sperrt. Werte: domain/beasts (nur SRD), Änderung:
 * domain/sheetResources (transformPlan).
 */
import { beastById, beastLine, type Beast } from '../../domain/beasts';
import { endRunChanges } from '../../domain/running';
import { transformPlan } from '../../domain/sheetResources';
import { signed } from '../../domain/sheetPlay';
import { Boxes, restLabel } from '../parts/common';
import { Panel } from '../parts/Panel';
import type { PanelProps } from '../parts/types';

export function FormPanel({ s, req }: PanelProps<'form'>) {
  const run = (s.play.runs ?? []).find((r) => r.path === req.path);
  const action = s.play.combat.actions.find((a) => a.run?.path === req.path);
  if (!run) {
    return (
      <Panel title="Tiergestalt" onClose={s.close}>
        <p className="cs-muted">Diese Fähigkeit gibt es auf dem Bogen nicht (mehr).</p>
      </Panel>
    );
  }
  const uses = action?.uses ?? null;
  const forms = run.forms ?? [];
  const known = forms.filter((f) => f.known);
  const others = forms.filter((f) => !f.known);
  const now = run.entry ? forms.find((f) => f.id === run.entry!.pick) : undefined;
  const beast = beastById(now?.id);
  const take = (id: string, label: string) => {
    const plan = transformPlan(run, uses, id, s.m.hp?.temp ?? 0);
    s.close();
    s.done([`Du bist jetzt: ${label}.`, ...plan.hints].join(' '), plan.changes);
  };
  const list = (items: typeof forms) => (
    <div className="cs-form-list">
      {items.map((f) => {
        const b = beastById(f.id);
        return (
          <button key={f.id} type="button" className="cs-btn cs-form-pick" disabled={s.readOnly} onClick={() => take(f.id, f.label)}>
            <strong>{f.label}</strong>
            {b && <span className="cs-muted">{beastLine(b)}</span>}
          </button>
        );
      })}
    </div>
  );
  return (
    <Panel title={now ? now.label : run.title} sub={now ? run.title : undefined} onClose={s.close}>
      <div className="cs-rest">
        {beast && <BeastValues b={beast} />}
        {run.entry && !s.readOnly && (
          <button
            type="button"
            className="cs-btn cs-rest-go"
            onClick={() => {
              s.close();
              s.endRun(now?.label ?? run.title, endRunChanges(run, s.play.concentration?.id ?? null));
            }}
          >
            Zurückverwandeln
          </button>
        )}
        {run.entry && <h4 className="cs-h">Andere Gestalt</h4>}
        {uses && uses.max > 0 && (
          <div className="cs-act-uses">
            <Boxes t={uses} readOnly={s.readOnly} onChange={s.commit} label={uses.label} />
            {uses.rest && <span className="cs-act-rest">{restLabel(uses)}</span>}
          </div>
        )}
        <p className="cs-muted">
          Antippen verwandelt{run.formTemp ? ` und gibt ${run.formTemp} temporäre TP` : ''}. {run.note}
        </p>
        {known.length > 0 ? list(known) : <p className="cs-muted">Noch keine Gestalten gewählt – das geht im Charakterbau unter „Bekannte Gestalten“.</p>}
        {others.length > 0 && (
          <details className="cs-ft-all">
            <summary>Weitere Gestalten</summary>
            {list(others)}
          </details>
        )}
      </div>
    </Panel>
  );
}

function BeastValues({ b }: { b: Beast }) {
  return (
    <>
      <p>
        RK {b.ac} · {b.speed}
        {b.senses ? ` · ${b.senses}` : ''}
      </p>
      <ul className="cs-plain cs-form-texts">
        {b.attacks.map((a) => (
          <li key={a.name}>
            <strong>{a.name}</strong> {signed(a.toHit)}, {a.range}, {a.damage} {a.type}
            {a.note ? `. ${a.note}` : ''}
          </li>
        ))}
        {b.texts.map((x) => (
          <li key={x.name}>
            <strong>
              {x.name}
              {x.kind ? ` (${x.kind})` : ''}
            </strong>{' '}
            {x.text}
          </li>
        ))}
        {b.resist && (
          <li>
            <strong>Resistenz</strong> {b.resist}
          </li>
        )}
      </ul>
      <p className="cs-muted">Deine TP, Intelligenz, Weisheit, Charisma, Merkmale und Übungen bleiben. Ausrüstung, die verschmilzt, wirkt nicht.</p>
    </>
  );
}
