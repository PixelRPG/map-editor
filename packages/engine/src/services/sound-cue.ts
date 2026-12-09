/** How long a caption stays fully visible, then how long its fade takes (a cut under reduced motion). */
export const CUE_HOLD_MS = 1400
export const CUE_FADE_MS = 350
/** Captions on screen at once; a new sound id beyond this pushes the oldest out. */
export const CUE_MAX = 3

/** One caption: what it says, how long it has been up. */
export interface CueItem {
  readonly id: string
  text: string
  age: number
}

/**
 * Which captions are up. One slot per sound id: the same sound again refreshes
 * its caption (age 0, same place) instead of stacking another, so twenty
 * footsteps are one caption. Pure bookkeeping, no drawing.
 */
export class SoundCueTracker {
  readonly items: CueItem[] = []

  /** Show or refresh the caption of sound `id`. */
  show(id: string, text: string): void {
    const found = this.items.find((item) => item.id === id)
    if (found) {
      found.text = text
      found.age = 0
      return
    }
    this.items.push({ id, text, age: 0 })
    while (this.items.length > CUE_MAX) this.items.shift()
  }

  /** Age every caption by `elapsedMs`; drop the finished ones. Returns true when the set changed. */
  tick(elapsedMs: number, reducedMotion: boolean): boolean {
    const before = this.items.length
    for (const item of this.items) item.age += elapsedMs
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (cueAlpha(this.items[i].age, reducedMotion) <= 0) this.items.splice(i, 1)
    }
    return this.items.length !== before
  }

  clear(): void {
    this.items.length = 0
  }
}

/** Opacity of a caption `age` ms old: 1 while held, then a linear fade (or a cut when `reducedMotion`). */
export function cueAlpha(age: number, reducedMotion: boolean): number {
  if (age <= CUE_HOLD_MS) return 1
  if (reducedMotion) return 0
  return Math.min(1, Math.max(0, 1 - (age - CUE_HOLD_MS) / CUE_FADE_MS))
}
