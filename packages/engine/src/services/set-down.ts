import type { Entity, Scene } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { CollisionComponent } from '../components/collision.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { ItemComponent } from '../components/item.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { TeleportComponent } from '../components/teleport.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { Stance, TileCoord } from './actor-tile.ts'
import { keyOfTile } from './blocked-tiles.ts'
import { heroesIn, isHeroOn } from './heroes.ts'
import { isDryGround, isSpokenFor } from './moved-things.ts'
import { isOpenWater, isWaterThing } from './open-water.ts'
import { adjacentTile } from './trigger-at.ts'

/** So many steps away one still sees that it was put down, and by whom. */
export const SET_DOWN_REACH = 3

/** What one looks at first, then the sides, and behind them last. */
const ROUND: Readonly<Record<Facing, readonly Facing[]>> = {
  down: ['down', 'right', 'left', 'up'],
  up: ['up', 'left', 'right', 'down'],
  left: ['left', 'down', 'up', 'right'],
  right: ['right', 'up', 'down', 'left'],
}

export interface SetDownWish {
  /** The steps from there; absent = {@link SET_DOWN_REACH}. */
  readonly reach?: number
  /** Tiles somebody else needs. */
  readonly keepsOff?: readonly TileCoord[]
}

/**
 * The one answer to where a thing can be put: the tile in front of whoever is at `from`, else the
 * nearest one. `null` = there is none within reach.
 *
 * Somebody can always walk there and lift it again. So it is a tile one gets to on foot, over other
 * things that can be carried away if need be, and with nothing on it that goes off, has a word for the button, or
 * may come back there. No hero stands on it, and none of them would put theirs there.
 */
export function placeFor(
  { isFree, isPassable }: GroundFor,
  from: Stance,
  { reach = SET_DOWN_REACH, keepsOff = [] }: SetDownWish = {},
): TileCoord | null {
  const neededByOthers = new Set(keepsOff.map(keyOfTile))
  const seen = new Set([keyOfTile(from)])
  let edge: TileCoord[] = [from]
  for (let steps = 0; steps < reach && edge.length > 0; steps++) {
    const next: TileCoord[] = []
    for (const { tileX, tileY } of edge) {
      for (const side of ROUND[from.facing]) {
        const tile = adjacentTile(tileX, tileY, side)
        if (seen.has(keyOfTile(tile))) continue
        seen.add(keyOfTile(tile))
        if (isFree(tile) && !neededByOthers.has(keyOfTile(tile))) return tile
        if (isPassable(tile)) next.push(tile)
      }
    }
    edge = next
  }
  return null
}

/** What the tiles are for something that is carried. */
export interface GroundFor {
  readonly scene: Scene
  readonly map: MapResource
  readonly thing: Entity
  /** It can be put there, and be lifted again. */
  readonly isFree: (tile: TileCoord) => boolean
  /** One gets past there on foot, if need be by carrying something else away. */
  readonly isPassable: (tile: TileCoord) => boolean
  /** Nothing stops it there in the air: ground one can walk on, with nobody and nothing on it but heroes. */
  readonly isOpen: (tile: TileCoord) => boolean
  /** It falls into water there, if nobody swims in the way. */
  readonly isWater: (tile: TileCoord) => boolean
}

/**
 * Goes through all things of the map, so ask for it once and hand it on to all who want to know something
 * in the same moment. It holds no longer than that.
 */
export function groundFor(scene: Scene, map: MapResource, thing: Entity): GroundFor {
  const things = scene.world.queryManager
    .createQuery([TileTransformComponent])
    .entities.filter((one) => one !== thing && one.isActive)
  const at = new Map<string, Entity[]>()
  for (const one of things) {
    const name = keyOfTile(one.get(TileTransformComponent))
    at.set(name, [...(at.get(name) ?? []), one])
  }
  const on = (tile: TileCoord): readonly Entity[] => at.get(keyOfTile(tile)) ?? []
  const taken = new Set<string>()
  for (const hero of heroesIn(scene)) {
    const carries = hero.get(CarriesComponent)
    if (carries && carries.thing !== thing) taken.add(keyOfTile(carries.place))
  }
  const world = SessionState.get(scene, GameSaveStateComponent)?.world
  const id = thing.get(PlacementIdComponent)?.id
  // It is what closes the tile it stands on.
  const own = thing.get(TileTransformComponent)
  const isDry = (tile: TileCoord): boolean =>
    isDryGround(map, tile) || (own?.tileX === tile.tileX && own.tileY === tile.tileY)
  const isOpen = (tile: TileCoord): boolean => isDry(tile) && !on(tile).some(needsItsTile)
  const isFree = (tile: TileCoord): boolean =>
    !taken.has(keyOfTile(tile)) &&
    isOpen(tile) &&
    !isHeroOn(scene, tile, []) &&
    !isSpokenFor(map.mapData, tile, id, world)
  const isPassable = (tile: TileCoord): boolean => {
    const there = on(tile)
    if (there.some((one) => one.has(TeleportComponent))) return false
    // It can be carried away, so it is no wall.
    if (there.some((one) => one.has(CarriableComponent))) return true
    return isDry(tile) && !there.some((one) => one.has(CollisionComponent))
  }
  // Something that only goes off is no lid on the water.
  const isWater = (tile: TileCoord): boolean =>
    isOpenWater(scene, map, tile, on(tile)) && !on(tile).some((one) => takesRoom(one) && !isWaterThing(map, one))
  return { scene, map, thing, isFree, isPassable, isOpen, isWater }
}

/** Whether `thing` cannot share its tile: it is solid, walks, can be taken, or does something. */
function needsItsTile(thing: Entity): boolean {
  if (takesRoom(thing)) return true
  const on = thing.get(TriggerComponent)?.on
  return on !== undefined && on !== 'none'
}

/** Whether there is a body, something to take or a door. */
function takesRoom(thing: Entity): boolean {
  return (
    thing.has(CollisionComponent) ||
    thing.has(MovementComponent) ||
    thing.has(ItemComponent) ||
    thing.has(TeleportComponent)
  )
}
