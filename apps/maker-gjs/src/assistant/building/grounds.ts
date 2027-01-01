import { type MapData, type MapFloor, type MapResource, sameJsonValue, SetMapFloorCommand } from '@pixelrpg/engine'

import { edgesThatStay, groundProblem, withGround, withOwnEdges } from '../../services/map-ground.ts'
import type { ProjectStore } from '../../services/project-store.ts'
import type { Asked } from '../asked.ts'
import { mapOnData, type Tile } from './map-canvas.ts'
import { floorAsked } from './new-maps.ts'
import type { Work } from './work.ts'

/** Another ground for a map, by the tile the eraser gives back; `null` where it names none. The tiles are in `PaintChange`. */
export interface FloorChange {
  readonly mapId: string
  readonly before: MapFloor | null
  readonly after: MapFloor | null
}

/** Lays another ground on all of a map of the copy, as the maker does it by hand ({@link withGround}). */
export function giveGround(map: MapData, asked: Asked, { names, ground, sheets }: Work): void {
  const problem = groundProblem(map)
  if (problem?.kind === 'holes') {
    asked.refuse('ground', `has nothing to take the place of: the ground of ${map.id} has holes. "paint" it`)
  }
  const { spriteSetId, floorSpriteId: spriteId } = floorAsked(asked, sheets, map)
  if (problem?.kind === 'shut') {
    asked.refuse('ground', `is on the layer "${problem.layer}", which is locked in the maker, or hidden`)
  }
  Object.assign(map, withGround(map, { spriteSetId, spriteId }, sheets))
  const resource = mapOnData(map, sheets)
  ground.set(map.id, resource)
  const edged = edgesThatStay(resource)
  if (edged.length > 0) {
    names.draft.notes.push(
      `${edged.join(', ')} on ${map.id} ${edged.length > 1 ? 'have' : 'has'} edges drawn with a ground of their own, and they stay as they are.`,
    )
  }
}

/** What is seen of `map` once `tiles` were painted and the letters do not show: the shore of a lake has a ground too. */
export function edgesSeen({ layers }: MapData, tiles: readonly Tile[], resource: MapResource): string[] {
  const painted = new Set(tiles.map(({ x, y }) => `${x},${y}`))
  const sprites = layers.flatMap((layer) => (layer.sprites ?? []).filter(({ x, y }) => painted.has(`${x},${y}`)))
  return withOwnEdges(sprites, resource).map(
    (name) => `${name} has an edge drawn with a ground of its own, and a strip of that is seen beside any other.`,
  )
}

const floorOf = ({ floor }: MapData): MapFloor | null => floor ?? null

export function floorBetween(before: MapData | undefined, after: MapData): FloorChange[] {
  if (!before || sameJsonValue(floorOf(before), floorOf(after))) return []
  return [{ mapId: after.id, before: floorOf(before), after: floorOf(after) }]
}

/** The same in the game, for friends as well. */
export const changeFloor = (store: ProjectStore, { mapId, before, after }: FloorChange): boolean =>
  store.editMap(mapId, () => new SetMapFloorCommand({ before, after }))

/** Gives a map of the copy the ground it named before `change`. `false`: it was changed again since. */
export function floorTakenBack(maps: readonly MapData[], { mapId, before, after }: FloorChange): boolean {
  const map = maps.find(({ id }) => id === mapId)
  if (!map || sameJsonValue(floorOf(map), before)) return true
  if (!sameJsonValue(floorOf(map), after)) return false
  if (before) map.floor = before
  else delete map.floor
  return true
}
