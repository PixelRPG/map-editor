import {
  conditionStateFor,
  EMPTY_HELD,
  EMPTY_WORLD,
  heldViewOf,
  type RunMemory,
} from '../components/game-save-state.component.ts'
import type { ConditionState } from '../types/data/Condition.ts'

/**
 * What a condition inside a running list, or of a task, reads: the world's flags as the
 * acting thing sees them, and what the group has together. A state's `when` reads the
 * same (`StateSystem`), so a list never says that something is missing which has just
 * opened the door beside it. Coins alone are not the group's: a list takes them from one
 * purse (`change-gold`), so it asks that purse.
 *
 * Pure and total: no record reads as a fresh game.
 *
 * @param run the store of the scene, or a bare record: then one plays
 * @param placementId the thing the run is attached to, for its `scope: 'thing'` flags
 * @param payerId whose purse the list takes coins from; absent = the fullest one counts
 */
export function runConditionState(
  run: RunMemory | null | undefined,
  placementId: string | null,
  payerId?: string,
): ConditionState {
  if (!run) return conditionStateFor(EMPTY_WORLD, placementId, EMPTY_HELD)
  const state = conditionStateFor(run.world, placementId, heldViewOf(run))
  return payerId === undefined ? state : { ...state, gold: run.players[payerId]?.gold ?? 0 }
}
