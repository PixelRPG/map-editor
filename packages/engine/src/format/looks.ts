import type { GameProjectData } from '../types/data/GameProjectData.ts'
import type { MapData } from '../types/data/MapData.ts'
import { withParts } from '../utils/json-edit.ts'
import { findRoutineUsages } from './routine-usages.ts'

/** A tile the camera looks at in a scene. On which map it is, the step does not say: on the one the list runs on. */
export interface LookTile {
  readonly tileX: number
  readonly tileY: number
}

/** `data` with its camera looking elsewhere: `to` answers the new tile of a look, or `null` where it stays. */
export function withLooks<T>(data: T, to: (at: LookTile) => LookTile | null): T {
  return withParts(data, ({ type, target, tileX, tileY }) => {
    if (type !== 'camera-look-at' || target !== 'tile') return null
    const moved = typeof tileX === 'number' && typeof tileY === 'number' ? to({ tileX, tileY }) : null
    return moved && { tileX: moved.tileX, tileY: moved.tileY }
  })
}

/** A thing on a map, whose list runs there. */
export interface ListPlace {
  readonly mapId: string
  readonly placementId: string
}

/** From where the lists of the project run. */
export interface ListPlaces {
  /** Of a thing of the library: wherever it stands. */
  ofEntity(id: string): readonly ListPlace[]
  /** Of a routine: whoever calls it, also through another one; `null` where that can be anywhere, as from an item. */
  ofRoutine(id: string): readonly ListPlace[] | null
}

export function listPlaces(
  data: Pick<GameProjectData, 'entityLibrary' | 'items' | 'routines'>,
  maps: readonly Pick<MapData, 'id' | 'objectPlacements'>[],
): ListPlaces {
  const calls = findRoutineUsages(data, maps)
  const ofEntity = (entityId: string): ListPlace[] =>
    maps.flatMap(({ id: mapId, objectPlacements = [] }) =>
      objectPlacements.flatMap(({ id, defId }) => (defId === entityId ? [{ mapId, placementId: id }] : [])),
    )
  const ofRoutine = (id: string, seen: ReadonlySet<string>): ListPlace[] | null => {
    const all = (calls.get(id) ?? []).map(({ mapId, placementId, owner }): ListPlace[] | null => {
      if (mapId !== null && placementId !== null) return [{ mapId, placementId }]
      if (owner.kind === 'thing') return ofEntity(owner.id)
      if (owner.kind !== 'routine') return null
      return seen.has(owner.id) ? [] : ofRoutine(owner.id, new Set([...seen, owner.id]))
    })
    return all.some((places) => places === null) ? null : all.flatMap((places) => places ?? [])
  }
  return { ofEntity, ofRoutine: (id) => ofRoutine(id, new Set([id])) }
}
