/**
 * Der eine ruhige Hinweis zum Regelwerk, über dem Fuß der linken Leiste:
 * - Regelseiten, die Weltwerk heute besser lesen kann: „163 Regelseiten können besser rechnen“ – Auffrischen, Ansehen.
 * - danach (oder sonst), wenn die Spieler noch einen älteren Stand haben: „An Spieler geben“.
 * Wegtippen gilt, bis sich etwas ändert. Von selbst geschieht hier nichts: geschrieben und gesendet wird auf Klick.
 */
import './rulesHint.css';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { refreshKey, refreshText, rulePages, rulesRefreshSteps, sameRulePages, type SrdData } from '../domain/rulesRefresh';
import type { Page } from '../domain/types';
import { flushEditors } from '../editor/flush';
import type { Workspace } from '../storage/workspace';
import { useApp, useWorkspace } from './context';
import { applyRulesRefresh, srdDataFor } from './PasteRefresh';
import { rulesStateOf, usePlayerLink } from './playerLink';

/** Weggetippte Hinweise dieser Kampagne (Kennung der Vorschläge, Fingerabdruck des Regelwerks). */
const HIDDEN_SETTING = 'rulesHintHidden';
interface Hidden {
  refresh: string | null;
  release: string | null;
}

async function loadHidden(ws: Workspace): Promise<Hidden> {
  try {
    const raw = JSON.parse((await ws.store.loadSetting(HIDDEN_SETTING)) ?? 'null') as Partial<Record<keyof Hidden, unknown>> | null;
    const text = (v: unknown) => (typeof v === 'string' ? v : null);
    return { refresh: text(raw?.refresh), release: text(raw?.release) };
  } catch {
    return { refresh: null, release: null };
  }
}

/** Erst nach dem Öffnen, und nur in ruhigen Momenten: nie beim Tippen oder in einem offenen Fenster. */
const FIRST_MS = 4000;
const BUSY_MS = 3000;
const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const busy = (): boolean => {
  const el = document.activeElement;
  return document.querySelector('.dialog') !== null || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable && document.hasFocus());
};
/** Nächster freier Moment (Safari und WKWebView kennen requestIdleCallback nicht überall). */
const idle = () =>
  new Promise<void>((r) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => r(), { timeout: 2000 });
    else window.setTimeout(r, 60);
  });

interface Offer {
  count: number;
  key: string;
  srd: SrdData | null;
  /** Die Seiten, für die der Vorschlag gilt – ändert sich eine, wird neu geprüft. */
  pages: readonly Page[];
}

/** Prüft im Hintergrund, was sich auffrischen lässt. Schreibt nichts. */
function useRefreshOffer(ws: Workspace): Offer | null {
  const [offer, setOffer] = useState<Offer | null>(null);
  const stale = offer !== null && offer.pages.some((p) => ws.get(p.id) !== p);
  const [round, setRound] = useState(0);
  /** Regelseiten der letzten Prüfung: ändert sich davon etwas (auch durch „Zurücknehmen“), wird neu geprüft. */
  const [checked, setChecked] = useState<readonly Page[] | null>(null);
  const moved = checked !== null && !sameRulePages(checked, ws.all());
  useEffect(() => {
    if (!stale && !moved) return;
    if (stale) setOffer(null);
    setChecked(null);
    setRound((n) => n + 1);
  }, [stale, moved]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      await wait(FIRST_MS);
      while (alive && busy()) await wait(BUSY_MS);
      if (!alive) return;
      const srd = await srdDataFor(ws);
      await idle();
      if (!alive) return;
      const seen = rulePages(ws.all());
      const run = rulesRefreshSteps(ws.all(), srd, 0);
      let r = run.next();
      while (!r.done) {
        await idle();
        if (!alive) return;
        r = run.next();
      }
      const items = r.value.filter((i) => i.changes);
      if (!alive) return;
      setChecked(seen);
      if (!items.length) setOffer(null);
      else setOffer({ count: items.length, key: refreshKey(items), srd, pages: items.map((i) => ws.get(i.pageId)).filter((p): p is Page => p !== undefined) });
    })().catch(() => undefined); // Ohne Prüfung fehlt nur der Hinweis; „Regeln auffrischen …“ nennt den Grund.
    return () => {
      alive = false;
    };
  }, [ws, round]);
  return stale ? null : offer;
}

