import { Actor, type Entity, type Scene } from 'excalibur'
import {
  ActionRunComponent,
  AutoDueComponent,
  CarriableComponent,
  CarriesComponent,
  CompanionComponent,
  EditWaitsComponent,
  FliesComponent,
  GameSaveStateComponent,
  HeroNearComponent,
  PlacementIdComponent,
  PlayerComponent,
  RemovedFromMapComponent,
  StatsComponent,
  StatsRuntimeComponent,
  TakenAwayComponent,
  TileTransformComponent,
} from '../components/index.ts'
import type { EntryChange } from '../engine/project-of-run.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileCoord } from './actor-tile.ts'
import { standOn } from './carrying.ts'
import { freePlaceNear } from './hero-places.ts'
import { heroesIn } from './heroes.ts'
import { looksOn } from './looks-on.ts'
import { isInBounds } from './map-bounds.ts'
import { rememberTile } from './moved-things.ts'
import { seededStats } from './stats-block.ts'

/**
 * A placed thing was changed while the world is alive: build its body again as the map
 * has it now, and hurt nobody who plays.
 *
 * - **One that is not there stays away.** What was taken, defeated or is not there yet
 *   comes by the rules of the run, and no edit brings it.
 * - **Whoever comes along with a hero** is none of this map's until the next door.
 * - **What is over a head, flies or is in the middle of a list** stays as it is until that is over, or somebody
 *   would hold nothing and a talk would break off (`EditWaitsComponent`).
 * - **One that walked off stays where it is**, and only its home is another. One that
 *   stands at home comes along with it.
 * - **What it lived through stays**: who is hurt keeps the hearts they have, what went off
 *   once does not go off again, and nobody greets a hero anew who did not go away.
 */
export function renewInRun(scene: MapScene, before: ObjectPlacement, now: ObjectPlacement): void {
  const body = bodyOf(scene, now.id)
  if (!body) return
  if (isInUse(scene, body)) {
    if (!body.has(EditWaitsComponent)) body.addComponent(new EditWaitsComponent(before))
    return
  }
  remove(scene, body)
  buildAgain(scene, body, before, now)
}

/** Build the thing as `now` has it, with what `body` lived through, which is out of the world already. */
function buildAgain(scene: MapScene, body: Entity, before: ObjectPlacement, now: ObjectPlacement): void {
  standAgain(scene, body, now, awayFrom(body, before))
}

/** Build the thing with what `body` lived through, on the tile `at` or, without one, at home. */
function standAgain(scene: MapScene, body: Entity, now: ObjectPlacement, at: TileCoord | null): void {
  scene.spawnPlacement(now)
  const fresh = bodyOf(scene, now.id)
  if (!fresh) return
  keepHearts(body, fresh)
  if (body.has(HeroNearComponent)) fresh.addComponent(new HeroNearComponent())
  if (body.has(AutoDueComponent)) fresh.addComponent(new AutoDueComponent())
  if (at) standOn(scene.mapResource, fresh as Actor, at, now.layerId)
}

/**
 * A placed thing was removed from the map while the world is alive: its body goes, and that
 * of whoever came along with a hero from here. One in the middle of a list goes when the
 * list is over, or a talk would break off and hold whoever reads it.
 * `home`: where the map had it.
 */
export function leaveInRun(scene: MapScene, home: ObjectPlacement): void {
  for (const body of [...scene.world.entities]) {
    if (!body.isActive || body.get(PlacementIdComponent)?.id !== home.id) continue
    if (body.has(ActionRunComponent)) body.addComponent(new RemovedFromMapComponent(home))
    else takeAway(scene, body, home)
  }
}

/** The body goes now, and is kept in mind for an undo. */
export function takeAway(scene: Scene, body: Entity, home: ObjectPlacement): void {
  remove(scene, body)
  const taken = SessionState.get(scene, TakenAwayComponent) ?? new TakenAwayComponent()
  taken.things.set(home.id, { body, home })
  if (!taken.owner) SessionState.set(scene, taken)
}

/**
 * A thing is on the map that was not a moment ago. One that an edit had removed in this run
 * comes back as it was when it went: an undo heals nobody and sends nobody home.
 */
export function comeInRun(scene: MapScene, now: ObjectPlacement): void {
  if (stayInRun(scene, now.id)) return
  const things = SessionState.get(scene, TakenAwayComponent)?.things
  const taken = things?.get(now.id)
  things?.delete(now.id)
  if (taken) buildAgain(scene, taken.body, taken.home, now)
  else scene.spawnPlacement(now)
}

