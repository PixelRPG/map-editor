import type { Actor, Entity, Scene } from 'excalibur'
import {
  ActionRunComponent,
  AutoDueComponent,
  CarriesComponent,
  CompanionComponent,
  EditWaitsComponent,
  FliesComponent,
  GameSaveStateComponent,
  HeroNearComponent,
  PlacementIdComponent,
  RemovedFromMapComponent,
  StatsComponent,
  StatsRuntimeComponent,
  TakenAwayComponent,
  TileTransformComponent,
} from '../components/index.ts'
import type { EntryChange } from '../engine/project-of-run.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { TileCoord } from './actor-tile.ts'
import { standOn } from './carrying.ts'
import { heroesIn } from './heroes.ts'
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
  const walkedTo = awayFrom(body, before)
  scene.spawnPlacement(now)
  const fresh = bodyOf(scene, now.id)
  if (!fresh) return
  keepHearts(body, fresh)
  if (body.has(HeroNearComponent)) fresh.addComponent(new HeroNearComponent())
  if (body.has(AutoDueComponent)) fresh.addComponent(new AutoDueComponent())
  if (walkedTo) standOn(scene.mapResource, fresh as Actor, walkedTo, now.layerId)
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
  return (
    body.has(ActionRunComponent) ||
    body.has(FliesComponent) ||
    heroesIn(scene).some((hero) => hero.get(CarriesComponent)?.thing === body)
  )
}

/** The tile `body` is on, when that is not where `home` has it. */
function awayFrom(body: Entity, home: ObjectPlacement): TileCoord | null {
  const at = body.get(TileTransformComponent)
  if (!at || (at.tileX === home.tileX && at.tileY === home.tileY)) return null
  return { tileX: at.tileX, tileY: at.tileY }
}
