import type { Engine as ExcaliburEngine } from 'excalibur'

const quittable = new WeakSet<ExcaliburEngine>()

/** Say whether the host ends the run on `QUIT_REQUESTED`. One that never says so has nowhere to go to. */
export function setCanQuit(engine: ExcaliburEngine, canQuit: boolean): void {
  if (canQuit) quittable.add(engine)
  else quittable.delete(engine)
}

/** What {@link setCanQuit} said last. */
export function canQuit(engine: ExcaliburEngine): boolean {
  return quittable.has(engine)
}
