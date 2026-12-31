import type { Facing } from '../types/data/Facing.ts'
import type { SpriteRef } from '../types/MenuPage.ts'

/** A picture somebody left on the floor. */
export interface Trace {
  readonly mapId: string
  readonly tileX: number
  readonly tileY: number
  readonly picture: SpriteRef
  /** The way they went. The picture is drawn as if that were 'up'. */
  readonly towards: Facing
}

/** What somebody has on their shoes, and for how many tiles more. */
export interface Trail {
  readonly picture: SpriteRef
  readonly left: number
}

/**
 * What lies on the floors of a run, the oldest first, and what is still on
 * whose shoes. It lives as long as the run and is in no save: a floor is clean
 * after a load. See `docs/concepts/action-sequencer.md` § A trace.
 */
export interface Traces {
  readonly lying: readonly Trace[]
  /** By player id. */
  readonly shoes: Readonly<Record<string, Trail>>
}

/** More than this do not lie on all maps together: then the oldest goes. */
export const MOST_TRACES = 40

export const NO_TRACES: Traces = { lying: [], shoes: {} }

/** `playerId` has stepped into something. It takes the place of what was on their shoes. */
export function withTrail({ lying, shoes }: Traces, playerId: string, trail: Trail): Traces {
  return { lying, shoes: { ...shoes, [playerId]: trail } }
}

/** `playerId` has left a tile: it has their trace on it from now on, if there is anything on their shoes. */
export function steppedOff(traces: Traces, playerId: string, tile: Omit<Trace, 'picture'>): Traces {
  const { [playerId]: trail, ...others } = traces.shoes
  if (!trail) return traces
  const isThere = ({ mapId, tileX, tileY }: Trace) =>
    mapId === tile.mapId && tileX === tile.tileX && tileY === tile.tileY
  const lying = [...traces.lying.filter((one) => !isThere(one)), { ...tile, picture: trail.picture }]
  const shoes = trail.left > 1 ? { ...others, [playerId]: { ...trail, left: trail.left - 1 } } : others
  return { lying: lying.slice(-MOST_TRACES), shoes }
}
