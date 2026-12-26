import type { Engine as ExcaliburEngine } from 'excalibur'
import { largeUiScale, type UiViewport } from '../utils/pixel-scale.ts'

/** Whom {@link setLargeLetters} said it of. */
const wanted = new WeakSet<ExcaliburEngine>()

/** Whether the player reads large letters, from their options. Kept here because every frame asks. */
export function setLargeLetters(engine: ExcaliburEngine, on: boolean): void {
  if (on) wanted.add(engine)
  else wanted.delete(engine)
}

export function hasLargeLetters(engine: ExcaliburEngine): boolean {
  return wanted.has(engine)
}

/** `viewport` with the scale the player reads: its own, or a larger one. */
export function readableSurface(engine: ExcaliburEngine, viewport: UiViewport): UiViewport {
  return hasLargeLetters(engine) ? { ...viewport, k: largeUiScale(viewport) } : viewport
}
