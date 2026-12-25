// Pure sizing, timing and naming rules behind the animation editor dialog.
// GTK-free so they can be unit-tested (the dialog subclasses `Adw.Dialog`
// and can't be imported under `gjsify test`).

/** Duration (ms) a picture starts at when there is none to copy the time from. */
export const DEFAULT_DURATION_MS = 200

/** Bounds of a picture's time (ms). */
export const MIN_FRAME_MS = 50
export const MAX_FRAME_MS = 2000

/** Step (ms) one tap on "Shorter" / "Longer" moves the time. */
export const DURATION_STEP_MS = 50

/** Smallest edge of anything a finger has to hit. */
export const CHIP_MIN_WIDTH = 48
const CHIP_MAX_WIDTH = 144
/** Up to this time a chip keeps its smallest width; from there on it grows. */
const CHIP_BASE_MS = 100
const CHIP_PX_PER_MS = 0.16
/** Largest tile size the palette takes. */
const SHEET_MAX_SIZE = 128

/** Width of a picture in the strip: longer pictures are wider, none is too small to tap. */
export function chipWidthForDuration(duration: number): number {
  const width = Math.round(CHIP_MIN_WIDTH + (duration - CHIP_BASE_MS) * CHIP_PX_PER_MS)
  return Math.max(CHIP_MIN_WIDTH, Math.min(CHIP_MAX_WIDTH, width))
}

/**
 * Longer edge of a sheet picture (the palette's tile size), so that its
 * SHORTER edge can be tapped: a 16×32 figure at 48 would be 24 px wide.
 */
export function sheetTileSize(aspect: number | null): number {
  const narrow = Math.min(aspect ?? 1, 1 / (aspect ?? 1))
  return Math.min(SHEET_MAX_SIZE, Math.round(CHIP_MIN_WIDTH / narrow))
}

/** Keep a picture's time inside its range. */
export function clampFrameDuration(ms: number): number {
  return Math.max(MIN_FRAME_MS, Math.min(MAX_FRAME_MS, ms))
}

/** How fast a whole animation plays, in the words the simple view offers. */
export enum AnimationSpeed {
  Slow = 'slow',
  Normal = 'normal',
  Fast = 'fast',
}

/** The mean time per picture (ms) each speed stands for. */
const SPEED_MEAN_MS: Record<AnimationSpeed, number> = {
  [AnimationSpeed.Slow]: 300,
  [AnimationSpeed.Normal]: DEFAULT_DURATION_MS,
  [AnimationSpeed.Fast]: 100,
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length

/** The speed an animation is closest to, by its mean time per picture. */
export function speedOf(durations: readonly number[]): AnimationSpeed {
  if (durations.length === 0) return AnimationSpeed.Normal
  const distance = (speed: AnimationSpeed) => Math.abs(Math.log(Math.max(1, mean(durations)) / SPEED_MEAN_MS[speed]))
  return Object.values(AnimationSpeed).reduce((best, speed) => (distance(speed) < distance(best) ? speed : best))
}

/**
 * The same animation at another speed. Every time is scaled by ONE
 * factor, so a picture that stood twice as long still does; the factor
 * stops where the shortest or longest picture would leave its range.
 */
export function atSpeed(durations: readonly number[], speed: AnimationSpeed): number[] {
  if (durations.length === 0) return []
  const lowest = Math.min(1, MIN_FRAME_MS / Math.min(...durations))
  const highest = Math.max(1, MAX_FRAME_MS / Math.max(...durations))
  const factor = Math.max(lowest, Math.min(highest, SPEED_MEAN_MS[speed] / mean(durations)))
  return durations.map((duration) => Math.round(duration * factor))
}

/**
 * Animation names the dialog must refuse: every required role plus every
 * animation already on the character. In edit mode the entry being edited
 * is excluded so the user can keep its current name.
 */
export function reservedAnimationNames(
  requiredRoles: readonly string[],
  existing: ReadonlyArray<{ id: string }>,
  editingId: string | null,
): Set<string> {
  const reserved = new Set<string>(requiredRoles)
  for (const anim of existing) reserved.add(anim.id)
  if (editingId !== null) reserved.delete(editingId)
  return reserved
}

/** The name an animation gets: what was typed, else `fallback`, with a number behind it when that is taken. */
export function freeAnimationName(typed: string, fallback: string, reserved: ReadonlySet<string>): string {
  const wanted = typed.trim() || fallback
  let name = wanted
  for (let n = 2; reserved.has(name); n++) name = `${wanted} ${n}`
  return name
}
