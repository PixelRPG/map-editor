import type { InputIntent } from '../utils/player-input.ts'
import { type Hands, type Presses, type Way, wishOfWay } from './hands.ts'
import { PlayClock } from './play-clock.ts'
import { frameAwake, Silence } from './silence.ts'

/** So long after the guest their hero goes here, so that a change is nearly always known when it is wanted. */
export const HANDS_LATE_MS = 66
/**
 * So far past the last thing that was told they go on as they went, or they would halt with every
 * message that is lost. No farther: time that is over is not gone again, whatever is told of it later.
 */
export const PAST_TOLD_MS = 66
/** Nothing new for so long, and nothing is done for them any more: the line may be gone. */
export const HANDS_SILENCE_MS = 300
/** The hero catches up by that much of a step, and nobody walks faster by saying so. */
const CATCH_UP = 0.1
/** So far off, the two clocks have to find each other anew: one of the runs stood still. */
const LEAP_MS = 250
/** So many ms of steps are still gone when they are told late, one after the other. What is over that is left out, and the rest is gone. */
const MOST_LATE_MS = 1000
/**
 * No step is gone that is older, however few there are: whoever leads would see a hero go a way of long ago.
 * Less than that costs a guest whose words come late three tiles a minute for each half second, more saves next to none.
 */
export const OLDEST_MS = 2500
/**
 * A frame counts for 250 ms at most and says a word, so on a line that lives two words are never
 * further apart by the clock of the guest, however late they come. Where they are, those between them are lost.
 */
const HOLE_MS = 300
/** A press that is older than that is none any more: nobody wants a blow of a moment ago. */
export const OLD_PRESS_MS = 300
/** So many presses of one button wait at most. */
const MOST_WAITING = 3
/** So much of what was is kept, for changes that come late. */
const KEPT_MS = 1000

/** What a hero is to do in one step because of somebody at another device. */
export interface RemoteWish extends InputIntent {
  /** Which way their player held last in the step, for the picture and the way they look: a step in which they turn has a mean of both. */
  readonly headingX: number
  readonly headingY: number
}

const NOTHING: RemoteWish = {
  ...{ moveX: 0, moveY: 0, headingX: 0, headingY: 0 },
  ...{ actionHeld: false, attackHeld: false },
}

/**
 * The leader's end: turns what a guest told into what their hero does in each step
 * here. It goes a little late, by the clock of the guest, and as far as they went in
 * that stretch of time, whatever the frames of the two are. Make a new
 * one for each scene and for each line; what it hears has been read (`handsIn`).
 */
export class HandsIn {
  private clock = new PlayClock(HANDS_LATE_MS)
  private ways: Way[] = []
  private newestMs = -1
  /** Since the last word, as far as this device was awake; `null` before the first one. */
  private silence: Silence | null = null
  private played: number | null = null
  /** The line was gone since the last step: what they did meanwhile is not known. */
  private wasGone = false
  private readonly action = new WaitingPresses()
  private readonly attack = new WaitingPresses()

  /** Up to which moment of the guest's run their hero has gone here; `null` before the first step. */
  get playedMs(): number | null {
    return this.played
  }

  hear({ atMs, ways, action, attack }: Hands, nowMs: number): void {
    // One that was overtaken has nothing the newer one does not say.
    if (atMs <= this.newestMs) return
    this.findClock(atMs, nowMs)
    this.silence ??= new Silence(nowMs, frameAwake)
    this.silence.look(nowMs)
    if (this.newestMs >= 0 && atMs - this.newestMs > HOLE_MS) {
      this.wasGone = true
      if (this.silence.ms > MOST_LATE_MS) this.forgetPresses()
    }
    this.newestMs = atMs
    this.silence.end()
    for (const way of ways) if (!this.ways.some((known) => known.atMs === way.atMs)) this.ways.push(way)
    this.ways.sort((a, b) => a.atMs - b.atMs)
    this.action.hear(action)
    this.attack.hear(attack)
  }

  /** What the hero does in the step that begins now and is `elapsedMs` long. A button is held for one step with each press. */
  next(elapsedMs: number, nowMs: number): RemoteWish {
    const wanted = this.clock.at(nowMs)
    this.silence?.look(nowMs)
    if (wanted === null || !this.silence || !(elapsedMs > 0)) return NOTHING
    // One frame of theirs can take that long. What they did in it comes with the next word.
    if (this.silence.ms > HANDS_SILENCE_MS) return NOTHING
    const until = Math.min(wanted, this.newestMs + PAST_TOLD_MS)
    const from = this.goesOnFrom(until)
    const to = Math.max(from, Math.min(until, from + elapsedMs * (1 + CATCH_UP)))
    this.played = to
    const { moveX, moveY } = this.gone(from, to)
    const heading = wishOfWay(this.headingIn(from, to))
    this.forgetBefore(to - KEPT_MS)
    return {
      ...{ moveX: moveX / elapsedMs, moveY: moveY / elapsedMs },
      ...{ headingX: heading.moveX, headingY: heading.moveY },
      ...{ actionHeld: this.action.take(to), attackHeld: this.attack.take(to) },
    }
  }

