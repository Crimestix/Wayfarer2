/** Feldsätze der Kampagne, einmal je Stand des Workspace berechnet – geteilt von Editor, Werte, Begegnung und Tisch. */
import { findFieldSets, type FieldSet } from '../domain/stats';
import type { Workspace } from '../storage/workspace';
import { useWorkspace } from '../ui/context';

let cache: { ws: Workspace; version: number; sets: FieldSet[] } | null = null;

export function fieldSetsOf(ws: Workspace): FieldSet[] {
  const version = ws.getVersion();
  if (cache?.ws !== ws || cache.version !== version) cache = { ws, version, sets: findFieldSets(ws.all()) };
  return cache.sets;
}

export function useFieldSets(): FieldSet[] {
  return fieldSetsOf(useWorkspace());
}
