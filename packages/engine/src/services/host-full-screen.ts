import type { Engine as ExcaliburEngine } from 'excalibur'

const screens = new WeakMap<ExcaliburEngine, boolean>()

/** Say whether the game fills the whole screen; `undefined` where the player cannot change that. */
export function setFullScreen(engine: ExcaliburEngine, isOn: boolean | undefined): void {
  if (isOn === undefined) screens.delete(engine)
  else screens.set(engine, isOn)
}

/** What {@link setFullScreen} said last. A host that never says anything has no such switch. */
export function fullScreenOf(engine: ExcaliburEngine): boolean | undefined {
  return screens.get(engine)
}
