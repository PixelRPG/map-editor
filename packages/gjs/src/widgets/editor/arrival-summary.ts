import { gettext as _ } from 'gettext'
import type { DoorTargetState } from './door-target.model.ts'

/** What a "Goes to" row says, for a door and for a teleport action. */
export interface ArrivalSummary {
  /** The destination as a sentence — "Tree House · (10, 12)", "Nowhere yet". */
  readonly summary: string
  /** The target names a map the project does not have. */
  readonly broken: boolean
}

/**
 * The model decides WHAT the state is; this decides how to say it.
 * `broken` keeps the target id in the sentence on purpose — it is the
 * only clue left about which map went missing, and the user is the one
 * who renamed or deleted it.
 */
export function arrivalSummary(state: DoorTargetState): ArrivalSummary {
  switch (state.kind) {
    case 'unset':
      return { summary: _('Nowhere yet'), broken: false }
    case 'broken':
      return { summary: _('Missing map “%s”').replace('%s', () => state.targetMapId), broken: true }
    case 'set':
      return { summary: `${state.mapName} · (${state.tile.x}, ${state.tile.y})`, broken: false }
  }
}
