import type { GameSaveRecord } from '../components/game-save-state.component.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import type { FriendRecord } from '../format/save-record.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'

/** The thing with this id on a map of the project, as the map has it now. */
export type FindPlacement = (mapId: string, placementId: string) => ObjectPlacement | undefined

/** A friend as the project knows them today. */
export interface KnownFriend {
  readonly home: FriendRecord
  readonly placement: ObjectPlacement
  readonly definition: EntityDefinition
}

/**
 * Who comes along with `playerId`; `null` for nobody. Also `null` when the
 * author took that person, their map or their definition away, or put somebody
 * else in their place. The record keeps the name then: what is undone in the
 * editor comes back.
 */
export function friendOfPlayer(
  record: Pick<GameSaveRecord, 'players'> | null | undefined,
  playerId: string,
  find: FindPlacement,
  library: readonly EntityDefinition[],
): KnownFriend | null {
  const home = record?.players[playerId]?.friend
  const placement = home && find(home.mapId, home.placementId)
  const definition = placement && resolvePlacementDefinition(placement, library)
  return definition?.id === home?.entityId && home && placement && definition ? { home, placement, definition } : null
}
