import type { Actor } from 'excalibur'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { LedBodyComponent } from '../components/led-body.component.ts'
import type { HandsStep, LineHands } from '../services/line-hands.ts'
import type { Hands } from './hands.ts'
import { HandsOut } from './hands-out.ts'

/** Nothing newer from the leader for so long, and the hero stands: they would only have to be thrown back. */
export const NO_NEWS_MS = 500
/** A hero that is somewhere else than the leader has them gets there in about this time. */
const PUT_RIGHT_MS = 100
/** From about a tile on it is no mistake of a step: they were put there, and are there at once. */
const AT_ONCE_PX = 16
/** Nobody sees less than that. */
const NEAR_PX = 0.05
/** So much of the way behind is kept: more than any line takes there and back. */
const KEPT_MS = 2000

interface Stood {
  readonly atMs: number
  x: number
  y: number
}

/** Where the leader has the hero. */
export interface HeroThere {
  readonly x: number
  readonly y: number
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
  private readonly out: HandsOut
  private hero: Actor | null = null
  private track: Stood[] = []
  private off = { x: 0, y: 0 }
  private heardAt: number

  constructor(
    scene: number,
    /** Whether a scene, a text or a pause has the hero where the run is led; the picture shows that a little later. */
    private readonly isHeld: () => boolean,
    private readonly now: () => number,
    /** Told of each time the hero has to be put right by this much. */
    private readonly onOff: (px: number) => void = () => {},
  ) {
    this.out = new HandsOut(scene)
    this.heardAt = now()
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
    this.out.pass(elapsedMs)
    const isLed = hero.has(LedBodyComponent)
    if (isLed) this.track = []
    else this.putRight(hero, elapsedMs)
    this.track.push({ atMs: this.out.timeMs, x: hero.pos.x, y: hero.pos.y })
    const first = this.track.findLastIndex(({ atMs }) => atMs <= this.out.timeMs - KEPT_MS)
    if (first > 0) this.track.splice(0, first)

    const stands = !isFree || isLed || this.isHeld() || this.now() - this.heardAt > NO_NEWS_MS
    if (stands) {
      // A button that is still down when they may go on is no new press.
      input.actionDown ||= input.actionHeld
      Object.assign(input, { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false })
    }
    Object.assign(input, this.out.ask(input))
  }

  hear({ x, y, playedMs, isJump }: HeroThere): void {
    this.heardAt = this.now()
    const { hero } = this
    if (!hero || hero.has(LedBodyComponent)) return
    const then = playedMs === null ? null : this.stoodAt(playedMs)
    if (isJump) {
      this.shift(hero, x - hero.pos.x, y - hero.pos.y)
      this.track = []
      this.off = { x: 0, y: 0 }
    }
    if (isJump || !then) return
    this.off = { x: x - then.x, y: y - then.y }
    const px = Math.hypot(this.off.x, this.off.y)
    if (px > NEAR_PX) this.onOff(px)
  }

  private follow(hero: Actor): void {
    this.hero = hero
    this.track = []
    this.off = { x: 0, y: 0 }
  }

  private putRight(hero: Actor, elapsedMs: number): void {
    const { x, y } = this.off
    const px = Math.hypot(x, y)
    if (px === 0) return
    const share = px > AT_ONCE_PX || px < NEAR_PX ? 1 : Math.min(1, elapsedMs / PUT_RIGHT_MS)
    this.shift(hero, x * share, y * share)
    this.off = { x: x * (1 - share), y: y * (1 - share) }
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
