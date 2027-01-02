import type { Actor } from 'excalibur'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { LedBodyComponent } from '../components/led-body.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { wasAway } from '../services/frame-steps.ts'
import type { HandsStep, LineHands } from '../services/line-hands.ts'
import type { Facing } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { goneAgain, type Spot } from './gone-again.ts'
import type { Hands } from './hands.ts'
import { OLDEST_MS } from './hands-in.ts'
import { HandsOut } from './hands-out.ts'
import { Silence } from './silence.ts'

/** Nothing newer from the leader for so long, and the hero stands: they would only have to be thrown back. */
export const NO_NEWS_MS = 500
/**
 * No frame counts for more of that. Two long ones in a row, and the news is half a second old though
 * newer words wait to be read, so a slow phone would stand again and again with the button down.
 */
const LONGEST_FRAME_MS = 100
/** A hero that is somewhere else than the leader has them gets there in about this time. */
const PUT_RIGHT_MS = 100
/** From about a tile on it is no mistake of a step: they were put there, and are there at once. */
const AT_ONCE_PX = 16
/** Nobody sees less than that. */
const NEAR_PX = 0.05
/** So much of the way behind is kept: the oldest step the leader still goes, and more than any line takes there and back. */
const KEPT_MS = OLDEST_MS + 2000
/** A turn is known here and there within a step or two of each other. */
const TURN_MS = 100

interface Stood {
  readonly atMs: number
  x: number
  y: number
  facing: Facing | null
}

/** Where the leader has the hero. */
export interface HeroThere {
  readonly x: number
  readonly y: number
  readonly facing: Facing | null
  /** Up to which moment of the run here they have walked; `null` = they have heard of no step yet. */
  readonly playedMs: number | null
  /** The leader has put somebody elsewhere since the last word. */
  readonly isJump: boolean
}

/**
 * The hero of the player at this device, while another one leads the run. They
 * go at once, by the same wish the leader hears of a little later, and are
 * put right when the leader has them elsewhere: than where they were at
 * that moment, not than where they are now. Make a new one for each scene.
 */
export class OwnHero implements LineHands {
  private out: HandsOut
  private hero: Actor | null = null
  private track: Stood[] = []
  private off = { x: 0, y: 0 }
  /** How far the last step put them right, and whether something stood in the way of it. */
  private put = { x: 0, y: 0 }
  private isBarred = false
  private readonly silence: Silence
  /** The button turns the pages of a text that is only theirs, until it is let go. */
  private isReading = false
  /** See {@link press}. */
  private isPressed = false

  constructor(
    private readonly scene: number,
    /** Whether a scene, a text or a pause has the hero where the run is led; the picture shows that a little later. */
    private readonly isHeld: () => boolean,
    private readonly now: () => number,
    /** Whether nothing stops the hero anywhere in the box from one place to the other. */
    private readonly isFree: (hero: Actor, from: Spot, to: Spot) => boolean = () => true,
    /** Told of each time the hero has to be put right by this much. */
    private readonly onOff: (px: number) => void = () => {},
  ) {
    this.out = new HandsOut(scene)
    this.silence = new Silence(now(), newsAge)
  }

  /** They pressed the button a moment before this map was there: it is down in the first step, whatever it is by now. */
  press(): void {
    this.out = new HandsOut(this.scene, false)
    this.isPressed = true
  }

  /** The clock of this run here, by which a press is told. */
  get timeMs(): number {
    return this.out.timeMs
  }

  get swings(): number {
    return this.out.swings
  }

  /** What is to be sent now. */
  take(): Hands | null {
    return this.out.take(this.now())
  }

  begin(hero: Actor): void {
    // The edge of the map takes back what the step before went over it.
    const last = this.track[this.track.length - 1]
    if (last && hero === this.hero) Object.assign(last, { x: hero.pos.x, y: hero.pos.y })
  }

  steer(hero: Actor, { elapsedMs, isFree }: HandsStep): void {
    const input = hero.get(InputSourceComponent)
    if (!input) return
    if (hero !== this.hero) this.follow(hero)
    input.actionHeld ||= this.isPressed
    this.isPressed = false
    this.out.pass(elapsedMs)
    const isLed = hero.has(LedBodyComponent)
    if (isLed) this.track = []
    else {
      this.takeBack(hero, elapsedMs)
      this.putRight(hero, elapsedMs)
    }
    this.track.push({ atMs: this.out.timeMs, x: hero.pos.x, y: hero.pos.y, facing: facingOf(hero) })
    const first = this.track.findLastIndex(({ atMs }) => atMs <= this.out.timeMs - KEPT_MS)
    if (first > 0) this.track.splice(0, first)

    this.silence.look(this.now())
    const stands = !isFree || isLed || this.isHeld() || this.silence.ms > NO_NEWS_MS
    if (stands) {
      // A button that is still down when they may go on is no new press.
      input.actionDown ||= input.actionHeld
      Object.assign(input, { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false })
    }
    if (hero.scene && SessionState.get(hero.scene, DialogueStateComponent)?.isOwn) this.isReading = true
    else if (!input.actionHeld) this.isReading = false
    if (this.isReading) {
      input.actionDown ||= input.actionHeld
      input.actionHeld = false
    }
    Object.assign(input, this.out.ask(input))
  }

