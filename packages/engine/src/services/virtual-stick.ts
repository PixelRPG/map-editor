import type { UiRect } from './ui-anchor.ts'

/**
 * The on-screen joystick's decisions, as pure functions: where its base may
 * sit, how far the knob travels, which direction a thumb position means.
 * Where a thumb summons it is `touch-layout.ts`. All of it in CSS pixels.
 */

/** Diameter of the stick base that appears under the thumb. */
export const STICK_BASE_PX = 96

/** Diameter of the knob that follows the thumb inside the base. */
export const STICK_KNOB_PX = 44

/** How far the knob may travel from the base centre. */
export const STICK_MAX_TRAVEL_PX = 40

/**
 * Travel below which the stick reads as centred.
 *
 * A thumb resting on glass never holds still, and without a dead zone
 * the quantiser would flip the hero between two directions on the
 * jitter alone. 10 px is a quarter of the travel — small enough that
 * the stick still feels immediate, large enough to swallow the noise.
 */
export const STICK_DEAD_ZONE_PX = 10

/** A finger that is gone again sooner, without having moved, was a tap and not a step. */
export const STICK_TAP_MS = 180

/** How long the stick stays visible after the thumb leaves. */
export const STICK_HIDE_DELAY_MS = 300

/** A point on the canvas. */
export interface StickPoint {
  x: number
  y: number
}

/**
 * Move a requested stick centre so the whole base stays inside `area`.
 *
 * The stick appears *under the thumb*, and a thumb in the very corner
 * would otherwise put half the base off the screen, where the remaining
 * travel is asymmetric and the hero walks left more easily than right.
 * `area` is the region that summons it, so the base covers no button either.
 */
export function clampStickOrigin(point: StickPoint, area: UiRect): StickPoint {
  const radius = STICK_BASE_PX / 2
  const clampAxis = (value: number, from: number, extent: number): number => {
    // An area narrower than the base has no margin to give; centring
    // is the least wrong answer and keeps travel symmetric.
    if (extent <= STICK_BASE_PX) return from + extent / 2
    return Math.min(Math.max(value, from + radius), from + extent - radius)
  }
  return { x: clampAxis(point.x, area.x, area.width), y: clampAxis(point.y, area.y, area.height) }
}

/**
 * The knob's offset from the base centre for a thumb at `pointer`,
 * capped at {@link STICK_MAX_TRAVEL_PX}.
 *
 * Capping the vector's length rather than each axis keeps the knob on a
 * circle: clamping x and y separately would let a diagonal reach
 * `sqrt(2)` × further than a cardinal and draw the knob outside the
 * round base.
 */
export function stickKnobOffset(origin: StickPoint, pointer: StickPoint): StickPoint {
  const dx = pointer.x - origin.x
  const dy = pointer.y - origin.y
  const distance = Math.hypot(dx, dy)
  if (distance <= STICK_MAX_TRAVEL_PX || distance === 0) return { x: dx, y: dy }
  const scale = STICK_MAX_TRAVEL_PX / distance
  return { x: dx * scale, y: dy * scale }
}

/**
 * Turn a knob offset into a movement vector, quantised to eight
 * directions.
 *
 * Quantising — rather than passing the analog magnitude through — is
 * what makes touch produce *exactly* the vectors the keyboard can
 * produce, diagonals included (pre-scaled by `1/sqrt(2)`, matching
 * `readMovementInput`). The hero therefore moves at one speed however
 * they are being steered, and no gameplay tuned against the keyboard
 * behaves differently under a thumb. Eight rather than four because a
 * tile map's diagonals are walkable and a four-way stick makes
 * crossing a room a staircase of corrections.
 *
 * Analog speed is the thing given up. It is not free to add later
 * either — variable speed would need `MovementComponent` to treat the
 * vector's magnitude as a throttle, which the keyboard never produces
 * — so it is a deliberate deferral, not an oversight.
 */
export function stickVector(offset: StickPoint): { moveX: number; moveY: number } {
  const distance = Math.hypot(offset.x, offset.y)
  if (distance < STICK_DEAD_ZONE_PX) return { moveX: 0, moveY: 0 }

  // Round the angle to the nearest eighth of a turn, then read the unit
  // vector off it. `Math.round` of the resulting cosine/sine snaps
  // 0.707 to 1 and 6e-17 to 0, which is exactly the set of signs the
  // arrow keys can hold down.
  const octant = Math.round(Math.atan2(offset.y, offset.x) / (Math.PI / 4))
  const angle = octant * (Math.PI / 4)
  let moveX = Math.round(Math.cos(angle))
  let moveY = Math.round(Math.sin(angle))
  if (moveX !== 0 && moveY !== 0) {
    const inv = 1 / Math.SQRT2
    moveX *= inv
    moveY *= inv
  }
  return { moveX, moveY }
}
