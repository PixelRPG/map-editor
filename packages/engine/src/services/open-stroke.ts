import type { Scene } from 'excalibur'

/** The stroke a finger draws right now, for whoever has to act in the middle of it. */
export interface OpenStroke {
  /** Make it a step of its own. With `goOn` the finger then draws on, as the next step. */
  finish(goOn: boolean): void
  /** Make somebody else's `change` as if it had come before the stroke. */
  under(change: () => void): void
}

const open = new WeakMap<Scene, OpenStroke>()

/** Tell the scene which stroke is open; `null` when it has ended. */
export function setOpenStroke(scene: Scene, stroke: OpenStroke | null): void {
  if (stroke) open.set(scene, stroke)
  else open.delete(scene)
}

/**
 * Call this before anything that would act on the map or leave it. The canvas
 * shows tiles no command stands for yet, and they must neither be lost nor
 * end up in somebody else's step. Does nothing without a stroke.
 */
export function finishStroke(scene: Scene, { goOn = false } = {}): void {
  open.get(scene)?.finish(goOn)
}

/** Make a change that is not the person's own: an open stroke stays open and lies on top of it. */
export function underStroke(scene: Scene, change: () => void): void {
  const stroke = open.get(scene)
  if (stroke) stroke.under(change)
  else change()
}
