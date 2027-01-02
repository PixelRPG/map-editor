import type { Entity, Scene } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import type { TileCoord } from './actor-tile.ts'
import type { SetDownFrom } from './set-down.ts'
import { THROW_TILES, throwGoal } from './throw-way.ts'
import { adjacentTile } from './trigger-at.ts'

const BACK: Readonly<Record<Facing, Facing>> = { up: 'down', down: 'up', left: 'right', right: 'left' }
const SIDES = Object.keys(BACK) as Facing[]

/** From where, and which way one has to look, `thing` is thrown into the water on `water`, or over it into more of it. */
export function stancesToThrowInto(scene: Scene, map: MapResource, thing: Entity, water: TileCoord): SetDownFrom[] {
  return SIDES.flatMap((facing) => {
    let at = water
    return Array.from({ length: THROW_TILES }, (): SetDownFrom => {
      at = adjacentTile(at.tileX, at.tileY, BACK[facing])
      return { ...at, facing }
    }).filter((from, i) => {
      const goal = throwGoal(scene, map, thing, from)
      return goal?.into !== undefined && goal.steps > i
    })
  })
}

/** Which way to look at `at` so that `thing` falls in on `water` or right beside it: nobody goes round a well for that. */
export function facingWaterBeside(
  scene: Scene,
  map: MapResource,
  thing: Entity,
  at: TileCoord,
  water: TileCoord,
): Facing | null {
  const isClose = (facing: Facing): boolean => {
    const { into, aim } = throwGoal(scene, map, thing, { ...at, facing }) ?? {}
    return into !== undefined && !!aim && Math.hypot(aim.tileX - water.tileX, aim.tileY - water.tileY) < 2
  }
  return SIDES.find(isClose) ?? null
}

/** Which way to look at `at` to throw `thing` into some water toward `goal`, which is too far out; `null` = there is none. */
export function facingWaterToward(
  scene: Scene,
  map: MapResource,
  thing: Entity,
  at: TileCoord,
  goal: TileCoord,
): Facing | null {
  const nearer = (facing: Facing): number => {
    const next = adjacentTile(0, 0, facing)
    return next.tileX * (goal.tileX - at.tileX) + next.tileY * (goal.tileY - at.tileY)
  }
  const sides = SIDES.filter((facing) => nearer(facing) > 0).sort((a, b) => nearer(b) - nearer(a))
  return sides.find((facing) => throwGoal(scene, map, thing, { ...at, facing })?.into !== undefined) ?? null
}
