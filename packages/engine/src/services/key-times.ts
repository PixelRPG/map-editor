import type { Keyboard, Keys } from 'excalibur'
import type { KeyboardLike } from '../utils/player-input.ts'
import { eventTime, type FrameStep, stepAt } from './frame-steps.ts'

interface KeyChange {
  readonly key: Keys
  readonly down: boolean
  readonly atMs: number
}

/**
 * When the keys went down and came up since the last frame. A frame that is cut
 * into steps asks for each of them, so that a short tap on a slow device is a
 * short walk: neither a whole frame long nor missed, because the key was up
 * again when the frame looked.
 */
export class KeyTimes {
  private changes: KeyChange[] = []
  /** What was down when the last frame ended. */
  private readonly held = new Set<Keys>()
  private keyboard: Keyboard | undefined

  public watch(keyboard: Keyboard | undefined): void {
    this.keyboard = keyboard
    keyboard?.on('press', ({ key, originalEvent }) => this.note(key, true, eventTime(originalEvent)))
    keyboard?.on('release', ({ key, originalEvent }) => this.note(key, false, eventTime(originalEvent)))
  }

  /** One that comes up without having gone down here was pressed in another window: nothing for the game. */
  public note(key: Keys, down: boolean, atMs: number): void {
    const wasDown = this.changes.findLast((change) => change.key === key)?.down ?? this.held.has(key)
    if (down || wasDown) this.changes.push({ key, down, atMs })
  }

  /** The frame has read them. */
  public forget(): void {
    for (const { key, down } of this.changes) {
      if (down) this.held.add(key)
      else this.held.delete(key)
    }
    if (this.changes.length > 0) this.changes = []
    // A window that loses the keyboard lets go of all keys without a word.
    for (const key of this.held) if (this.keyboard?.isHeld(key) === false) this.held.delete(key)
  }

  /** `kb` as it was in that step. */
  public during(kb: KeyboardLike, step: FrameStep): KeyboardLike {
    if (this.changes.length === 0) return kb
    return {
      getKeys: () => kb.getKeys?.() ?? [],
      isHeld: (key) => this.wasHeld(kb, key, step),
      wasPressed: (key) => this.wentDown(kb, key, step),
    }
  }

  /** Not in a step before it is held: whoever takes the first press for the button would then miss the real one. */
  private wentDown(kb: KeyboardLike, key: Keys, step: FrameStep): boolean {
    const presses = this.changes.filter((change) => change.key === key && change.down)
    if (presses.length === 0) return !!kb.wasPressed?.(key)
    return presses.some(({ atMs }) => stepAt(step, atMs) === step.index)
  }

  private wasHeld(kb: KeyboardLike, key: Keys, step: FrameStep): boolean {
    const changes = this.changes.filter((change) => change.key === key)
    if (changes.length === 0) return kb.isHeld(key)
    let held = this.held.has(key)
    let since = -1
    for (const { down, atMs } of changes) {
      const at = stepAt(step, atMs)
      // A tap is one step long at least.
      const from = down ? at : Math.max(at, since + 1)
      if (from > step.index) break
      held = down
      since = down ? at : since
    }
    return held
  }
}

const times = new WeakMap<object, KeyTimes>()

/** Note the keys of `engine` from now on. */
export function watchKeyTimes(engine: { readonly input: { readonly keyboard?: Keyboard } }): KeyTimes {
  const noted = new KeyTimes()
  noted.watch(engine.input.keyboard)
  times.set(engine, noted)
  return noted
}

export function keyTimes(engine: object): KeyTimes | undefined {
  return times.get(engine)
}
