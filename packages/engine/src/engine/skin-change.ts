import type { EventEmitter } from 'excalibur'
import { resolveUiSkin } from '../services/ui-skin.ts'
import { EngineEvent, type EngineEventMap, type GameProjectData } from '../types/index.ts'

/** The skin the project resolves to, as text: writing a default out in full gives the same one. */
export function skinKey(data: GameProjectData): string {
  return JSON.stringify(resolveUiSkin(data.ui?.skin))
}

/** Emit `UI_SKIN_CHANGED` when the skin is not the one `last` names; returns the key of the present one. */
export function announceSkinChange(
  data: GameProjectData,
  events: Pick<EventEmitter<EngineEventMap>, 'emit'>,
  last: string,
): string {
  const now = skinKey(data)
  if (now !== last) events.emit(EngineEvent.UI_SKIN_CHANGED, { skin: resolveUiSkin(data.ui?.skin) })
  return now
}
