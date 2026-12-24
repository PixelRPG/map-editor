import type { Facing } from '../types/data/Facing.ts'
import { pickFacing } from './player-input.ts'

/** How somebody who moves by pixels really gets along. */
export interface Gait {
  /** Smoothed speed in px/s, so that one odd frame turns nobody and stops no feet. */
  velX: number
  velY: number
  moving: boolean
  facing: Facing
}

export function newGait(): Gait {
  return { velX: 0, velY: 0, moving: false, facing: 'down' }
}

/** How long what it did before counts, roughly. A turn or a stop shows after one to two of these. */
const SMOOTH_MS = 60
/** The shares of its own speed from which the feet begin to move, and below which they stop. */
const START_SHARE = 0.25
const STOP_SHARE = 0.15
/** How much stronger the other axis has to be before it turns: a way close to the diagonal does not flicker. */
const TURN_SHARE = 1.4

/** Take in a frame that moved it by `(dx, dy)`: the way that was gone, not the one it wanted to go. */
export function trackGait(gait: Gait, dx: number, dy: number, elapsedMs: number, ownPxPerSec: number): void {
  if (elapsedMs <= 0) return
  // Without a speed of its own it is only ever moved by others, and its feet stay still.
  if (ownPxPerSec <= 0) {
    haltGait(gait)
    return
  }
  const weight = 1 - Math.exp(-elapsedMs / SMOOTH_MS)
  gait.velX += ((dx / elapsedMs) * 1000 - gait.velX) * weight
  gait.velY += ((dy / elapsedMs) * 1000 - gait.velY) * weight
  const wasMoving = gait.moving
  const share = Math.hypot(gait.velX, gait.velY) / ownPxPerSec
  gait.moving = share >= (wasMoving ? STOP_SHARE : START_SHARE)
  if (!gait.moving) return
  const holdX = wasMoving && (gait.facing === 'left' || gait.facing === 'right') ? TURN_SHARE : 1
  const holdY = wasMoving && (gait.facing === 'up' || gait.facing === 'down') ? TURN_SHARE : 1
  gait.facing = pickFacing(gait.velX * holdX, gait.velY * holdY, gait.facing)
}

/** It stands, whatever it did before. */
export function haltGait(gait: Gait): void {
  gait.moving = false
  gait.velX = 0
  gait.velY = 0
}
