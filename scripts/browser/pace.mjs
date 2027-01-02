/**
 * How fast the devices of a long play were, and how long it may take them: a hero
 * on a slow machine sees each tile late, goes back and tries again, so the same
 * story takes longer there, and that says nothing about the game.
 */

/**
 * A play takes about 240 minutes divided by this rate: ten plays of the whole story at 10 to 17 frames a
 * second took between 23 and 13. With a quarter more for one that has to try something again.
 */
const MINUTES_TIMES_FPS = 300
const SHORTEST_MINUTES = 22
/** The job ends a little later, and everything has to be told before. */
const LONGEST_MINUTES = 30
/** Slower than that, and the longest limit is too short. */
export const SLOWEST_RATE = MINUTES_TIMES_FPS / LONGEST_MINUTES

export const middle = (all) => all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)]

/**
 * Frames a second of a whole play: of each device the one in the middle, and of these the mean, for
 * they do the deeds by turns. `null` = nothing was measured yet.
 */
export function rateOf(ratesOfEach) {
  const middles = ratesOfEach.filter((rates) => rates.length > 0).map(middle)
  return middles.length === 0 ? null : middles.reduce((sum, rate) => sum + rate, 0) / middles.length
}

/** So many minutes a play may take at that rate. */
export function limitOf(rate) {
  if (rate === null) return SHORTEST_MINUTES
  return Math.min(LONGEST_MINUTES, Math.max(SHORTEST_MINUTES, MINUTES_TIMES_FPS / rate))
}

/** What a play says that was not at its end in time. */
export function tooLateInWords(rate, minutes) {
  const limit = `Not at the end after ${minutes.toFixed(0)} minutes`
  if (rate === null) return `${limit}, and no device has said how fast it was`
  const fps = `${rate.toFixed(1)} frames a second`
  return rate < SLOWEST_RATE
    ? `${limit}. The machine was too slow, so this says nothing about the game: ${fps} in the whole play, and it takes ${SLOWEST_RATE}`
    : `${limit}, which is enough at the ${fps} of the whole play, so look for it in the game or in the line`
}
