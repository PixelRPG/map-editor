import type { AnimationFrame, CharacterAnimation } from '@pixelrpg/engine'

import { clampFrameDuration, DEFAULT_DURATION_MS, DURATION_STEP_MS } from './add-animation-dialog.model.ts'
import { insertAt, moveTo, removeAt } from './animation-sequence.ts'

interface Snapshot {
  readonly frames: readonly AnimationFrame[]
  readonly selected: number
}

/**
 * An animation while it is being edited: its pictures, which one is
 * selected, and the way back.
 *
 * GTK-free, so the rule the editor stands on can be tested: selecting
 * never changes the list, and everything that does can be undone. An
 * edit that changes nothing returns `false` and leaves no undo step, so
 * "Undo" always does something a person can see.
 */
export class AnimationDraft {
  private readonly _source: CharacterAnimation | null
  private _now: Snapshot
  private _past: Snapshot[] = []
  /** Picture whose time is being dialled in; one spin is one undo step. */
  private _retiming = -1

  constructor(source: CharacterAnimation | null = null) {
    this._source = source
    const frames = source?.frames.map((frame) => ({ ...frame })) ?? []
    this._now = { frames, selected: frames.length > 0 ? 0 : -1 }
  }

  /** The pictures in playing order. */
  get frames(): readonly AnimationFrame[] {
    return this._now.frames
  }

  get frameCount(): number {
    return this._now.frames.length
  }

  /** Time per picture (ms), in playing order. */
  get durations(): number[] {
    return this._now.frames.map((frame) => frame.duration)
  }

  /** Index of the selected picture, `-1` when there is none. */
  get selected(): number {
    return this._now.selected
  }

  get selectedFrame(): AnimationFrame | null {
    return this._now.frames[this._now.selected] ?? null
  }

  get canUndo(): boolean {
    return this._past.length > 0
  }

  /** Select a picture. Never touches the list and is not an undo step. */
  select(index: number): boolean {
    if (index === this._now.selected || !this._now.frames[index]) return false
    this._now = { frames: this._now.frames, selected: index }
    this._retiming = -1
    return true
  }

  /** Add a picture at the end and select it. */
  append(spriteId: number, duration = DEFAULT_DURATION_MS): boolean {
    return this.insert(this.frameCount, spriteId, duration)
  }

  /** Add a picture before position `gap` and select it. */
  insert(gap: number, spriteId: number, duration = DEFAULT_DURATION_MS): boolean {
    const at = Math.max(0, Math.min(gap, this.frameCount))
    return this._commit(insertAt(this._now.frames, at, { spriteId, duration }), at)
  }

  /** Take the selected picture out; the one after it is selected next. */
  remove(): boolean {
    const { frames, selected } = this._now
    if (!frames[selected]) return false
    return this._commit(removeAt(frames, selected), Math.min(selected, frames.length - 2))
  }

  /** Move the picture at `from` before position `gap`; it stays selected. */
  move(from: number, gap: number): boolean {
    if (!this._now.frames[from]) return false
    const to = Math.max(0, Math.min(gap, this.frameCount))
    // The gaps on both sides of a picture are where it already is.
    if (to === from || to === from + 1) return false
    return this._commit(moveTo(this._now.frames, from, to), to > from ? to - 1 : to)
  }

  /** Give one picture its own time. Turning one dial is one undo step. */
  setDuration(index: number, duration: number): boolean {
    const frame = this._now.frames[index]
    const next = clampFrameDuration(duration)
    if (!frame || frame.duration === next) return false
    const frames = this._now.frames.map((f, i) => (i === index ? { ...f, duration: next } : f))
    if (this._retiming === index) {
      this._now = { frames, selected: this._now.selected }
      return true
    }
    this._commit(frames, this._now.selected)
    this._retiming = index
    return true
  }

  /** Make one picture longer (`steps` > 0) or shorter by whole steps. */
  nudge(index: number, steps: number): boolean {
    const frame = this._now.frames[index]
    if (!frame) return false
    this._retiming = -1
    const changed = this.setDuration(index, frame.duration + steps * DURATION_STEP_MS)
    this._retiming = -1
    return changed
  }

  /** Give every picture the same time. */
  setAllDurations(duration: number): boolean {
    const next = clampFrameDuration(duration)
    if (this._now.frames.every((frame) => frame.duration === next)) return false
    return this._commit(
      this._now.frames.map((frame) => ({ ...frame, duration: next })),
      this._now.selected,
    )
  }

  /** Take the last change back, with the selection it was made on. */
  undo(): boolean {
    const last = this._past.pop()
    if (!last) return false
    this._now = last
    this._retiming = -1
    return true
  }

  /**
   * The animation as it is saved. Built on top of the one that was
   * opened, so what this editor does not show (`loop`) survives.
   */
  build(id: string): CharacterAnimation {
    return { ...this._source, id, frames: this._now.frames.map((frame) => ({ ...frame })) }
  }

  private _commit(frames: readonly AnimationFrame[], selected: number): boolean {
    this._past.push(this._now)
    this._now = { frames, selected }
    this._retiming = -1
    return true
  }
}
