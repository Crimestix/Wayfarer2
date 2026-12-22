/**
 * Die Gruppe mit allen drei Teilen (Inventar, Quests, Notizen) und Umschalter – dieselbe in der Spieler-App und in
 * Weltwerk. Die Teile bleiben eingehängt, damit beim Wechseln nichts Getipptes verloren geht.
 */
import './css';
import { useState } from 'react';
import { GroupInventory } from './GroupInventory';
import { GroupNotes } from './GroupNotes';
import { GroupQuests } from './GroupQuests';
import type { GroupPanelProps, GroupSection } from './types';

const SECTIONS: readonly { key: GroupSection; label: string }[] = [
  { key: 'inventory', label: 'Inventar' },
  { key: 'quests', label: 'Quests' },
  { key: 'notes', label: 'Notizen' },
];

const readSection = (key: string | undefined): GroupSection | undefined => {
  try {
    const v = key === undefined ? null : localStorage.getItem(key);
    return SECTIONS.find((s) => s.key === v)?.key;
  } catch {
    return undefined;
  }
};

export function GroupPanel({ section = 'inventory', remember, active = true, ...p }: GroupPanelProps) {
  const [open, setOpen] = useState<GroupSection>(() => readSection(remember) ?? section);
  const pick = (key: GroupSection) => {
    setOpen(key);
    try {
      if (remember !== undefined) localStorage.setItem(remember, key);
    } catch {
      // Ohne Speicher beginnt es wieder mit dem Inventar.
    }
  };
  return (
    <div className="cs-sheet gr" lang="de">
      <div className="gr-tabs" role="tablist" aria-label="Gruppe">
        {SECTIONS.map((s) => (
          <button key={s.key} type="button" role="tab" aria-selected={open === s.key} className={open === s.key ? 'cs-on' : ''} onClick={() => pick(s.key)}>
            {s.label}
          </button>
        ))}
      </div>
      {p.view.room.state !== 'ok' && (
        <p className="cs-notice" role="status">
          Der Platz der Gruppe am Tisch ist {p.view.room.state === 'full' ? 'voll' : `zu ${p.view.room.percent} % voll`}. Platz schafft ihr, wenn ihr lange Notizen und alte Quests kürzt oder entfernt.
        </p>
      )}
      <div hidden={open !== 'inventory'}>
        <GroupInventory {...p} active={active && open === 'inventory'} />
      </div>
      <div hidden={open !== 'quests'}>
        <GroupQuests {...p} active={active && open === 'quests'} />
      </div>
      <div hidden={open !== 'notes'}>
        <GroupNotes {...p} active={active && open === 'notes'} />
      </div>
    </div>
  );
}
