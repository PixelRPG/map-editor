import { type EndAnswer, whyNoEndIn } from './can-be-finished.ts'
import { type GoneTooEarly, goneTooEarly } from './gone-too-early.ts'
import { type ReachInput, readWorld } from './reach-world.ts'

/** What a walk through the whole game tells the Checkup. */
export interface WalkAnswers {
  readonly end: EndAnswer
  readonly gone: readonly GoneTooEarly[]
}

export const NO_ANSWERS: WalkAnswers = { end: null, gone: [] }

/** Reads the game once and asks it everything. `yield` hands over, as in `walk`. */
export function* walkAnswers(input: ReachInput): Generator<void, WalkAnswers> {
  const world = yield* readWorld(input)
  if (!world) return NO_ANSWERS
  return { end: yield* whyNoEndIn(world, input), gone: yield* goneTooEarly(world) }
}
