import type { Command } from '@pixelrpg/engine'

/**
 * Something of the project that came with a step of a map: a room behind a door, a thing in the library.
 * It is no part of the map, so the history of the map cannot take it back.
 */
export interface MadeWithStep {
  /** The step was undone. It goes, unless somebody uses it by now. */
  undone(): void
  /** The step is about to be done again. It comes first, or the step would name what is not there. */
  beforeRedo(): void
}

/** Whatever came with a step goes with its undo and comes back with its redo. */
export class MadeWithSteps {
  private readonly _made = new WeakMap<Command, MadeWithStep>()

  add(step: Command, made: MadeWithStep): void {
    this._made.set(step, made)
  }

  undone(step: Command | null): void {
    if (step) this._made.get(step)?.undone()
  }

  beforeRedo(step: Command | null): void {
    if (step) this._made.get(step)?.beforeRedo()
  }
}
