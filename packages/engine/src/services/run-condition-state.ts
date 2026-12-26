import {
  conditionStateFor,
  EMPTY_HELD,
  EMPTY_WORLD,
  type GameSaveRecord,
  playerHeldView,
} from '../components/game-save-state.component.ts'
import type { ConditionState } from '../types/data/Condition.ts'

/**
 * What a condition **inside a running list** reads: the world's flags as
 * the acting thing sees them, plus the bag, the gold, the friend, the
 * talks and the answers of the one player whose trigger started the run.
 *
 * This is deliberately NOT what `StateSystem` hands a state's `when`.
 * A state is a picture of the world and reads the union of every
 * player's bag ("somebody has the key, so the door stands open"); an
 * `if` inside a list answers a question about the person standing there
 * ("do YOU have the key?"). Two readers, two meanings, one function
 * each — so neither can drift into the other's.
 *
 * Pure and total: no record reads as a fresh game, and a player who has
 * never picked anything up carries nothing.
 *
 * @param record the playthrough's save record, or `null` in a rig without one
 * @param placementId the thing the run is attached to, for its `scope: 'thing'` flags
 * @param playerId whose bag, gold, friend, talks and answers the condition asks about
 */
export function runConditionState(
  record: GameSaveRecord | null | undefined,
  placementId: string | null,
  playerId: string,
): ConditionState {
  if (!record) return conditionStateFor(EMPTY_WORLD, placementId, EMPTY_HELD)
  return conditionStateFor(record.world, placementId, playerHeldView(record.players, playerId))
}
