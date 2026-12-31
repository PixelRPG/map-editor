import { ColliderComponent, type Scene, World } from 'excalibur'
import { finishStroke } from '../services/open-stroke.ts'
import { bringToLife, putAway } from '../services/scene-life.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'

/**
 * Key of the default scene Excalibur registers in its `Director`
 * constructor. It always exists and is never a map, which makes it the
 * one safe place to stand while a map scene is being replaced.
 */
export const ROOT_SCENE_KEY = 'root'

/**
 * The slice of `ex.Engine` {@link swapInScene} drives. Narrow on
 * purpose: the swap is the one piece of map loading with no dependency
 * on resources, GTK or a canvas, so keeping it behind a duck-typed host
 * lets it be unit-tested against Excalibur's two documented contracts
 * (see {@link swapInScene}) instead of a live engine.
 */
export interface SceneSwapHost {
  /** Every scene currently registered, keyed by name. */
  readonly scenes: Record<string, unknown>
  /** Name of the scene being drawn right now. */
  readonly currentSceneName: string
  addScene(key: string, scene: Scene): void
  removeScene(key: string): void
  goToScene(key: string): Promise<void>
  /** Excalibur's `Director`, which remembers every scene it showed. */
  readonly director?: object
}

/**
 * Register `scene` under `key`, replacing whatever was there, and leave
 * the engine showing it.
 *
 * Two Excalibur contracts shape this, and violating either produces a
 * bug that looks like anything but a scene swap:
 *
 * 1. **`removeScene` refuses the active scene** — `Director.remove`
 *    throws `Cannot remove a currently active scene: <key>`. Re-entering
 *    the map you are already on (the maker opening the project's startup
 *    map, a teleport into the room you are standing in) hits it. So step
 *    onto {@link ROOT_SCENE_KEY} first; the removal is then ordinary.
 *
 * 2. **`goToScene` does not switch synchronously** — it deactivates the
 *    outgoing scene across `await` points, so `currentSceneName` and
 *    `currentScene` keep pointing at the PREVIOUS scene until the
 *    returned promise resolves. Awaiting it is what makes "the map is
 *    loaded" true at the moment the caller announces it. Callers of this
 *    helper announce `MAP_LOADED`, and every `rebindOnMapLoaded` observer
 *    re-reads the active scene when they hear it.
 *
 * A third rule is ours, not Excalibur's: **the map we leave is retired**
 * — see {@link retireScene}. Only once the new one is shown: when that fails
 * the engine shows the old one again, which goes on, and this throws.
 *
 * With `goesOn` somebody still plays on the map we leave: it is only taken off
 * the screen, and whoever calls this has it stepped from now on.
 */
export async function swapInScene(host: SceneSwapHost, key: string, scene: Scene, goesOn = false): Promise<void> {
  const outgoing = host.currentSceneName
  const left = host.scenes[outgoing]
  if (left) finishStroke(left as Scene)
  // Before the switch: the new scene stands up inside it. What is said meanwhile the old one must not save,
  // and whoever has a hero there has none on the new one yet.
  if (left && outgoing !== ROOT_SCENE_KEY && !goesOn) putAway(host, left as Scene)
  bringToLife(host, scene, true)
  try {
    if (outgoing === key && left) {
      await host.goToScene(ROOT_SCENE_KEY)
      unregister(host, key)
    } else retireScene(host, key)
    host.addScene(key, scene)
    await host.goToScene(key)
  } catch (error) {
    putAway(host, scene)
    if (left) await showAgain(host, outgoing, left as Scene, key)
    throw error
  }
  // Retire the map we came from, now that the engine is off it. `root`
  // is Excalibur's own always-present scene and is never a map, so it stays.
  if (goesOn) unregister(host, outgoing)
  else if (outgoing === key) closeScene(left)
  else if (outgoing !== ROOT_SCENE_KEY) retireScene(host, outgoing)
}

/** The scene under `failed` could not be shown, so the engine goes back to `scene`, which is as it was. */
async function showAgain(host: SceneSwapHost, key: string, scene: Scene, failed: string): Promise<void> {
  if (key !== ROOT_SCENE_KEY) bringToLife(host, scene, true)
  if (host.currentSceneName === failed) await host.goToScene(ROOT_SCENE_KEY)
  unregister(host, failed)
  if (!host.scenes[key]) host.addScene(key, scene)
  if (host.currentSceneName !== key) await host.goToScene(key)
}