  /** The clock gives way slowly, which is right for a line and too slow for a run that stood still. */
  private findClock(atMs: number, nowMs: number): void {
    const wanted = this.clock.at(nowMs)
    const isOff = wanted !== null && Math.abs(atMs - HANDS_LATE_MS - wanted) > LEAP_MS
    if (isOff) this.clock = new PlayClock(HANDS_LATE_MS)
    this.clock.hear(atMs, nowMs)
  }

  /**
   * Where the step begins. On a line that lives only what is over {@link MOST_LATE_MS} of steps, or older
   * than {@link OLDEST_MS}, is left out, and what they pressed in that is done at once. After a line
   * that was gone they go on from where they are.
   */
  private goesOnFrom(untilMs: number): number {
    const { played } = this
    const isNew = played === null || (this.wasGone && played < untilMs - MOST_LATE_MS)
    this.wasGone = false
    if (isNew) return untilMs
    const sinceMs = this.followedSince(untilMs)
    const from = this.afterStanding(played, untilMs)
    if (from >= sinceMs) return from
    this.action.comeTo(sinceMs)
    this.attack.comeTo(sinceMs)
    return sinceMs
  }

  /** From where on everything they did is still gone. Time in which they stood is no step, and costs nothing. */
  private followedSince(untilMs: number): number {
    const oldestMs = untilMs - OLDEST_MS
    let leftMs = MOST_LATE_MS
    for (let i = this.ways.length - 1, endMs = untilMs; i >= 0 && endMs > oldestMs; i--) {
      const { atMs, strength } = this.ways[i]
      if (strength > 0 && endMs - atMs >= leftMs) return Math.max(oldestMs, endMs - leftMs)
      if (strength > 0) leftMs -= Math.max(0, endMs - atMs)
      endMs = Math.min(endMs, atMs)
    }
    return oldestMs
  }

  /** Nobody waits for time in which they only stood: that is where a hero who is late catches up. */
  private afterStanding(fromMs: number, untilMs: number): number {
    const i = this.ways.findLastIndex((way) => way.atMs <= fromMs)
    if (this.ways[i] && this.ways[i].strength > 0) return fromMs
    const next = this.ways.slice(i + 1).find(({ strength }) => strength > 0)?.atMs ?? Number.POSITIVE_INFINITY
    const ends = Math.min(untilMs, next, this.action.dueAt, this.attack.dueAt)
    return Math.max(fromMs, ends)
  }

  private forgetPresses(): void {
    this.action.forget()
    this.attack.forget()
  }

  /** How far they went between two moments, in ms at full speed. After the last change they go on as they went. */
  private gone(fromMs: number, toMs: number): { moveX: number; moveY: number } {
    const sum = { moveX: 0, moveY: 0 }
    this.ways.forEach((way, i) => {
      const until = this.ways[i + 1]?.atMs ?? Number.POSITIVE_INFINITY
      const lasts = Math.min(toMs, until) - Math.max(fromMs, way.atMs)
      if (lasts <= 0) return
      const { moveX, moveY } = wishOfWay(way)
      sum.moveX += moveX * lasts
      sum.moveY += moveY * lasts
    })
    return sum
  }

  /** Also a way so short that they stand again at the end: whoever only turned looks there now. */
  private headingIn(fromMs: number, toMs: number): Omit<Way, 'atMs'> {
    const i = this.ways.findLastIndex((way) => way.atMs <= toMs)
    const [before, last] = [this.ways[i - 1], this.ways[i]]
    if (!last) return { turn: 0, strength: 0 }
    return last.strength === 0 && before && last.atMs > fromMs ? before : last
  }

  private forgetBefore(atMs: number): void {
    const first = this.ways.findLastIndex((way) => way.atMs <= atMs)
    if (first > 0) this.ways.splice(0, first)
  }
}

/** The presses of one button that are told and not done yet. */
class WaitingPresses {
  private done = 0
  private told: Presses = { count: 0, atMs: 0 }
  private wasHeld = false

  hear(told: Presses): void {
    if (told.count > this.told.count) this.told = told
    this.done = Math.max(this.done, this.told.count - MOST_WAITING)
  }

  /** When the next one is to be done. */
  get dueAt(): number {
    return this.done < this.told.count ? this.told.atMs : Number.POSITIVE_INFINITY
  }

  /** Whether the button is down in the step that ends at `atMs`; let go between two presses, or they are one. */
  take(atMs: number): boolean {
    const isDue = this.done < this.told.count && this.told.atMs <= atMs
    if (isDue && atMs - this.told.atMs > OLD_PRESS_MS) this.forget()
    this.wasHeld = isDue && !this.wasHeld && this.done < this.told.count
    if (this.wasHeld) this.done++
    return this.wasHeld
  }

  /** Nothing before that moment is gone any more, and what waits from then is due in it. */
  comeTo(atMs: number): void {
    if (this.done < this.told.count && this.told.atMs < atMs) this.told = { ...this.told, atMs }
  }

  forget(): void {
    this.done = this.told.count
    this.wasHeld = false
  }
}
