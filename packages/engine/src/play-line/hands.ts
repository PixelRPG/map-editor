import { countIn, listIn, rawOf } from './read.ts'

/*
 * What somebody who plays along presses, on its way to the device that leads.
 * By time and not by frame, because two devices never have the same frames: the
 * guest says from when on their hero goes which way, and the leader walks
 * them so for just as long (`HandsOut`, `HandsIn`).
 * The model is in `docs/concepts/collaboration-and-multiplayer.md` § Whoever plays along.
 */

/** Over the fast channel: the next one says again what was in the last ones. */
export const HANDS_KIND = 'play/hands'

/** So many ways to go, in a circle from the right over down. The eight of the keys are among them. */
export const TURNS = 64
/** So many strengths a stick has. */
export const STRENGTHS = 8
/** More changes of the way than anybody makes in the time one message tells of. */
export const MOST_WAYS = 64

/** From `atMs` on the hero goes this way. */
export interface Way {
  /** On the clock of the guest: how long their run has gone on, in whole ms. */
  readonly atMs: number
  /** 0 to {@link TURNS}, without the last. */
  readonly turn: number
  /** 0, and nobody goes, to {@link STRENGTHS}. */
  readonly strength: number
}

/** A button that does something once with each press. */
export interface Presses {
  /** How often it was pressed since the scene began, so none is lost with a message and none counts twice. */
  readonly count: number
  /** When it was the last time. */
  readonly atMs: number
}

export interface Hands {
  /** The number of the scene, as the leader gave it. */
  readonly scene: number
  /** Everything up to here is told. */
  readonly atMs: number
  /** The last changes, the oldest first. That one may be long ago, for it says how the hero went before the others. */
  readonly ways: readonly Way[]
  readonly action: Presses
  readonly attack: Presses
}

/** What {@link Way} is nearest to that wish. A stick trembles, and so it is no other way in every frame. */
export function wayOf(moveX: number, moveY: number): Omit<Way, 'atMs'> {
  const strength = Math.min(STRENGTHS, Math.round(Math.hypot(moveX, moveY) * STRENGTHS))
  if (!(strength > 0)) return { turn: 0, strength: 0 }
  const turn = Math.round((Math.atan2(moveY, moveX) / (2 * Math.PI)) * TURNS)
  return { turn: (turn + TURNS) % TURNS, strength }
}

/**
 * That way as a wish again. The guest has to walk their own hero by it, and not by
 * what the stick says, or the two devices do not agree. Straight is exactly
 * straight: somebody who walks into a wall must not slip along it.
 */
export function wishOfWay({ turn, strength }: Omit<Way, 'atMs'>): { moveX: number; moveY: number } {
  const angle = (turn / TURNS) * 2 * Math.PI
  const part = (share: number) => (Math.abs(share) < 1e-9 ? 0 : (share * strength) / STRENGTHS)
  return { moveX: part(Math.cos(angle)), moveY: part(Math.sin(angle)) }
}

/** Read what came; `null` when it makes no sense. */
export function handsIn(value: unknown): Hands | null {
  const raw = rawOf(value)
  const [scene, atMs] = [countIn(raw?.scene), countIn(raw?.atMs)]
  const ways = listIn(raw?.ways, wayIn, MOST_WAYS)
  const [action, attack] = [pressesIn(raw?.action), pressesIn(raw?.attack)]
  if (scene === null || atMs === null || !ways || !action || !attack) return null
  const isInOrder = ways.every((way, i) => way.atMs <= atMs && (i === 0 || way.atMs > ways[i - 1].atMs))
  if (!isInOrder || action.atMs > atMs || attack.atMs > atMs) return null
  return { scene, atMs, ways, action, attack }
}

function wayIn(value: unknown): Way | null {
  const raw = rawOf(value)
  const [atMs, turn, strength] = [countIn(raw?.atMs), countIn(raw?.turn), countIn(raw?.strength)]
  if (atMs === null || turn === null || strength === null || turn >= TURNS || strength > STRENGTHS) return null
  return { atMs, turn, strength }
}

function pressesIn(value: unknown): Presses | null {
  const raw = rawOf(value)
  const [count, atMs] = [countIn(raw?.count), countIn(raw?.atMs)]
  return count === null || atMs === null ? null : { count, atMs }
}
