import {
  type EntityDefinition,
  findArrivals,
  getComponentData,
  isPerson,
  presenceCondition,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'

import { type GameFacts, mapCalled } from '../game-facts.ts'

function isSolid(thing: EntityDefinition): boolean {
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
