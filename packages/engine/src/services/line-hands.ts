import type { Actor } from 'excalibur'

/** One step of a run, as somebody whose keys cross a line has to know it. */
export interface HandsStep {
  readonly elapsedMs: number
  /** Nothing else has the hero now: no scene, no pause, no move route. */
  readonly isFree: boolean
}

/**
 * What stands between a hero and their player while the two are at different
 * devices: on the one that leads it writes what came into the wish of the hero, on
 * the player's own it tells the wish and puts the hero right.
 */
export interface LineHands {
  /** A step begins and nothing has moved in it: the hero stands where the last one left them. */
  begin(hero: Actor, elapsedMs: number): void
  /** Say what they are asked for from now on. They move by it in the next step. */
  steer(hero: Actor, step: HandsStep): void
}

/** Per engine, by the player, like the seats: a door is no reason to let go. */
const hands = new WeakMap<object, Map<string, LineHands>>()

/** From now on the hero of `playerId` is steered through these. Returns what ends it. */
export function steerOverLine(engine: object, playerId: string, through: LineHands): () => void {
  const all = hands.get(engine) ?? new Map<string, LineHands>()
  hands.set(engine, all.set(playerId, through))
  return () => {
    if (all.get(playerId) === through) all.delete(playerId)
  }
}

/** `null` for whoever plays and is seen at one device. */
export function lineHandsOf(engine: object, playerId: string): LineHands | null {
  return hands.get(engine)?.get(playerId) ?? null
}
