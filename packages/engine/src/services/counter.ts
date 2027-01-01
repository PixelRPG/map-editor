import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import type { TileCoord } from './actor-tile.ts'
import { collisionsAt, tileKey } from './blocked-tiles.ts'
import { adjacentTile } from './trigger-at.ts'

/** So many tiles a counter may be deep, its top and its front. At a deeper table one sits, and does not sell. */
export const COUNTER_TILES = 2

/** What is painted on a tile: a counter one talks over, a `wall`, or nothing in the way. */
export type CounterGround = 'counter' | 'wall' | 'free'

/** A tile beside a counter, and where one looks from there. */
export interface CounterPlace extends TileCoord {
  readonly facing: Facing
}

const FROM: readonly (readonly [away: Facing, facing: Facing])[] = [
  ['down', 'up'],
  ['up', 'down'],
  ['left', 'right'],
  ['right', 'left'],
]

/**
 * From where one talks to whoever stands at `person` over a counter: in a straight line, with one
 * or two tiles of counter between both, and nothing else. Whoever stands in a wall is not reached.
 *
 * This is all of the rule about the map. The button, its word, a tap and the Checkup go by it;
 * who answers over a counter is for them (`answersOverCounter`).
 */
export function placesOverCounter(person: TileCoord, groundAt: (at: TileCoord) => CounterGround): CounterPlace[] {
  if (groundAt(person) !== 'free') return []
  return FROM.flatMap(([away, facing]) => {
    let at: TileCoord = adjacentTile(person.tileX, person.tileY, away)
    let deep = 0
    for (; deep <= COUNTER_TILES && groundAt(at) === 'counter'; deep++) at = adjacentTile(at.tileX, at.tileY, away)
    return deep > 0 && deep <= COUNTER_TILES && groundAt(at) === 'free' ? [{ ...at, facing }] : []
  })
}

/** What `map` has for {@link placesOverCounter}, each tile looked up once. */
export function counterGroundOf(map: MapResource): (at: TileCoord) => CounterGround {
  const known = new Map<string, CounterGround>()
  return (at) => {
    const key = tileKey(at.tileX, at.tileY)
    let ground = known.get(key)
    if (!ground) {
      const found = collisionsAt(map, [at]).get(key)
      // Half a tile in the way, like the back of a chair, leaves room for somebody.
      const isWall = found?.solid && !found.colliders?.length
      ground = found?.isCounter ? 'counter' : isWall ? 'wall' : 'free'
      known.set(key, ground)
    }
    return ground
  }
}
