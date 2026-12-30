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

/** The run goes on without `scene`, for good: each is played once. */
export function putAway(scene: Scene): void {
  ;(scene as Scene & Ended).isPutAway = true
}

/** Whether the run goes on without `scene`. It may still hear something, but it moves nothing on and saves nothing. */
export function isPutAway(scene: Scene): boolean {
  return (scene as Scene & Ended).isPutAway === true
}