/** The map has other things than `before`, all at once: those that are the same stay as they are. */
export function thingsFollow(scene: MapScene, before: readonly ObjectPlacement[]): void {
  const gone = new Map(before.map((thing) => [thing.id, thing]))
  const edits: (() => void)[] = []
  for (const thing of scene.mapResource.mapData.objectPlacements ?? []) {
    const was = gone.get(thing.id)
    gone.delete(thing.id)
    if (!was) edits.push(() => comeInRun(scene, thing))
    else if (was !== thing && !sameJsonValue(was, thing)) edits.push(() => renewInRun(scene, was, thing))
  }
  // They make room first.
  for (const thing of gone.values()) leaveInRun(scene, thing)
  for (const edit of edits) edit()
}

/**
 * The map ends elsewhere now. Whoever had walked off and is outside goes to the nearest free tile, as a hero
 * does (`makeRoomOn`), and so does what somebody dropped there or threw there, be it still in the air: it is on the
 * tile where it lands. What is carried is on none. Where the leader has them is not for a device to say that looks on.
 */
export function bringInside(scene: MapScene): void {
  if (looksOn(scene)) return
  const { mapResource } = scene
  const map = mapResource.mapData
  const things = new Map(map.objectPlacements?.map((thing) => [thing.id, thing]))
  for (const body of [...scene.world.entities]) {
    const at = body.get(TileTransformComponent)
    if (!(body instanceof Actor) || !body.isActive || !at || body.has(PlayerComponent)) continue
    if (isInBounds(map, at.tileX, at.tileY)) continue
    const place = freePlaceNear(scene, mapResource, { x: at.tileX + 0.5, y: at.tileY + 0.5 })
    if (!place) continue
    const id = body.get(PlacementIdComponent)?.id
    const home = body.has(CompanionComponent) ? undefined : things.get(id ?? '')
    if (home && !isInUse(scene, body)) {
      // In the middle of a step it would go on to where that ended.
      remove(scene, body)
      standAgain(scene, body, home, place)
    } else standOn(mapResource, body, place, at.layerId)
    if (body.has(CarriableComponent) && id) rememberTile(scene, mapResource, id, place)
  }
}

function remove(scene: Scene, body: Entity): void {
  body.kill()
  scene.world.remove(body, false)
}

/**
 * A removal was undone before the list was over that kept the body here: it stays, and the
 * list goes on. Returns whether there was such a body.
 */
function stayInRun(scene: MapScene, placementId: string): boolean {
  const leaving = scene.world.entities.filter(
    (one) => one.isActive && one.has(RemovedFromMapComponent) && one.get(PlacementIdComponent)?.id === placementId,
  )
  for (const body of leaving) body.removeComponent(RemovedFromMapComponent, true)
  return leaving.length > 0
}

/** Entries of the library were changed while the world is alive, and their things on this map follow as after an edit on it. */
export function takeLibraryInRun(scene: MapScene, changes: ReadonlyMap<string, EntryChange>): void {
  for (const thing of scene.mapResource.mapData?.objectPlacements ?? []) {
    const change = thing.defId === undefined ? undefined : changes.get(thing.defId)
    if (change === 'gone') leaveInRun(scene, thing)
    else if (change === 'changed') renewInRun(scene, thing, thing)
    else if (change === 'new') comeInRun(scene, thing)
  }
  // One that is "only there when" may have another condition now, and a task another way to be done.
  SessionState.get(scene, GameSaveStateComponent)?.run.lookAgain()
}

/** The body of a placed thing as the map has it; not of somebody who comes along with a hero. */
function bodyOf(scene: MapScene, placementId: string): Entity | undefined {
  return scene.world.entities.find(
    (one) => one.isActive && one.get(PlacementIdComponent)?.id === placementId && !one.has(CompanionComponent),
  )
}

/** Who is hurt keeps the hearts they have, never more than there are now; who is whole is whole with the new ones. */
function keepHearts(old: Entity, fresh: Entity): void {
  const [was, lived, now] = [old.get(StatsComponent), old.get(StatsRuntimeComponent), fresh.get(StatsComponent)]
  if (!was || !lived || !now || lived.hp >= seededStats(was).hp) return
  const live = seededStats(now)
  live.hp = Math.min(lived.hp, live.maxHp)
  fresh.addComponent(live)
}

/** Somebody has it in hand, so an edit of it waits. */
export function isInUse(scene: Scene, body: Entity): boolean {
  return body.has(ActionRunComponent) || isUp(scene, body)
}

/** Over a head or in the air, where it is on no tile. */
function isUp(scene: Scene, body: Entity): boolean {
  return body.has(FliesComponent) || heroesIn(scene).some((hero) => hero.get(CarriesComponent)?.thing === body)
}

/** The tile `body` is on, when that is not where `home` has it. */
function awayFrom(body: Entity, home: ObjectPlacement): TileCoord | null {
  const at = body.get(TileTransformComponent)
  if (!at || (at.tileX === home.tileX && at.tileY === home.tileY)) return null
  return { tileX: at.tileX, tileY: at.tileY }
}