export function RulesHint({ preparing }: { preparing: boolean }) {
  const app = useApp();
  const ws = useWorkspace();
  const { link, state } = usePlayerLink(ws);
  const offer = useRefreshOffer(ws);
  const [hidden, setHidden] = useState<Hidden | null>(null);
  const [working, setWorking] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadHidden(ws).then((h) => alive && setHidden(h));
    return () => {
      alive = false;
    };
  }, [ws]);
  if (!hidden) return null;

  const hide = (patch: Partial<Hidden>) => {
    const next = { ...hidden, ...patch };
    setHidden(next);
    void ws.store.saveSetting(HIDDEN_SETTING, JSON.stringify(next)).catch(() => undefined);
  };

  if (preparing && offer && offer.key !== hidden.refresh) {
    const refresh = () => {
      setWorking(true);
      // Erst zeigt der Knopf, dass es läuft, dann beginnt die Arbeit.
      window.setTimeout(() => {
        try {
          applyRulesRefresh(app, ws, offer.srd);
        } finally {
          setWorking(false);
        }
      }, 50);
    };
    return (
      <div className="rules-hint" role="status">
        <div className="rules-hint-head">
          <span>{refreshText(offer.count)}.</span>
          <button type="button" className="icon-btn" title="Hinweis ausblenden, bis sich etwas ändert" aria-label="Hinweis ausblenden" onClick={() => hide({ refresh: offer.key })}>
            <X size={14} />
          </button>
        </div>
        <div className="rules-hint-actions">
          <button type="button" className="btn small" disabled={working} title="Ergänzt nur Regelbausteine – dein Text bleibt, wie er ist. Lässt sich zurücknehmen." onClick={refresh}>
            {working ? 'Frische auf …' : 'Auffrischen'}
          </button>
          <button type="button" className="ghost-btn" disabled={working} onClick={() => app.openPasteRefresh?.()}>
            Ansehen
          </button>
        </div>
      </div>
    );
  }

  // Geht das Regelwerk von selbst hinaus, gibt es nur etwas zu sagen, wenn es nicht gelang.
  const changed = rulesStateOf(state) === 'changed' && (!state.rulesAuto || state.rulesProblem !== null);
  if (!changed || state.rulesNow === hidden.release) return null;
  const give = () => {
    flushEditors();
    link.releaseCurrentRules().then(
      () => app.notify({ text: 'Die Spieler haben jetzt das aktuelle Regelwerk.' }),
      (e: unknown) => app.notify({ text: e instanceof Error ? e.message : String(e) }),
    );
  };
  const online = state.status === 'online';
  return (
    <div className="rules-hint" role="status">
      <div className="rules-hint-head">
        <span>{state.rulesProblem ? 'Das geänderte Regelwerk kam nicht bei den Spielern an.' : 'Regelwerk geändert – die Spieler haben noch den alten Stand.'}</span>
        <button type="button" className="icon-btn" title="Hinweis ausblenden, bis sich wieder etwas ändert" aria-label="Hinweis ausblenden" onClick={() => hide({ release: state.rulesNow })}>
          <X size={14} />
        </button>
      </div>
      <div className="rules-hint-actions">
        <button type="button" className="btn small" disabled={!online || state.releasing !== null} title={online ? undefined : 'Erst, wenn der Dienst verbunden ist'} onClick={give}>
          {state.releasing ?? 'An Spieler geben'}
        </button>
      </div>
    </div>
  );
}
