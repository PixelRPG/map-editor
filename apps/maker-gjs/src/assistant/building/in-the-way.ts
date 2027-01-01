import {
  blockedTiles,
  type EntityDefinition,
  findArrivals,
  getComponentData,
  isPerson,
  presenceCondition,
  resolvePlacementDefinition,
  tileKey,
} from '@pixelrpg/engine'

import type { PaintChange } from '../../services/painted-between.ts'
import { type GameFacts, mapCalled } from '../game-facts.ts'
import { mapOnData, type Sheets } from './map-canvas.ts'
import { isWalkedOnto } from './places.ts'

export function isSolid(thing: EntityDefinition): boolean {
  const collision = getComponentData(thing, 'collision')
  return collision !== undefined && collision.blocking !== false
}

/** Somebody, or something solid. What one steps on may well lie where one comes in. */
const standsThere = (thing: EntityDefinition) => isPerson(thing) || isSolid(thing)

/** Whoever stands where the hero begins or comes in, a sentence for each. The Checkup only looks for walls there. */
function inTheWay(facts: GameFacts): string[] {
  const { data, maps } = facts
  const arrivals = Map.groupBy(findArrivals(data, maps), ({ mapId, tileX, tileY }) => `${mapId} ${tileX},${tileY}`)
  return maps.flatMap((map) => {
    const there = (map.objectPlacements ?? []).flatMap((placement) => {
      const thing = resolvePlacementDefinition(placement, data.entityLibrary ?? [])
      return thing ? [{ thing, tile: `${placement.tileX},${placement.tileY}` }] : []
    })
    const starts = new Set(there.filter(({ thing }) => getComponentData(thing, 'spawn-point')).map(({ tile }) => tile))
    return there
      .filter(({ thing }) => standsThere(thing))
      .flatMap(({ thing, tile }) => {
        const place = `${map.id} ${tile}`
        const from = arrivals.get(place)?.map((one) => (one.from ? mapCalled(facts, one.from.mapId) : 'somewhere else'))
        const where = [
          ...(starts.has(tile) ? ['the hero begins'] : []),
          ...(from ? [`one comes in from ${[...new Set(from)].join(' and ')}`] : []),
        ]
        const stands = presenceCondition(thing.components) ? 'stands at times' : 'stands'
        return where.length > 0 ? [`"${thing.name}" at ${place} ${stands} where ${where.join(', and where ')}.`] : []
      })
  })
}

/**
 * Says once of the people a call put on a map that one can walk through them, `null` where nobody would be
 * surprised. Whether they are solid is up to the template of a person (`entity-templates.ts`), as in the maker.
 */
export function walkedThrough(before: GameFacts, { data, maps }: GameFacts): string | null {
  const known = new Set(before.data.entityLibrary?.map(({ id }) => id))
  const placed = new Set(maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ defId }) => defId)))
  const names = (data.entityLibrary ?? [])
    .filter((one) => isPerson(one) && !known.has(one.id) && placed.has(one.id) && !isSolid(one))
    .map(({ name }) => name)
  return names.length > 0 ? `One can walk through ${names.join(' and ')}; "blocks": true changes that.` : null
}

/** Of {@link inTheWay} what a call brought. */
export function newlyInTheWay(before: GameFacts, after: GameFacts): string[] {
  const known = new Set(inTheWay(before))
  return inTheWay(after).filter((sentence) => !known.has(sentence))
}

/** Whom a call painted a wall over: somebody, what one steps on, or where the hero begins. */
export function newlyInWalls(before: GameFacts, after: GameFacts, painted: readonly PaintChange[], sheets: Sheets) {
  const known = new Set(painted.flatMap(({ mapId }) => inWalls(before, mapId, sheets)))
  return painted.flatMap(({ mapId }) => inWalls(after, mapId, sheets)).filter((sentence) => !known.has(sentence))
}

function inWalls({ data, maps }: GameFacts, mapId: string, sheets: Sheets): string[] {
  const map = maps.find(({ id }) => id === mapId)
  if (!map) return []
  const there = (map.objectPlacements ?? []).flatMap(({ defId, inline, ...placement }) => {
    const thing = resolvePlacementDefinition({ ...placement, defId, inline }, data.entityLibrary ?? [])
    const needsRoom = thing && (isPerson(thing) || isWalkedOnto(thing) || getComponentData(thing, 'spawn-point'))
    return needsRoom ? [{ name: thing.name, tileX: placement.tileX, tileY: placement.tileY }] : []
  })
  const walls = blockedTiles(mapOnData(structuredClone(map), sheets), there)
  return there
    .filter(({ tileX, tileY }) => walls.get(tileKey(tileX, tileY)) === 'whole')
    .map(({ name, tileX, tileY }) => `"${name}" at ${mapId} ${tileX},${tileY} is in a wall now.`)
}
