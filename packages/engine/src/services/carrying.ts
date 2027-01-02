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
import { actorFoot, actorSpawnPosition, type Stance, type TileCoord } from './actor-tile.ts'
import { FigureLayersComponent } from '../components/figure-layers.component.ts'
import { moveFigure } from './figure-layers.ts'
import { standingOf } from './heroes.ts'
import { layerById, placementById } from './map-lookup.ts'
import { rememberTile } from './moved-things.ts'
import { type GroundFor, groundFor, placeFor, SET_DOWN_REACH } from './set-down.ts'
import { type Flight, flownAfter, type ThrowGoal, throwGoal } from './throw-way.ts'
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
  const from = standingOf(hero)
  const ground = groundFor(scene, map, carries.thing)
  const near = placeFor(ground, from)
  carries.isInReach = near !== null
  carries.canBeThrown = throwGoal(ground, from) !== null
  carries.place = near ?? placeFarOff(ground, from) ?? carries.place
  const id = carries.thing.get(PlacementIdComponent)?.id
  if (id) rememberTile(scene, map, id, carries.place)
}

/** `hero` puts down what they carry on `place`, and the record says so. */
export function putDownOn(scene: Scene, map: MapResource, hero: Actor, place: TileCoord): void {
  const carries = hero.get(CarriesComponent)
  if (!carries) return
  carries.place = place
  const id = carries.thing.get(PlacementIdComponent)?.id
  if (id) rememberTile(scene, map, id, place)
  putDown(map, hero)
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

/** `hero`, whose player is `thrownBy`, throws what they carry to `goal`, which is the way they look. */
export function throwTo(scene: Scene, map: MapResource, hero: Actor, thrownBy: string, goal: ThrowGoal): void {
  const carries = hero.get(CarriesComponent)
  if (!carries) return
  const { thing, layerId } = carries
  const { tileWidth, tileHeight } = map.mapData
  const over = goal.aim ?? goal
  const end = { x: (over.tileX + 0.5) * tileWidth, y: (over.tileY + 0.5) * tileHeight }
  hero.removeComponent(CarriesComponent, true)
  thing.addComponent(new FliesComponent({ thrownBy, from: standingOf(hero), goal, start: { ...actorFoot(hero) }, end }))
  bringTo(scene, map, thing, goal, layerId)
}

/**
 * `thing` comes down after `ageMs` in the air: where it was to land, or, when it has met somebody, was
 * thrown at somebody or swam ashore, as far along its way as it can lie now. It never ends up behind an enemy.
 */
export function comeDown(scene: Scene, map: MapResource, thing: Actor, flight: Flight, ageMs: number): void {
  const at = thing.get(TileTransformComponent)
  if (!at) return
  const { from, goal } = flight
  const most = Math.floor(goal.steps * flownAfter(ageMs, goal.steps))
  const ground = groundFor(scene, map, thing)
  const place = throwGoal(ground, from, { most, intoWater: false }) ?? placeFor(ground, from)
  if (place && (place.tileX !== at.tileX || place.tileY !== at.tileY)) bringTo(scene, map, thing, place, at.layerId)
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
    const from: Stance = { ...tile, facing: 'right' }
    const keepsOff = [tile, ...way]
    const ground = groundFor(scene, map, thing)
    const place = placeFor(ground, from, { keepsOff }) ?? placeFarOff(ground, from, keepsOff)
    if (!place) continue
    bringTo(scene, map, thing, place, at.layerId)
    hasMoved = true
  }
  return hasMoved
}

/** `thing` is on that tile from now on, and the record says so. */
function bringTo(scene: Scene, map: MapResource, thing: Actor, place: TileCoord, layerId: string): void {
  const id = thing.get(PlacementIdComponent)?.id
  standOn(map, thing, place, layerId)
  if (id) rememberTile(scene, map, id, { tileX: place.tileX, tileY: place.tileY })
}

function carriableOn(scene: Scene, { tileX, tileY }: TileCoord): Actor[] {
  return scene.world.queryManager.createQuery([CarriableComponent, TileTransformComponent]).entities.filter((thing) => {
    const at = thing.get(TileTransformComponent)
    return thing.isActive && at.tileX === tileX && at.tileY === tileY
  }) as Actor[]
}

/**
 * Only for when it has to go somewhere: anywhere one gets to from there, else home. Where something
 * or somebody is at home meanwhile, it goes beside that, to the nearest free tile.
 */
function placeFarOff(ground: GroundFor, from: Stance, keepsOff: readonly TileCoord[] = []): TileCoord | null {
  const { map, thing, isFree } = ground
  const { columns = 0, rows = 0 } = map.mapData ?? {}
  const wish = { reach: Math.max(columns * rows, SET_DOWN_REACH), keepsOff }
  const found = placeFor(ground, from, wish)
  if (found) return found
  const home = placementById(map.mapData, thing.get(PlacementIdComponent)?.id)
  if (!home) return null
  const { tileX, tileY } = home
  const isNeeded = keepsOff.some((tile) => tile.tileX === tileX && tile.tileY === tileY)
  if (isFree(home) && !isNeeded) return { tileX, tileY }
  return placeFor(ground, { tileX, tileY, facing: 'down' }, wish)
}

/** `thing` is on that tile from now on, whether it was on another one before or over a head. */
export function standOn(map: MapResource, thing: Actor, { tileX, tileY }: TileCoord, layerId: string): void {
  const { tileWidth, tileHeight } = map.mapData
  const { x, y } = actorSpawnPosition(tileX, tileY, 0, tileWidth, tileHeight)
  // In the air it is seen where it was a moment ago, wherever it lands.
  const move = thing.get(FigureLayersComponent)?.move
  if (move) moveFigure(thing, { ...move, x: move.x + thing.pos.x - x, y: move.y + thing.pos.y - y })
  thing.pos.x = x
  thing.pos.y = y
  thing.removeComponent(TileTransformComponent, true)
  // Whoever asks what is on a tile hears of it here: it is solid again, and has its word for the button.
  thing.addComponent(new TileTransformComponent(tileX, tileY, layerId))
  const layer = layerById(map.mapData, layerId)
  applyActorDepth(thing, layer?.plane ?? DEFAULT_LAYER_PLANE, depthMap(map), layer?.elevation ?? 0, footOffsetOf(thing))
}
