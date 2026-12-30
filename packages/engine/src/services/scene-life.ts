import type { Scene } from 'excalibur'

/**
 * Whether a scene is still played. That is not whether it is on the screen
 * (`engine.currentScene`): what a camera, a pointer or a page is about is the
 * scene that is seen, what goes on by itself is every one that is alive.
 */

/** What {@link putAway} leaves on a scene. */
interface Ended {
  isPutAway?: boolean
}

/** Per engine, in the order they came. */
const living = new WeakMap<object, readonly Scene[]>()

/** From now on `scene` is played by `engine`, on the screen or not. */
export function bringToLife(engine: object, scene: Scene): void {
  if (!livingMaps(engine).includes(scene)) living.set(engine, [...livingMaps(engine), scene])
}

/** The run goes on without `scene`, for good: each is played once. */
export function putAway(engine: object, scene: Scene): void {
  ;(scene as Scene & Ended).isPutAway = true
  living.set(
    engine,
    livingMaps(engine).filter((one) => one !== scene),
  )
}

/** Whether the run goes on without `scene`. It may still hear something, but it moves nothing on and saves nothing. */
export function isPutAway(scene: Scene): boolean {
  return (scene as Scene & Ended).isPutAway === true
}

/** Every map `engine` plays now. */
export function livingMaps(engine: object): readonly Scene[] {
  return living.get(engine) ?? []
}

/** The maps of the run `scene` is played in, itself among them. */
export function mapsOfRun(scene: Scene): readonly Scene[] {
  const maps = scene.engine ? livingMaps(scene.engine) : []
  return maps.includes(scene) ? maps : [scene]
}
