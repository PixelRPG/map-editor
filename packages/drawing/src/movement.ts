import type { Drawing } from './drawing.ts'

/** The ready-made ways a picture can move by itself. */
export const MOVING_WAYS = ['sways', 'flows', 'flickers', 'glitters', 'bobs'] as const
export type MovingWay = (typeof MOVING_WAYS)[number]

/**
 * How the same picture moves in several places: each for itself (`apart`), one after the other as wind goes over
 * grass (`wind`), or all at once, so that water goes on into the next tile (`together`).
 */
export const NEIGHBOURS_OF: Readonly<Record<MovingWay, 'apart' | 'wind' | 'together'>> = {
  sways: 'wind',
  flows: 'together',
  flickers: 'apart',
  glitters: 'apart',
  bobs: 'apart',
}

export const MOVING_SPEEDS = ['slow', 'usual', 'fast'] as const
export type MovingSpeed = (typeof MOVING_SPEEDS)[number]

/** One step: which picture, and for how many beats. */
export interface MovingStep {
  /** 0 is the picture itself, 1 the first of {@link Movement.pictures}. */
  readonly picture: number
  readonly beats: number
}

/** How a picture moves: the pictures it needs besides itself, and the order they come in, over and over again. */
export interface Movement {
  readonly pictures: readonly Drawing[]
  readonly steps: readonly MovingStep[]
}

/**
 * How long a beat is, in ms. Each is a whole part of the slower one, so pictures that move in different ways
 * change in the same moments, and whoever draws them can rest in between.
 */
export const BEAT_MS: Readonly<Record<MovingSpeed, number>> = { slow: 400, usual: 200, fast: 100 }

/** `[picture, beats]` after each other, as one reads them. */
export const stepsOf = (...steps: readonly (readonly [picture: number, beats: number])[]): MovingStep[] =>
  steps.map(([picture, beats]) => ({ picture, beats }))
