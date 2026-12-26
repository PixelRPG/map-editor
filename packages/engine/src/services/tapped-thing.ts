import { type Actor, type Entity, GraphicsComponent } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import type { TapTarget } from '../components/tap-walk.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { actionWord, lacksWords } from './action-word.ts'
import { actorFoot, type TileCoord } from './actor-tile.ts'
import type { TileSize } from './foot-step.ts'
import { triggerAt } from './trigger-at.ts'

/** So far beside somebody one strikes at a finger still means them, in tiles: they do not stand still for it. */
const STRIKE_MARGIN = 0.5

/** The tile `thing` stands on now. An enemy walks by pixels, so for one it is where the feet are. */
export function tileOf(thing: Entity, { width, height }: TileSize): TileCoord | null {
  const at = thing.get(TileTransformComponent)
  if (at && !thing.has(StatsRuntimeComponent)) return { tileX: at.tileX, tileY: at.tileY }
  const actor = thing as Actor
  if (!actor.pos) return null
  const { x, y } = actorFoot(actor)
  return { tileX: Math.floor(x / width), tileY: Math.floor(y / height) }
}

/**
 * What one can do with `thing` by a button, or `null`. Somebody without words
 * is still somebody one goes to, and no ground to walk onto.
 */
export function deedOf(thing: Entity): TapTarget['deed'] | null {
  const at = thing.get(TileTransformComponent)
  const hasButton = at && triggerAt(thing, at.tileX, at.tileY, 'action-button')
  if (hasButton && actionWord(thing)) return 'use'
  const hp = thing.get(StatsRuntimeComponent)?.hp ?? 0
  if (hp > 0 && !thing.has(CompanionComponent)) return 'strike'
  return hasButton && lacksWords(thing) ? 'use' : null
}

/**
 * What a tap at `point` (world pixels) is on, of `things` one can do something
 * with: the one on that tile, else the one whose picture is there, for the head
 * of a person is over the tile above them, else an enemy just beside it. The
 * foremost of two. `null` is the ground, also where something lies that one
 * only walks onto.
 */
export function tappedThing(
  things: readonly Entity[],
  point: { readonly x: number; readonly y: number },
  size: TileSize,
): TapTarget | null {
  let found: TapTarget | null = null
  let best = { rank: Number.POSITIVE_INFINITY, y: 0 }
  for (const thing of things) {
    if (!thing.isActive || !(thing as Actor).pos) continue
    const rank = nearness(thing, point, size)
    const { y } = actorFoot(thing as Actor)
    if (rank === Number.POSITIVE_INFINITY || rank > best.rank || (rank === best.rank && y <= best.y)) continue
    const deed = deedOf(thing)
    if (!deed || (rank === NEAR && deed !== 'strike')) continue
    found = { thing, deed }
    best = { rank, y }
  }
  return found
}

const [ON_TILE, ON_PICTURE, NEAR] = [0, 1, 2]

function nearness(thing: Entity, { x, y }: { readonly x: number; readonly y: number }, size: TileSize): number {
  const at = tileOf(thing, size)
  if (at && Math.floor(x / size.width) === at.tileX && Math.floor(y / size.height) === at.tileY) return ON_TILE
  const picture = thing.get(GraphicsComponent)
  if (!picture?.isVisible || !picture.current) return Number.POSITIVE_INFINITY
  const { left, right, top, bottom } = picture.bounds
  const isWithin = (margin: number) =>
    x >= left - margin && x < right + margin && y >= top - margin && y < bottom + margin
  if (isWithin(0)) return ON_PICTURE
  return isWithin(STRIKE_MARGIN * size.width) ? NEAR : Number.POSITIVE_INFINITY
}
