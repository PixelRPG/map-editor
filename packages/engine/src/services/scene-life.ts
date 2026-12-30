import type { Scene } from 'excalibur'

/**
 * Whether a scene is still played. That is not whether it is on the screen
 * (`engine.currentScene`): what a camera, a pointer or a page is about is the
 * scene that is seen, what goes on by itself is every one that is alive.
 */

/** What {@link putAway} leaves on a scene. */
interface Ended {
  isPutAway?: boolean
  isHeld?: boolean
}

/** Per engine, the one that is shown first. */
const living = new WeakMap<object, readonly Scene[]>()

/** From now on `scene` is played by `engine`: on the screen (`isShown`), or beside the one that is. */
export function bringToLife(engine: object, scene: Scene, isShown = false): void {
  Object.assign(scene as Scene & Ended, { isPutAway: false, isHeld: false })
  const others = livingMaps(engine).filter((one) => one !== scene)
  living.set(engine, isShown ? [scene, ...others] : [...others, scene])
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

/** `scene` stands still until somebody it waits for is back, or goes on. */
export function holdStill(scene: Scene, isHeld: boolean): void {
  ;(scene as Scene & Ended).isHeld = isHeld
}

/** Whether `scene` stands still because nobody is on it for the moment. It is still one of the run, but nothing waits for it. */
export function isHeld(scene: Scene): boolean {
  return (scene as Scene & Ended).isHeld === true
}

/** Every map `engine` plays now, the one that is shown first. Outside a run that is the one in the editor. */
export function livingMaps(engine: object): readonly Scene[] {
  return living.get(engine) ?? []
}

/** The map on the screen of `engine`; `null` before there is one. */
export function shownMap(engine: object): Scene | null {
  return livingMaps(engine)[0] ?? null
}

/** The maps of the run `scene` is played in, itself among them, the one that is shown first. */
export function mapsOfRun(scene: Scene): readonly Scene[] {
  const maps = scene.engine ? livingMaps(scene.engine) : []
  return maps.includes(scene) ? maps : [scene]
}

/** The map of that run which is shown. What a run has once and not on every map is kept there. */
export function shownMapOf(scene: Scene): Scene {
  return mapsOfRun(scene)[0]
}