  hear({ x, y, facing, playedMs, isJump }: HeroThere): void {
    this.silence.look(this.now())
    this.silence.end()
    const { hero } = this
    if (!hero || hero.has(LedBodyComponent)) return
    const then = playedMs === null ? null : this.stoodAt(playedMs)
    // Somebody built a wall where they stand. Here it would push them out, and the next word back in.
    const [player, there] = [hero.get(PlayerActorComponent), { x, y }]
    const isElsewhere = Math.hypot(x - hero.pos.x, y - hero.pos.y) > NEAR_PX
    if (player && isElsewhere && !this.isFree(hero, there, there)) player.isInWall = true
    if (isJump) {
      this.shift(hero, x - hero.pos.x, y - hero.pos.y)
      this.track = []
      this.off = { x: 0, y: 0 }
    }
    if (isJump || !then || playedMs === null) return
    this.turnRight(hero, facing, playedMs - TURN_MS)
    if (this.goAgain(hero, there, then, playedMs)) return
    this.off = { x: x - then.x, y: y - then.y }
    const px = Math.hypot(this.off.x, this.off.y)
    if (px > NEAR_PX) this.onOff(px)
  }

  private follow(hero: Actor): void {
    this.hero = hero
    this.track = []
    this.off = this.put = { x: 0, y: 0 }
    this.isBarred = false
  }

  /**
   * A wall or somebody on the way pushes them back from where they were put.
   * They are as wrong as before then, and little by little they never get past it.
   */
  private takeBack(hero: Actor, elapsedMs: number): void {
    const last = this.track[this.track.length - 1]
    const { put } = this
    this.put = { x: 0, y: 0 }
    if (!last || (put.x === 0 && put.y === 0)) return
    const x = pushedBack(hero.pos.x - last.x - (hero.vel.x * elapsedMs) / 1000, put.x)
    const y = pushedBack(hero.pos.y - last.y - (hero.vel.y * elapsedMs) / 1000, put.y)
    if (Math.hypot(x, y) < NEAR_PX) return
    this.isBarred = true
    for (const place of this.track) {
      place.x += x
      place.y += y
    }
  }

  private putRight(hero: Actor, elapsedMs: number): void {
    const { x, y } = this.off
    const px = Math.hypot(x, y)
    if (px === 0) return
    const isAtOnce = px > AT_ONCE_PX || px < NEAR_PX || this.isBarred
    const share = isAtOnce ? 1 : Math.min(1, elapsedMs / PUT_RIGHT_MS)
    this.isBarred = false
    this.shift(hero, x * share, y * share)
    this.put = { x: x * share, y: y * share }
    this.off = { x: x * (1 - share), y: y * (1 - share) }
  }

  /**
   * Whoever turns here in the moment a text opens where the run is led has not
   * turned there, and no step says so afterwards. A turn the leader may not have heard of yet stays.
   */
  private turnRight(hero: Actor, facing: Facing | null, sinceMs: number): void {
    const [player, input] = [hero.get(PlayerActorComponent), hero.get(InputSourceComponent)]
    if (!player || !facing || player.facing === facing || input?.moveX || input?.moveY) return
    const since = this.track.filter(({ atMs }) => atMs >= sinceMs)
    if (since.some((stood) => stood.facing !== player.facing)) return
    player.facing = facing
    for (const stood of since) stood.facing = facing
  }

  /**
   * The leader hears of the last steps a little later, and something may stop them there that they are
   * past here. Then they are where these steps lead from the leader's place, or they would go on beside
   * their real way for as long as the button is down.
   */
  private goAgain(hero: Actor, there: Spot, then: Spot, playedMs: number): boolean {
    const since = this.track.filter(({ atMs }) => atMs >= playedMs)
    const last = since[since.length - 1]
    if (!last) return false
    const again = goneAgain(there, [then, ...since], (from, to) => this.isFree(hero, from, to))
    const { x, y } = again[again.length - 1]
    if (Math.hypot(x - last.x - (there.x - then.x), y - last.y - (there.y - then.y)) <= AT_ONCE_PX) return false
    this.onOff(Math.hypot(x - last.x, y - last.y))
    hero.pos.x += x - last.x
    hero.pos.y += y - last.y
    this.track = since.map((stood, i) => ({ ...stood, ...again[i] }))
    this.track.unshift({ atMs: playedMs, ...there, facing: since[0].facing })
    this.off = this.put = { x: 0, y: 0 }
    return true
  }

  /** What was wrong then is right now, so it is not put right twice. */
  private shift(hero: Actor, x: number, y: number): void {
    hero.pos.x += x
    hero.pos.y += y
    for (const place of this.track) {
      place.x += x
      place.y += y
    }
  }

  private stoodAt(atMs: number): { x: number; y: number } | null {
    const next = this.track.findIndex((place) => place.atMs >= atMs)
    if (next < 0) return null
    const [from, to] = [this.track[next - 1], this.track[next]]
    if (!from) return to.atMs === atMs ? to : null
    const share = (atMs - from.atMs) / (to.atMs - from.atMs || 1)
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share }
  }
}

/** After a sleep the button may be up long since and the run elsewhere: that counts in full, until they hear how it is. */
const newsAge = (frameMs: number): number => (wasAway(frameMs) ? frameMs : Math.min(frameMs, LONGEST_FRAME_MS))

const facingOf = (hero: Actor): Facing | null => hero.get(PlayerActorComponent)?.facing ?? null

/** How much of a push goes against `put`, and takes no more than that back. */
function pushedBack(push: number, put: number): number {
  return put > 0 ? Math.min(0, Math.max(-put, push)) : Math.max(0, Math.min(-put, push))
}
