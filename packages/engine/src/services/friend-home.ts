import type { GameSaveRecord } from '../components/game-save-state.component.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { type FriendRecord, friendsOf } from '../format/save-record.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'

/** The thing with this id on a map of the project, as the map has it now. */
export type FindPlacement = (mapId: string, placementId: string) => ObjectPlacement | undefined

/** A friend as the project knows them today. */
export interface KnownFriend {
  readonly home: FriendRecord
  readonly placement: ObjectPlacement
  readonly definition: EntityDefinition
}

/** The maps those live on who come along with anybody. */
export function friendHomes({ players }: Pick<GameSaveRecord, 'players'>): string[] {
  return [...new Set(Object.values(players).flatMap((player) => friendsOf(player).map(({ mapId }) => mapId)))]
}

/**
 * Everybody who comes along with `playerId`, in the order they came. Without
 * those whom the author took away, or whose map or definition, and those in
 * whose place is somebody else. The record keeps their names: what is undone in
 * the editor comes back.
 */
export function friendsOfPlayer(
  record: Pick<GameSaveRecord, 'players'> | null | undefined,
  playerId: string,
  find: FindPlacement,
  library: readonly EntityDefinition[],
): KnownFriend[] {
  const player = record?.players[playerId]
  return (player ? friendsOf(player) : []).flatMap((home) => {
    const placement = find(home.mapId, home.placementId)
    const definition = placement && resolvePlacementDefinition(placement, library)
    return placement && definition?.id === home.entityId ? [{ home, placement, definition }] : []
  })
}
