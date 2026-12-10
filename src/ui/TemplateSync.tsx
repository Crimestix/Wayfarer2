/** „Vorlagenänderungen angleichen“: Neues aus der Vorlage auf alle ihre Seiten bringen. */
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { flushEditors } from '../editor/flush';
import { makeId } from '../domain/pages';
import { pagesOfTemplate, syncFromTemplate } from '../domain/templateSync';
import type { Page } from '../domain/types';
import { useWorkspace } from './context';
import { withOwnQuestions } from './questionOps';
import { Dialog } from './Menu';

interface Plan {
  total: number;
  changed: Page[];
  changes: number;
}

export function TemplateSyncButton({ template }: { template: Page }) {
  const ws = useWorkspace();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [done, setDone] = useState(false);
  const count = pagesOfTemplate(ws.all(), template.id).length;
  if (count === 0) return null;

  const open = () => {
    // Erst das gerade Geschriebene der Vorlage sichern, dann vom neuesten Stand rechnen.
    flushEditors();
    const tpl = ws.get(template.id) ?? template;
    const now = Date.now();
    const pages = pagesOfTemplate(ws.all(), tpl.id);
    const results = pages.map((p) => syncFromTemplate(tpl, p, makeId, now)).filter((r) => r.page !== pages.find((p) => p.id === r.page.id));
    setDone(false);
    setPlan({ total: pages.length, changed: results.map((r) => r.page), changes: results.reduce((s, r) => s + r.changes, 0) });
  };

  const apply = () => {
    if (!plan) return;
    // Reiter, die aus der Vorlage neu dazukommen, bekommen eigene Fragen statt der der Vorlage.
    const known = new Map(plan.changed.map((p) => [p.id, new Set((ws.get(p.id)?.tabs ?? []).map((t) => t.id))]));
    ws.put(withOwnQuestions(ws, plan.changed, (p, tabId) => tabId !== null && !(known.get(p.id)?.has(tabId) ?? false)), { immediate: true });
    setDone(true);
  };

  const pages = (k: number) => `${k} ${k === 1 ? 'Seite' : 'Seiten'}`;

  return (
    <>
      <button type="button" className="ghost-btn" title={`Neues aus dieser Vorlage auf ${pages(count)} übertragen`} onClick={open}>
        <RefreshCw size={14} /> Vorlagenänderungen angleichen
      </button>
      {plan && (
        <Dialog title="Vorlagenänderungen angleichen" onClose={() => setPlan(null)} width={480}>
          <p className="dialog-text">
            {done
              ? `Fertig: ${pages(plan.changed.length)} angeglichen.`
              : plan.changed.length === 0
                ? `Alle ${pages(plan.total)} dieser Vorlage sind schon auf dem neuesten Stand.`
                : `${pages(plan.changed.length)} von ${plan.total} bekommen Neues aus der Vorlage (${plan.changes} ${plan.changes === 1 ? 'Änderung' : 'Änderungen'}): fehlende Überschriften, Skalen, Reiter und Seitenleisten-Blöcke. Skalen übernehmen Titel, Stufen und Farben. Dein Text, Feldwerte und gewählte Stufen bleiben.`}
          </p>
          <div className="dialog-actions">
            {done || plan.changed.length === 0 ? (
              <button type="button" className="btn primary" onClick={() => setPlan(null)}>
                Schließen
              </button>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => setPlan(null)}>
                  Abbrechen
                </button>
                <button type="button" className="btn primary" onClick={apply}>
                  Angleichen
                </button>
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
