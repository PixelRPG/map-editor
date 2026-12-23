import type { EventEmitter } from 'excalibur'
import { resolveUiSkin } from '../services/ui-skin.ts'
import { applyUiSet, type UiSetPayload } from '../sync/project-operations.ts'
import type { GameProjectData } from '../types/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'

/**
 * Bring the running engine's copy of the project's `ui` up to date and say so
 * when the skin on screen is a different one. Compared by the resolved skin,
 * so writing a default out in full redraws nothing.
 */
export function applyUiEdit(
  data: GameProjectData,
  events: Pick<EventEmitter<EngineEventMap>, 'emit'>,
  edit: UiSetPayload,
): void {
  const before = JSON.stringify(resolveUiSkin(data.ui?.skin))
  if (!applyUiSet(data, edit)) return
  const skin = resolveUiSkin(data.ui?.skin)
  if (JSON.stringify(skin) !== before) events.emit(EngineEvent.UI_SKIN_CHANGED, { skin })
}
