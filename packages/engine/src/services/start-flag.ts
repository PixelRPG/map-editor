import type { ObjectPlacementPayload } from '../commands/object-placement.command.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import type { EntityDefinition, MapData, ObjectPlacement } from '../types/data/index.ts'

function isStart(placement: ObjectPlacement, library: readonly EntityDefinition[]): boolean {
  return !!resolvePlacementDefinition(placement, library)?.components.some(
    ({ type, spawnId = 'player' }) => type === 'spawn-point' && spawnId === 'player',
  )
}

/** The placements on a map that say where the hero begins, the one a run takes first. */
export function startFlags(
  map: Pick<MapData, 'objectPlacements'> | null | undefined,
  library: readonly EntityDefinition[],
): ObjectPlacement[] {
  return (map?.objectPlacements ?? []).filter((placement) => isStart(placement, library))
}

/**
 * What putting `placement` on the map comes to. A map has one start, for every
 * player: a second one would stand there and do nothing, so the first one moves,
 * which one undo takes back. Everything else is simply placed. `null` = refused:
 * the first one lies on a locked layer, which protects it here as anywhere.
 */
export function asPlaced(
  placement: ObjectPlacement,
  map: Pick<MapData, 'objectPlacements'> | null | undefined,
  library: readonly EntityDefinition[],
  isLayerLocked: (layerId: string) => boolean,
): ObjectPlacementPayload | null {
  const [first] = isStart(placement, library) ? startFlags(map, library) : []
  if (!first) return { placement }
  if (isLayerLocked(first.layerId)) return null
  const { layerId, tileX, tileY } = placement
  // Named here: on its own tile nothing changes, and an undo would take the start away.
  return { placement: { ...first, layerId, tileX, tileY }, replaced: first }
}
