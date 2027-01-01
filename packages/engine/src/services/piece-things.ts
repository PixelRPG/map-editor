import { PlaceObjectCommand } from '../commands/object-placement.command.ts'
import { basePlacementDefinition, resolvePlacementDefinition } from '../entity/data-access.ts'
import { placementOverridesFrom } from '../entity/placement-overrides.ts'
import { roundStops, withRoundStops } from '../entity/round.ts'
import type { PieceThing } from '../resource/tile-stamp.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { EntityDefinition, MapData, ObjectPlacement } from '../types/data/index.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import { areObjectsVisible } from './editor-view.ts'
import { isInBounds } from './map-bounds.ts'
import { makePlacementId } from './placement-id.ts'
import { startFlags } from './start-flag.ts'
import { withAskers } from '../format/questions.ts'

/**
 * The signs, doors and people of a piece of the map. A copy of one is a thing
 * of its own: what a scene or a rule says about the first stays with the first.
 */

interface Corner {
  readonly x: number
  readonly y: number
}

/** The things of the map that can go into a piece: none while they are hidden. The start cannot: a map has one, and a copy would move it. */
export function thingsToTake(scene: MapScene): ObjectPlacement[] {
  if (!areObjectsVisible(scene)) return []
  const { mapResource, entityLibrary = [] } = scene
  const map = mapResource?.mapData
  const starts = new Set(startFlags(map, entityLibrary))
  return (map?.objectPlacements ?? []).filter((placement) => !starts.has(placement))
}

/** The steps that put `things` on the map in `scene`, the top left cell of their piece at `origin`. */
export function thingCommands(
  { mapResource, entityLibrary = [] }: MapScene,
  things: readonly { readonly layerId: string; readonly thing: PieceThing }[],
  origin: Corner,
): PlaceObjectCommand[] {
  const map = mapResource?.mapData
  if (!map) return []
  return things.flatMap(({ layerId, thing }) => {
    const placement = copyOf(thing, { layerId, origin, map, library: entityLibrary })
    // A second tap on the same place would put a second one on the first, where nobody sees it.
    const isThere = map.objectPlacements?.some((other) => sameJsonValue(nameless(other), nameless(placement)))
    return isInBounds(map, placement.tileX, placement.tileY) && !isThere ? [new PlaceObjectCommand({ placement })] : []
  })
}

interface Landing {
  readonly layerId: string
  readonly origin: Corner
  readonly map: MapData
  readonly library: readonly EntityDefinition[]
}

function copyOf({ x, y, placement }: PieceThing, { layerId, origin, map, library }: Landing): ObjectPlacement {
  const [tileX, tileY] = [origin.x + x, origin.y + y]
  const id = makePlacementId(tileX, tileY)
  // A question about its own answers is about those the copy gets.
  const own = withAskers(placement, (by) =>
    by.kind === 'placement' && by.id === placement.id ? { ...by, mapId: map.id, id } : null,
  )
  const copy: ObjectPlacement = { ...own, id, layerId, tileX, tileY }
  if (copy.inline) copy.inline = { ...copy.inline, id }
  return withRoundFrom(placement, copy, map, library)
}

/** `moved` with the round of whoever it is drawn around its new place; `before` is the same one where it stood. */
export function withRoundFrom(
  before: ObjectPlacement,
  moved: ObjectPlacement,
  map: MapData,
  library: readonly EntityDefinition[],
): ObjectPlacement {
  const base = basePlacementDefinition(moved, library)
  const now = resolvePlacementDefinition(moved, library)
  const stops = now ? roundStops(now.components) : []
  if (!base || !now || stops.length === 0) return moved
  const others = stops
    .map((stop) => ({
      tileX: stop.tileX + moved.tileX - before.tileX,
      tileY: stop.tileY + moved.tileY - before.tileY,
    }))
    .filter((stop) => isInBounds(map, stop.tileX, stop.tileY))
  const overrides = placementOverridesFrom(base, { ...now, components: withRoundStops(now.components, others) })
  return overrides ? { ...moved, overrides } : moved
}

/** All of a placement but its names. */
function nameless({ id: _id, inline, ...rest }: ObjectPlacement): unknown {
  return inline ? { ...rest, inline: { ...inline, id: '' } } : rest
}
