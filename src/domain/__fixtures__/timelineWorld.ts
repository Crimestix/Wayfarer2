/**
 * Erfundene Welt und Importdatei mit 66 Einträgen: negative Jahre, gleiches Jahr mit Reihenfolge, doppelter Titel, alle
 * Aktionen, Umbenennung mit Verweisen, Banner. Nur für Prüfungen.
 */
import { newCalendar, type CalendarDef } from '../calendar';
import { newPage } from '../pages';
import { addTimelineTab, newItem, updateTimeline } from '../timelineTab';
import { timeAtDate } from '../timelineTab';
import type { DocNode, Page } from '../types';

export const MONTHS = ['Saat', 'Blüte', 'Glut', 'Ernte', 'Nebel', 'Frost', 'Eis', 'Tau', 'Wind', 'Laub', 'Regen', 'Stille'];
/** Zwölf Monate zu 30 Tagen; das angezeigte Jahr 0 ist das absolute Jahr 500. */
export const CAL: CalendarDef = { ...newCalendar(), name: 'Probekalender', months: MONTHS.map((name) => ({ name, days: 30, leapDays: 0 })), eras: [{ id: 'e', label: 'NZ', offset: 500 }] };
export const at = (year: number, month = 1, day = 1): number => timeAtDate(CAL, { year: year + 500, month: month - 1, day }) as number;

export const para = (...content: DocNode[]): DocNode => ({ type: 'doc', content: [{ type: 'paragraph', content }] });
export const txt = (text: string): DocNode => ({ type: 'text', text });
const page = (id: string, title: string, parentId: string | null, patch: Partial<Page> = {}): Page => ({ ...newPage({ id, parentId, order: 0, now: 1, title }), ...patch });

export function timelinePages(): Page[] {
  let home = addTimelineTab(page('home', 'Weltchronik', null, { banner: { file: 'chronik.png', offsetY: 40 } }), 'tab', 'Zeitleiste', 'lane');
  home = updateTimeline(home, 'tab', (t) => ({
    ...t,
    items: [
      newItem('hand', at(77), { title: 'Eine eigene Karte', precision: 'year', note: 'bleibt', color: '#a88a6e' }),
      newItem('turm', at(310), { title: 'Bau des Leuchtturms', precision: 'year', note: 'meine Notiz', color: '#7d9a78' }),
    ],
  }));
  return [
    home,
    page('hafen', 'Hafenstadt', null, { banner: { file: 'hafen.png', offsetY: 10 }, aliases: ['Die Stadt am Kai'], content: para(txt('Eigener Text der Hafenstadt.')) }),
    page('alt', 'Alte Fassung', 'home', { banner: { file: 'alt.png', offsetY: 70 }, content: para(txt('Alter Text.')), aliases: ['Der Umbruch'] }),
    page('mono1', 'Monolith', 'home', { content: para(txt('Der erste Monolith.')) }),
    page('mono2', 'Monolith', 'hafen', { content: para(txt('Der zweite Monolith.')) }),
    page('leer', 'Stille Nacht', 'home', { banner: { file: 'nacht.png', offsetY: 50 } }),
    page('brief', 'Ein Brief', null, { content: para(txt('Siehe '), { type: 'pageLink', attrs: { id: 'alt', label: 'Alte Fassung' } }, txt('.')) }),
    page('muell', 'Ereignis 20', 'home', { deletedAt: 5, deletedRoot: true }),
    page('vorlage', 'Ereignis 21', null, { isTemplate: true }),
  ];
}

const d = (jahr: number, monat: number | null = null, tag: number | null = null) => ({ jahr, monat, tag });
export interface RawEntry {
  id: string;
  reihenfolge: number;
  titel: string;
  typ: string;
  start: { jahr: number; monat: number | null; tag: number | null };
  ende: { jahr: number; monat: number | null; tag: number | null } | null;
  ort: string | null;
  uebergeordnet: string | null;
  aktion: string;
  seite: string | null;
  felder: Record<string, string> | null;
  text: string | null;
  /** Weg zu einem Bild im ZIP. */
  banner?: string;
}
const entry = (id: string, titel: string, jahr: number, patch: Partial<RawEntry> = {}): RawEntry => ({
  id, reihenfolge: 1, titel, typ: 'ereignis', start: d(jahr), ende: null, ort: null, uebergeordnet: null, aktion: 'neu', seite: null, felder: null, text: null, ...patch,
});

/** 66 Einträge, absichtlich nicht nach der Zeit sortiert. */
export function rawTimeline(): { format: string; version: number; titel: string; seite: string; reiter: string; kalender: { name: string; aera: string; monate: string[] }; eintraege: RawEntry[] } {
  const named: RawEntry[] = [
    // Dasselbe Jahr: Die Reihenfolge zählt, nicht Monat und Tag.
    entry('drei-waechter', 'Die drei Wächter', -4000, { reihenfolge: 2, start: d(-4000, 1, 1) }),
    entry('erster-riss', 'Der erste Riss', -4000, { reihenfolge: 1, start: d(-4000, 9, 3), text: '# Der erste Riss\n\nEs begann mit [[Die drei Wächter]] bei [[Hafenstadt]] und [[Nirgendwo]].\n\n## Folgen\n\n- **Staub**\n- Stille' }),
    entry('zeitalter-glut', 'Zeitalter der Glut', -3000, { typ: 'zeitalter', ende: d(-1000), felder: { Zeitraum: '−3000 bis −1000', Ort: 'Überall' } }),
    entry('krieg', 'Der lange Krieg', -2500, { typ: 'zeitraum', ende: d(-2400), uebergeordnet: 'zeitalter-glut', ort: 'Nordfeld' }),
    entry('schlacht', 'Schlacht am Fluss', -2450, { uebergeordnet: 'krieg', start: d(-2450, 3, 12), ort: 'Nordfeld', felder: { Beteiligte: '[[Hafenstadt]], Reiter' }, text: 'Ein Tag, zwei Heere.' }),
    entry('hafen-gruendung', 'Gründung der Hafenstadt', -12, { aktion: 'verknuepfen', seite: 'Hafenstadt', start: d(-12, 5), ort: 'Küste' }),
    entry('umbruch', 'Der große Umbruch', 0, { aktion: 'aktualisieren', seite: 'Alte Fassung', felder: { Ort: 'Küste' }, text: 'Neuer Text mit [[Hafenstadt]].' }),
    entry('monolith', 'Monolith', 12, { aktion: 'verknuepfen', seite: 'Monolith' }),
    entry('nacht', 'Stille Nacht', 40, { text: 'Jetzt steht hier etwas.' }),
    entry('leuchtturm', 'Bau des Leuchtturms', 310, { ort: 'Küste' }),
  ];
  const many = Array.from({ length: 56 }, (_, i) => entry(`e${i}`, `Ereignis ${i}`, i < 10 ? -900 + i : i < 20 ? 500 : 400 + i * 3, { reihenfolge: i < 20 && i >= 10 ? 30 - i : 1, start: d(i < 10 ? -900 + i : i < 20 ? 500 : 400 + i * 3, i % 3 === 0 ? (i % 12) + 1 : null) }));
  return {
    format: 'weltwerk-zeitleiste', version: 1, titel: 'Zeitleiste der Probewelt', seite: 'Weltchronik', reiter: 'Zeitleiste',
    kalender: { name: 'Probekalender', aera: 'NZ', monate: MONTHS },
    eintraege: [...many.slice(0, 30), ...named.slice(0, 5).reverse(), ...many.slice(30), ...named.slice(5)],
  };
}
