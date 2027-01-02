import type { Facing } from '../types/data/index.ts'
import type { Stance, TileCoord } from './actor-tile.ts'
import type { GroundFor } from './set-down.ts'
import { THROW_TILES, throwGoal } from './throw-way.ts'
import { adjacentTile } from './trigger-at.ts'

const BACK: Readonly<Record<Facing, Facing>> = { up: 'down', down: 'up', left: 'right', right: 'left' }
const SIDES = Object.keys(BACK) as Facing[]

/** From where, and which way one has to look, the thing of `ground` is thrown into the water on `water`, or over it into more of it. */
export function stancesToThrowInto(ground: GroundFor, water: TileCoord): Stance[] {
  return SIDES.flatMap((facing) => {
    let at = water
    return Array.from({ length: THROW_TILES }, (): Stance => {
      at = adjacentTile(at.tileX, at.tileY, BACK[facing])
      return { ...at, facing }
    }).filter((from, i) => {
      const goal = throwGoal(ground, from)
      return goal?.aim?.into !== undefined && goal.steps > i
    })
  })
}

/** Which way to look at `at` so that the thing falls in on `water` or right beside it: nobody goes round a well for that. */
export function facingWaterBeside(ground: GroundFor, at: TileCoord, water: TileCoord): Facing | null {
  const isClose = (facing: Facing): boolean => {
    const { aim } = throwGoal(ground, { ...at, facing }) ?? {}
    return aim?.into !== undefined && Math.hypot(aim.tileX - water.tileX, aim.tileY - water.tileY) < 2
  }
  return SIDES.find(isClose) ?? null
}

/** Which way to look at `at` to throw the thing into some water toward `goal`, which is too far out; `null` = there is none. */
export function facingWaterToward(ground: GroundFor, at: TileCoord, goal: TileCoord): Facing | null {
  const nearer = (facing: Facing): number => {
    const next = adjacentTile(0, 0, facing)
    return next.tileX * (goal.tileX - at.tileX) + next.tileY * (goal.tileY - at.tileY)
  }
  const sides = SIDES.filter((facing) => nearer(facing) > 0).sort((a, b) => nearer(b) - nearer(a))
  return sides.find((facing) => throwGoal(ground, { ...at, facing })?.aim?.into !== undefined) ?? null
}