/** The part of `ex.Scene` {@link retireScene} needs — see that function. */
interface SceneWithWorld {
  readonly world: { clearSystems(): void }
}

function hasWorld(value: unknown): value is SceneWithWorld {
  const world = (value as { world?: { clearSystems?: unknown } } | null | undefined)?.world
  return typeof world?.clearSystems === 'function'
}

/**
 * Drop a map scene for good: remove its systems, then unregister it.
 *
 * `ProjectLoader.loadMap` rebuilds every room from data (a full
 * reset), so a `MapScene` instance is used exactly once and nothing ever
 * returns to it. Excalibur does not know that: `Director.remove` only
 * deletes the lookup entry, and leaving a scene via `goToScene` touches
 * neither its systems nor its entities. Three things therefore survive a
 * map switch unless we end them here.
 *
 * 1. **Subscriptions on emitters that outlive the scene.** Systems
 *    install their handlers on the engine-wide event bus and on
 *    `engine.input.pointers.primary` in `onInitialize`. `clearSystems()`
 *    runs Excalibur 1.0's `System.dispose()` for each initialized
 *    system, which is where ours release them (`SubscriptionScope`).
 *    Without it every visited map leaves a live `CameraControlSystem`
 *    behind and `POINTER_DRAG_MOVE` pans the camera once per map the
 *    session has seen — the second room scrolls twice as fast as the
 *    first.
 * 2. **The scene's memory.** A `MapScene` holds its tilemaps, their
 *    collider boxes (≈5400 on a map of 176 × 148) and every spawned
 *    entity. Unregistering is not enough for that: whoever changes the map
 *    calls {@link emptyScene} too, once nothing is read from the old scene.
 *
 * 3. **Its own listeners on the canvas.** Excalibur gives every scene an input
 *    besides the engine's, and never takes it off the page: each finger was
 *    worked out once per map the session has seen, and written down for each.
 *
 * What is left of it can say nothing any more either: its view of the event bus is closed.
 *
 * No-ops when `key` names nothing, so callers need not check first.
 */
export function retireScene(host: SceneSwapHost, key: string): void {
  const scene = host.scenes[key]
  if (!scene) return
  closeScene(scene)
  unregister(host, key)
}

function unregister(host: SceneSwapHost, key: string): void {
  const scene = host.scenes[key]
  if (!scene) return
  host.removeScene(key)
  // `Director.remove` leaves the scene in this private set for good (TODO.md, "Upstream").
  ;(host.director as { _loadedScenes?: Set<unknown> } | undefined)?._loadedScenes?.delete(scene)
}

/** The part of {@link retireScene} that is about the scene alone, for one Excalibur does not know, or no more. */
export function closeScene(scene: unknown): void {
  if (!scene) return
  if (hasWorld(scene)) scene.world.clearSystems()
  mapEventsOf(scene)?.close()
  // Absent while nobody has shown the scene. The keyboard has no `detach`; switched off it only drops what it hears.
  const { input } = scene as Partial<Scene>
  input?.pointers.detach()
  input?.setEnabled(false)
}

/**
 * Take everything out of a scene that was left, its systems first, so none of them hears its things go.
 *
 * The undo stack of a map, which outlives the scene, leads back to it; this leaves only a shell.
 *
 * Only what is still its own: the tile maps belong to the map, and a map that is
 * entered again has put them into its new scene already. For the same reason they
 * keep whoever listens to their colliders, and Excalibur's `CollisionSystem` never
 * stops (TODO.md, "Upstream"); through it a map held every scene it was ever in.
 */
export function emptyScene(scene: Scene): void {
  scene.world.clearSystems()
  for (const entity of [...scene.entities]) {
    if (entity.scene !== scene) continue
    const collider = entity.get(ColliderComponent)
    collider?.$colliderAdded.clear()
    collider?.$colliderRemoved.clear()
    scene.world.remove(entity, false)
  }
  // The queries of a world, and the systems the physics still tell of a change,
  // keep a list of what was in them until somebody asks again.
  scene.physics.$configUpdate.clear()
  scene.world = new World(scene)
  if ('forgetSystems' in scene) (scene as Scene & { forgetSystems(): void }).forgetSystems()
}
