import { type EndAnswer, endUnread, whyNoEndIn } from './can-be-finished.ts'
import { type GoneTooEarly, goneTooEarly } from './gone-too-early.ts'
import { type ForSeveral, forSeveral, NOTHING_FOR_SEVERAL } from './for-several.ts'
import { NOTHING_OUT_OF_REACH, type OutOfReach, outOfReach } from './out-of-reach.ts'
import { type ReachInput, readWorld } from './reach-world.ts'
import { type StartAnswer, startShutIn } from './start-shut-in.ts'

/** What a walk through the whole game tells the Checkup. */
export interface WalkAnswers {
  readonly end: EndAnswer
  readonly gone: readonly GoneTooEarly[]
  /** Who and what nobody gets to where it stands. */
  readonly outOfReach: OutOfReach
  readonly several: ForSeveral
  /** What is wrong with the place where the game begins. */
  readonly start: StartAnswer | null
}

export const NO_ANSWERS: WalkAnswers = {
  end: null,
  gone: [],
  outOfReach: NOTHING_OUT_OF_REACH,
  several: NOTHING_FOR_SEVERAL,
  start: null,
}

/** Reads the game once and asks it everything. `yield` hands over, as in `walk`. */
export function* walkAnswers(input: ReachInput): Generator<void, WalkAnswers> {
  const world = yield* readWorld(input)
  if (!world) return { ...NO_ANSWERS, end: endUnread(input) }
  return {
    end: yield* whyNoEndIn(world, input),
    gone: yield* goneTooEarly(world),
    outOfReach: yield* outOfReach(world),
    several: yield* forSeveral(world),
    start: yield* startShutIn(world),
  }
}
