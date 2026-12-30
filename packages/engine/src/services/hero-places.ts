import type { Entity, Scene } from 'excalibur'
import { CollisionComponent } from '../components/collision.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { TeleportComponent } from '../components/teleport.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { clampCameraFocus } from '../utils/play-camera.ts'
import type { TileCoord } from './actor-tile.ts'
import type { HeroStart } from './hero-start.ts'
import { mapPixelRect } from './map-bounds.ts'
import { readPlayView } from './play-camera.ts'
import { isTileOpen, isWaterToSwim } from './tile-entry.ts'
import { adjacentTile, triggerAt } from './trigger-at.ts'

/** No further than this from the first hero, in steps: enough for four in a dead end. */
const REACH = 3
/** What a step can set off. */
const STEPS = ['walk-onto', 'walk-off'] as const

/** At their sides first, so that they stand beside each other, and before them last. */
const ROUND: Readonly<Record<Facing, readonly Facing[]>> = {
  down: ['right', 'left', 'up', 'down'],
  up: ['left', 'right', 'down', 'up'],
  left: ['down', 'up', 'right', 'left'],
  right: ['up', 'down', 'left', 'right'],
}

/**
 * Where the others stand when the first hero is at `first`: the one answer for
 * a run that begins, a door, a loaded save and somebody who joins.
 *
 * Free tiles one gets to from there on foot, the nearest first, and nobody on
 * one of `taken`. Not in water, unless the first hero is in some, and not on or
 * behind anything that goes off under a step. Whoever finds none stands where the
 * first hero does: they walk through each other, and nobody is ever locked in.
 */
export function placesBeside(
  scene: Scene,
  map: MapResource,
  first: HeroStart,
  count: number,
  taken: readonly TileCoord[] = [],
): HeroStart[] {
  if (count === 0) return []
  const isFree = freeTiles(scene, map, first)
  const used = new Set([first, ...taken].map(nameOf))
  const found = reachable(first, isFree).filter((tile) => !used.has(nameOf(tile)))
  return Array.from({ length: count }, (_, i) => ({ ...(found[i] ?? tileOf(first)), facing: first.facing }))
}

/**
 * Where each of `playerIds` stands with the first hero at `first`: where a save
 * says they were (`saved`), if that is free and seen from there, else beside them.
 */
export function placesWithFirst(
  scene: Scene,
  map: MapResource,
  first: HeroStart,
  playerIds: readonly string[],
  saved?: ReadonlyMap<string, HeroStart>,
): HeroStart[] {
  const kept = playerIds.map((playerId) => {
    const place = saved?.get(playerId)
    return place && isPlaceKept(scene, map, first, place) ? place : null
  })
  const taken = kept.filter((place) => place !== null)
  const beside = placesBeside(scene, map, first, playerIds.length - taken.length, taken)
  return kept.map((place) => place ?? beside.shift() ?? first)
}

/**
 * Whether a hero who was on `place` when it was saved can stand there again and is seen from `first`.
 * Other heroes do not count, nor what goes off there: they stood there all the same.
 */
function isPlaceKept(scene: Scene, map: MapResource, first: TileCoord, place: TileCoord): boolean {
  if (!isTileOpen(map, place.tileX, place.tileY, true)) return false
  return (
    !thingsOn(scene).some((thing) => blocks(thing) && isOn(thing, place)) && isInPictureOf(scene, map, first, place)
  )
}

/** The tiles within {@link REACH} steps of `first`, the nearest first. */
function reachable(first: HeroStart, isFree: (tile: TileCoord) => boolean): TileCoord[] {
  const start = tileOf(first)
  const seen = new Set([nameOf(start)])
  const found: TileCoord[] = []
  let edge = [start]
  for (let steps = 0; steps < REACH; steps++) {
    const next: TileCoord[] = []
    for (const { tileX, tileY } of edge) {
      for (const side of ROUND[first.facing ?? 'down']) {
        const tile = adjacentTile(tileX, tileY, side)
        if (seen.has(nameOf(tile))) continue
        seen.add(nameOf(tile))
        if (isFree(tile)) next.push(tile)
      }
    }
    // Of tiles as many steps away, the one straight across a corner is nearer.
    found.push(...[...next].sort((a, b) => away(first, a) - away(first, b)))
    edge = next
  }
  return found
}

/** What tells whether a hero can be put on a tile. In water only when `from` is in some. */
function freeTiles(scene: Scene, map: MapResource, from: TileCoord): (tile: TileCoord) => boolean {
  const things = thingsOn(scene).filter((thing) => blocks(thing) || goesOff(thing))
  const swims = isWaterToSwim(map, from.tileX, from.tileY)
  return (tile) =>
    isTileOpen(map, tile.tileX, tile.tileY, swims) &&
    (swims || !isWaterToSwim(map, tile.tileX, tile.tileY)) &&
    !things.some((thing) => isOn(thing, tile))
}

const thingsOn = (scene: Scene): Entity[] =>
  scene.world.queryManager
    .createQuery([TileTransformComponent])
    .entities.filter((thing) => thing.isActive && !thing.has(PlayerComponent))

function isOn(thing: Entity, { tileX, tileY }: TileCoord): boolean {
  const at = thing.get(TileTransformComponent)
  return at?.tileX === tileX && at.tileY === tileY
}

/** A tile turns solid under a thing with the first frame of a run only, so the thing itself is asked. */
const blocks = (thing: Entity): boolean => thing.has(CollisionComponent) || thing.has(MovementComponent)

function goesOff(thing: Entity): boolean {
  if (thing.has(TeleportComponent)) return true
  const { tileX, tileY } = thing.get(TileTransformComponent) ?? {}
  if (tileX === undefined || tileY === undefined) return false
  return STEPS.some((on) => triggerAt(thing, tileX, tileY, on) !== null)
}

/** Whether `place` is seen whole while the camera is on `first`. */
function isInPictureOf(scene: Scene, { mapData }: MapResource, first: TileCoord, place: TileCoord): boolean {
  if (!scene.engine?.drawWidth) return true
  const view = readPlayView(scene, scene.engine, { width: 0, height: 0, offsetX: 0, offsetY: 0 })
  const { tileWidth, tileHeight } = mapData
  const middleOf = ({ tileX, tileY }: TileCoord) => ({ x: (tileX + 0.5) * tileWidth, y: (tileY + 0.5) * tileHeight })
  const camera = clampCameraFocus(middleOf(first), mapPixelRect(mapData), view)
  const at = middleOf(place)
  return (
    Math.abs(at.x - camera.x) <= (view.width - tileWidth) / 2 &&
    Math.abs(at.y - camera.y) <= (view.height - tileHeight) / 2
  )
}

const tileOf = ({ tileX, tileY }: TileCoord): TileCoord => ({ tileX, tileY })
const nameOf = ({ tileX, tileY }: TileCoord): string => `${tileX},${tileY}`
const away = (a: TileCoord, b: TileCoord): number => Math.hypot(a.tileX - b.tileX, a.tileY - b.tileY)
