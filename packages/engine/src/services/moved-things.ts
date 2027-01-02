import type { Scene } from 'excalibur'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import type { WorldRecord } from '../format/save-record.ts'
import { asObject } from '../utils/checks.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { EntityDefinition, MapData, ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileCoord } from './actor-tile.ts'
import { placementById } from './map-lookup.ts'
import { isTileOpen } from './tile-entry.ts'
import { tilePropertiesAt } from './tile-surface.ts'

type Run = Pick<WorldRecord, 'components' | 'removedThings'> | null | undefined

/**
 * Where a thing is that somebody carried away. It is in the save record under
 * `world.components[placementId].carriable`, from the lift on, so a door and a save need
 * nothing of their own. Beside the tile it keeps the one the map had it on: if the author
 * has moved the thing since, the author is right.
 */
const KEY = 'carriable'

/** The tile `placement` is on in a run: where somebody left it, else where the map has it. */
export function tileInRun(
  placement: ObjectPlacement,
  { components }: Pick<EntityDefinition, 'components'>,
  mapResource: MapResource,
  registry: ComponentSpecRegistry,
  world: Run,
): TileCoord {
  const home = { tileX: placement.tileX, tileY: placement.tileY }
  // With the game system off a thing is where the map has it.
  const isCarriable = registry[KEY] !== undefined && components.some(({ type }) => type === KEY)
  const left = isCarriable ? leftAt(placement, world) : null
  // The map may be another one by now.
  const isUsable =
    left && isDryGround(mapResource, left) && !isSpokenFor(mapResource.mapData, left, placement.id, world)
  return isUsable ? left : home
}

/** Write down that `placementId` is on `tile` now. */
export function rememberTile(scene: Scene, { mapData }: MapResource, placementId: string, tile: TileCoord): void {
  const store = SessionState.get(scene, GameSaveStateComponent)
  const placement = placementById(mapData, placementId)
  if (!store || !placement) return
  const { tileX, tileY } = tile
  const before = leftAt(placement, store.world)
  const isHome = tileX === placement.tileX && tileY === placement.tileY
  if (before ? before.tileX === tileX && before.tileY === tileY : isHome) return
  const changed = store.commit(({ world }) => {
    const { [KEY]: _, ...others } = world.components[placementId] ?? {}
    if (!isHome) others[KEY] = { tileX, tileY, homeX: placement.tileX, homeY: placement.tileY }
    if (Object.keys(others).length > 0) world.components[placementId] = others
    else delete world.components[placementId]
  })
  if (changed) SessionState.notifyMutation(scene, store)
}

/** Where `placementId` was left says nothing any more: it is gone for good. */
export function forgetTile({ components }: Pick<WorldRecord, 'components'>, placementId: string): void {
  const { [KEY]: left, ...others } = components[placementId] ?? {}
  if (left === undefined) return
  if (Object.keys(others).length > 0) components[placementId] = others
  else delete components[placementId]
}

/**
 * Whether something can stand on that tile as far as the ground goes. Never in water, whether one swims in it or not.
 * **Asks who puts something down**, not who swims (`isWaterToSwim`) or throws (`openWaterAt`).
 */
export function isDryGround(mapResource: MapResource, { tileX, tileY }: TileCoord): boolean {
  return isTileOpen(mapResource, tileX, tileY) && tilePropertiesAt(mapResource, tileX, tileY).surface !== 'water'
}

/**
 * Whether another thing needs that tile, one that is there or may come back: a gate that
 * shuts, somebody who is at home again after a load, an enemy that returns, a pot in pieces. What
 * was carried away needs the tile where it was left, and what is gone for good needs none.
 */
export function isSpokenFor(
  map: MapData | undefined,
  { tileX, tileY }: TileCoord,
  butFor: string | undefined,
  world: Run,
): boolean {
  return (map?.objectPlacements ?? []).some((other) => {
    if (other.id === butFor || world?.removedThings.includes(other.id)) return false
    const needs = leftAt(other, world) ?? other
    return needs.tileX === tileX && needs.tileY === tileY
  })
}

/** Whether somebody has left another thing on that tile, or would put down there what they carry. */
export function isLeftOn(map: MapData | undefined, { tileX, tileY }: TileCoord, butFor: string, world: Run): boolean {
  return (map?.objectPlacements ?? []).some((other) => {
    const left = other.id !== butFor && !world?.removedThings.includes(other.id) ? leftAt(other, world) : null
    return left?.tileX === tileX && left.tileY === tileY
  })
}

function leftAt({ id, tileX, tileY }: ObjectPlacement, world: Run): TileCoord | null {
  const left = asObject(world?.components[id]?.[KEY])
  if (!left || left.homeX !== tileX || left.homeY !== tileY) return null
  if (!Number.isInteger(left.tileX) || !Number.isInteger(left.tileY)) return null
  return { tileX: left.tileX as number, tileY: left.tileY as number }
}
