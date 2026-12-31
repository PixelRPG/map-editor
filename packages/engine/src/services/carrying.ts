import type { Actor, Entity, Scene } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { FliesComponent } from '../components/flies.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { footOffsetOf } from '../entity/state-overlay.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import { applyActorDepth } from './actor-depth.ts'
import { actorSpawnPosition, type TileCoord } from './actor-tile.ts'
import { standingOf } from './heroes.ts'
import { layerById, placementById } from './map-lookup.ts'
import { rememberTile } from './moved-things.ts'
import { placeFor, SET_DOWN_REACH, type SetDownFrom } from './set-down.ts'
import { flightMs, throwGoal } from './throw-way.ts'
import { depthMap } from './tile-cover.ts'

/** What `hero` has over the head, `null` for nothing. */
export function carriedBy(hero: Entity | null): Actor | null {
  return hero?.get(CarriesComponent)?.thing ?? null
}

/** `hero` takes `thing` off its tile and has it over the head from now on. */
export function lift(scene: Scene, map: MapResource, hero: Actor, thing: Actor): void {
  const at = thing.get(TileTransformComponent)
  if (!at || hero.has(CarriesComponent) || thing.has(FliesComponent)) return
  const { tileX, tileY, layerId } = at
  thing.removeComponent(TileTransformComponent, true)
  hero.addComponent(new CarriesComponent(thing, layerId, { tileX, tileY }))
  notePlace(scene, map, hero)
}

/** Work out anew where what `hero` carries would be put down, and write it into the record. */
export function notePlace(scene: Scene, map: MapResource, hero: Actor): void {
  const carries = hero.get(CarriesComponent)
  if (!carries) return
  const { tileX, tileY, facing = 'down' } = standingOf(hero)
  const from = { tileX, tileY, facing }
  const near = placeFor(scene, map, carries.thing, from)
  carries.isInReach = near !== null
  carries.canBeThrown = throwGoal(scene, map, carries.thing, from) !== null
  carries.place = near ?? placeFarOff(scene, map, carries.thing, from) ?? carries.place
  const id = carries.thing.get(PlacementIdComponent)?.id
  if (id) rememberTile(scene, map, id, carries.place)
}

/** What `hero` carries stands on its place again. */
export function putDown(map: MapResource, hero: Actor): void {
  const carries = hero.get(CarriesComponent)
  if (!carries) return
  hero.removeComponent(CarriesComponent, true)
  const { thing, place, layerId } = carries
  // Its own conditions may have taken it out of the world.
  if (thing.isActive && thing.scene) standOn(map, thing, place, layerId)
}

/** `hero` throws what they carry the way they look. Answers over how many tiles; 0 = there is no room. */
export function throwAhead(scene: Scene, map: MapResource, hero: Actor): number {
  const carries = hero.get(CarriesComponent)
  if (!carries?.thing.isActive) return 0
  const { tileX, tileY, facing = 'down' } = standingOf(hero)
  const goal = throwGoal(scene, map, carries.thing, { tileX, tileY, facing })
  if (!goal) return 0
  const { thing, layerId } = carries
  const id = thing.get(PlacementIdComponent)?.id
  hero.removeComponent(CarriesComponent, true)
  thing.addComponent(new FliesComponent(flightMs(goal.steps)))
  standOn(map, thing, goal, layerId)
  if (id) rememberTile(scene, map, id, goal)
  return goal.steps
}

/**
 * Free `tile` for somebody who needs it: whoever a scene leads there, or a hero who arrives. What
 * can be carried goes to the nearest place off their `way`. Answers whether something did.
 */
export function moveAside(scene: Scene, map: MapResource, tile: TileCoord, way: readonly TileCoord[] = []): boolean {
  let hasMoved = false
  for (const thing of carriableOn(scene, tile)) {
    const at = thing.get(TileTransformComponent)
    const id = thing.get(PlacementIdComponent)?.id
    if (!at || !id) continue
    const from: SetDownFrom = { ...tile, facing: 'right' }
    const wish = { keepsOff: [tile, ...way] }
    const place = placeFor(scene, map, thing, from, wish) ?? placeFarOff(scene, map, thing, from, wish.keepsOff)
    if (!place) continue
    standOn(map, thing, place, at.layerId)
    rememberTile(scene, map, id, place)
    hasMoved = true
  }
  return hasMoved
}

function carriableOn(scene: Scene, { tileX, tileY }: TileCoord): Actor[] {
  return scene.world.queryManager.createQuery([CarriableComponent, TileTransformComponent]).entities.filter((thing) => {
    const at = thing.get(TileTransformComponent)
    return thing.isActive && at.tileX === tileX && at.tileY === tileY
  }) as Actor[]
}

/** Only for when it has to go somewhere: anywhere one gets to from there, else home. */
function placeFarOff(
  scene: Scene,
  map: MapResource,
  thing: Entity,
  from: SetDownFrom,
  keepsOff: readonly TileCoord[] = [],
): TileCoord | null {
  const { columns = 0, rows = 0 } = map.mapData ?? {}
  const found = placeFor(scene, map, thing, from, { reach: Math.max(columns * rows, SET_DOWN_REACH), keepsOff })
  if (found) return found
  const home = placementById(map.mapData, thing.get(PlacementIdComponent)?.id)
  return home ? { tileX: home.tileX, tileY: home.tileY } : null
}

/** `thing` is on that tile from now on, whether it was on another one before or over a head. */
export function standOn(map: MapResource, thing: Actor, { tileX, tileY }: TileCoord, layerId: string): void {
  const { tileWidth, tileHeight } = map.mapData
  const { x, y } = actorSpawnPosition(tileX, tileY, 0, tileWidth, tileHeight)
  thing.pos.x = x
  thing.pos.y = y
  thing.removeComponent(TileTransformComponent, true)
  // Whoever asks what is on a tile hears of it here: it is solid again, and has its word for the button.
  thing.addComponent(new TileTransformComponent(tileX, tileY, layerId))
  const layer = layerById(map.mapData, layerId)
  applyActorDepth(thing, layer?.plane ?? DEFAULT_LAYER_PLANE, depthMap(map), layer?.elevation ?? 0, footOffsetOf(thing))
}
