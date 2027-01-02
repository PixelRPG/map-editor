import type { Actor, Entity, Scene } from 'excalibur'
import { CollisionComponent } from '../components/collision.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { TeleportComponent } from '../components/teleport.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { fitsInPicture, GROUP_MARGIN } from '../utils/group-picture.ts'
import type { TileCoord } from './actor-tile.ts'
import { filmedMap, groupStage, memberOn } from './group-film.ts'
import type { HeroStart } from './hero-start.ts'
import { heroesIn, standingOf } from './heroes.ts'
import { mapBottom, mapLeft, mapRight, mapTop } from './map-bounds.ts'
import { isTileOpen, isWaterToSwim } from './tile-entry.ts'
import { adjacentTile, triggerAt } from './trigger-at.ts'
import { heroesPlayedHere } from './whose-eyes.ts'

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
  return Array.from({ length: count }, (_, i) => ({ ...tileOf(found[i] ?? first), facing: first.facing }))
}

/** Where `hero` stands who comes to `first` in the middle of a run: beside them, on the tile of nobody else. */
export function placeBesideHero(scene: Scene, map: MapResource, first: Actor, hero: Actor): HeroStart {
  const others = heroesIn(scene).filter((one) => one !== hero && one !== first)
  const [place] = placesBeside(scene, map, standingOf(first), 1, others.map(standingOf))
  return place
}

/**
 * Where each of `playerIds` stands with the first hero at `first`: where a save
 * says they were (`saved`), if that is free and one picture shows them all, else beside them,
 * on no tile of `others`, who are there already.
 */
export function placesWithFirst(
  scene: Scene,
  map: MapResource,
  first: HeroStart,
  playerIds: readonly string[],
  saved?: ReadonlyMap<string, HeroStart>,
  others: readonly TileCoord[] = [],
): HeroStart[] {
  // One after another: two who each fit with the first hero need not fit with each other.
  const together: TileCoord[] = [first]
  const kept = playerIds.map((playerId) => {
    const place = saved?.get(playerId)
    if (!place || !isStandingRoom(scene, map, place) || !isInOnePicture(scene, map, [...together, place])) return null
    together.push(place)
    return place
  })
  const taken = kept.filter((place) => place !== null)
  const beside = placesBeside(scene, map, first, playerIds.length - taken.length, [...taken, ...others])
  return kept.map((place) => place ?? beside.shift() ?? first)
}

/**
 * The free tile nearest to a place of the map (`x` and `y` in tiles), wherever that is: for somebody who begins to play
 * in the middle of what they see. Not in water, not on or behind anything that goes off under a step, and on
 * nobody's tile. `null` = the whole map has none.
 */
export function freePlaceNear(scene: Scene, map: MapResource, { x, y }: { x: number; y: number }): TileCoord | null {
  const isFree = freeTiles(scene, map, null)
  const taken = new Set(heroesIn(scene).map(standingOf).map(nameOf))
  let best: TileCoord | null = null
  let least = Number.POSITIVE_INFINITY
  for (let tileY = mapTop(map.mapData); tileY < mapBottom(map.mapData); tileY++) {
    for (let tileX = mapLeft(map.mapData); tileX < mapRight(map.mapData); tileX++) {
      const far = Math.hypot(tileX + 0.5 - x, tileY + 0.5 - y)
      const tile = { tileX, tileY }
      // Asked last, and so of few: the map can have a quarter of a million tiles.
      if (far >= least || taken.has(nameOf(tile)) || !isFree(tile)) continue
      best = tile
      least = far
    }
  }
  return best
}

/**
 * The way for `hero` from where they stand to the nearest free tile, for somebody who
 * needs theirs: off the `way` of that one, on none of `taken`, and in the picture they
 * share. `null` = there is none. They stand at `at`, and go to the sides of its facing first.
 */
export function wayAside(
  scene: Scene,
  map: MapResource,
  hero: Actor,
  at: HeroStart,
  way: readonly TileCoord[],
  taken: readonly TileCoord[],
): readonly Facing[] | null {
  const used = new Set([at, ...way, ...taken].map(nameOf))
  const isAlone = !heroesPlayedHere(scene).includes(hero)
  const found = reachable(at, freeTiles(scene, map, at)).find(
    (tile) => !used.has(nameOf(tile)) && (isAlone || isInOnePicture(scene, map, [...taken, tile])),
  )
  return found?.way ?? null
}

/**
 * Whether a hero who was on `place` when it was saved can stand there again. Other
 * heroes do not count, nor what goes off there: they stood there all the same.
 */
export function isStandingRoom(scene: Scene, map: MapResource, place: TileCoord): boolean {
  if (!isTileOpen(map, place.tileX, place.tileY, true)) return false
  return !thingsOn(scene).some((thing) => blocks(thing) && isOn(thing, place))
}

interface TileInReach extends TileCoord {
  /** The steps from the first hero. */
  readonly way: readonly Facing[]
}

/** The tiles within {@link REACH} steps of `first`, the nearest first. */
function reachable(first: HeroStart, isFree: (tile: TileCoord) => boolean): TileInReach[] {
  const start: TileInReach = { ...tileOf(first), way: [] }
  const seen = new Set([nameOf(start)])
  const found: TileInReach[] = []
  let edge = [start]
  for (let steps = 0; steps < REACH; steps++) {
    const next: TileInReach[] = []
    for (const { tileX, tileY, way } of edge) {
      for (const side of ROUND[first.facing ?? 'down']) {
        const tile = adjacentTile(tileX, tileY, side)
        if (seen.has(nameOf(tile))) continue
        seen.add(nameOf(tile))
        if (isFree(tile)) next.push({ ...tile, way: [...way, side] })
      }
    }
    // Of tiles as many steps away, the one straight across a corner is nearer.
    found.push(...[...next].sort((a, b) => away(first, a) - away(first, b)))
    edge = next
  }
  return found
}

/** What tells whether a hero can be put on a tile. In water only when `from` is in some. */
function freeTiles(scene: Scene, map: MapResource, from: TileCoord | null): (tile: TileCoord) => boolean {
  const things = thingsOn(scene).filter((thing) => blocks(thing) || goesOff(thing))
  const swims = from !== null && isWaterToSwim(map, from.tileX, from.tileY)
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

/** Whether heroes on all of `places` are whole in one picture, where the edge of it would hold them. */
function isInOnePicture(scene: Scene, { mapData }: MapResource, places: readonly TileCoord[]): boolean {
  const map = filmedMap(mapData)
  const stage = groupStage(scene, map)
  const [figure] = heroesIn(scene)
  return (
    !stage ||
    !figure ||
    fitsInPicture(
      places.map((place) => memberOn(figure, place, map)),
      stage,
      GROUP_MARGIN.held,
    )
  )
}

const tileOf = ({ tileX, tileY }: TileCoord): TileCoord => ({ tileX, tileY })
const nameOf = ({ tileX, tileY }: TileCoord): string => `${tileX},${tileY}`
const away = (a: TileCoord, b: TileCoord): number => Math.hypot(a.tileX - b.tileX, a.tileY - b.tileY)
