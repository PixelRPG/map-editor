import type { InputIntent } from '../utils/player-input.ts'
import { type Hands, MOST_WAYS, type Presses, type Way, wayOf, wishOfWay } from './hands.ts'

/** A message goes so often, also when nothing has changed. */
const EVERY_MS = 33
/** A change does not wait for that, but two messages are at least so far apart. */
const SOONEST_MS = 16
/** A frame comes when it comes: half of one early is nearer than half of one late. */
const EARLY_MS = 4
/** So long a change is told again and again. */
const REPEATED_MS = 150

/** The guest's end: what they press in a scene, as it has to be told. Make a new one for each scene. */
export class HandsOut {
  private atMs = 0
  private ways: Way[] = [{ atMs: 0, turn: 0, strength: 0 }]
  private action: Presses = { count: 0, atMs: 0 }
  private attack: Presses = { count: 0, atMs: 0 }
  private attackWasHeld = true
  private isNew = false
  private sentAt = Number.NEGATIVE_INFINITY

  constructor(
    private readonly scene: number,
    /** A button that is down from the beginning is no press. */
    private actionWasHeld = true,
  ) {}

  /**
   * How long this run has gone on here: the leader says up to which moment of it their
   * places count (`HandsIn.playedMs`).
   */
  get timeMs(): number {
    return this.atMs
  }

  /** How often the other button was pressed. */
  get swings(): number {
    return this.attack.count
  }

  /** The hero has gone on for that long, by what was asked for last. */
  pass(elapsedMs: number): void {
    this.atMs += Math.max(0, elapsedMs)
  }

  /**
   * From now on this is asked for. Answers the wish the own hero has to
   * follow, which is that of the leader's too. `actionDown`: the button is down, though it asks nothing.
   */
  ask({ moveX, moveY, actionHeld, attackHeld, actionDown = false }: InputIntent & { readonly actionDown?: boolean }): {
    moveX: number
    moveY: number
  } {
    const atMs = Math.round(this.atMs)
    const way = wayOf(moveX, moveY)
    const last = this.ways[this.ways.length - 1]
    if (way.turn !== last.turn || way.strength !== last.strength) this.go({ atMs, ...way })
    if (actionHeld && !this.actionWasHeld) this.action = this.pressed(this.action, atMs)
    if (attackHeld && !this.attackWasHeld) this.attack = this.pressed(this.attack, atMs)
    this.actionWasHeld = actionHeld || actionDown
    this.attackWasHeld = attackHeld
    return wishOfWay(way)
  }

  /** What is to be sent now, `null` = nothing yet. Ask after every frame. */
  take(nowMs: number): Hands | null {
    const passed = nowMs - this.sentAt
    if (passed < (this.isNew ? SOONEST_MS : EVERY_MS) - EARLY_MS) return null
    this.sentAt = nowMs
    this.isNew = false
    const atMs = Math.round(this.atMs)
    // The last one before that time stays: it says how the hero went until the next.
    const first = this.ways.findLastIndex((way) => way.atMs <= atMs - REPEATED_MS)
    this.ways.splice(0, Math.max(first, this.ways.length - MOST_WAYS, 0))
    return { scene: this.scene, atMs, ways: [...this.ways], action: this.action, attack: this.attack }
  }

  private go(way: Way): void {
    // Two changes in one ms: the later one counts.
    if (this.ways[this.ways.length - 1].atMs === way.atMs) this.ways.pop()
    this.ways.push(way)
    this.isNew = true
  }

  private pressed({ count }: Presses, atMs: number): Presses {
    this.isNew = true
    return { count: count + 1, atMs }
  }
}
