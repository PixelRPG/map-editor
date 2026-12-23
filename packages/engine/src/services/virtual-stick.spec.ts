/**
 * The joystick's contract, above all that it produces exactly the eight
 * vectors the keyboard produces, so a thumb and an arrow key move the hero
 * at the same speed.
 */

import { describe, expect, it } from '@gjsify/unit'

import {
  clampStickOrigin,
  STICK_BASE_PX,
  STICK_DEAD_ZONE_PX,
  STICK_MAX_TRAVEL_PX,
  stickKnobOffset,
  stickVector,
} from './virtual-stick.ts'

const AREA = { x: 0, y: 0, width: 1000, height: 600 }
const close = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9

export default async () => {
  await describe('clampStickOrigin', async () => {
    await it('keeps the base fully on screen', async () => {
      const radius = STICK_BASE_PX / 2
      const clamped = clampStickOrigin({ x: 2, y: 598 }, AREA)
      expect(clamped.x).toBe(radius)
      expect(clamped.y).toBe(600 - radius)
    })

    await it('leaves a comfortable press where it is', async () => {
      const clamped = clampStickOrigin({ x: 160, y: 480 }, AREA)
      expect(clamped.x).toBe(160)
      expect(clamped.y).toBe(480)
    })

    await it('keeps off what covers the edges', async () => {
      const clamped = clampStickOrigin({ x: 2, y: 598 }, { x: 30, y: 0, width: 900, height: 560 })
      expect(clamped).toStrictEqual({ x: 30 + STICK_BASE_PX / 2, y: 560 - STICK_BASE_PX / 2 })
    })

    await it('centres on a canvas too small to hold the base', async () => {
      const clamped = clampStickOrigin({ x: 5, y: 5 }, { x: 0, y: 0, width: 60, height: 40 })
      expect(clamped.x).toBe(30)
      expect(clamped.y).toBe(20)
    })
  })

  await describe('stickKnobOffset', async () => {
    await it('follows the thumb inside the travel limit', async () => {
      const offset = stickKnobOffset({ x: 100, y: 100 }, { x: 120, y: 90 })
      expect(offset.x).toBe(20)
      expect(offset.y).toBe(-10)
    })

    await it('caps travel on a circle, not per axis', async () => {
      // A diagonal clamped per axis would reach sqrt(2)x further and
      // draw the knob outside the round base.
      const offset = stickKnobOffset({ x: 0, y: 0 }, { x: 400, y: 400 })
      expect(close(Math.hypot(offset.x, offset.y), STICK_MAX_TRAVEL_PX)).toBe(true)
    })

    await it('survives a thumb exactly on the centre', async () => {
      const offset = stickKnobOffset({ x: 50, y: 50 }, { x: 50, y: 50 })
      expect(offset.x).toBe(0)
      expect(offset.y).toBe(0)
    })
  })

  await describe('stickVector', async () => {
    await it('reads as centred inside the dead zone', async () => {
      const vector = stickVector({ x: STICK_DEAD_ZONE_PX - 1, y: 0 })
      expect(vector.moveX).toBe(0)
      expect(vector.moveY).toBe(0)
    })

    await it('produces clean cardinals', async () => {
      expect(stickVector({ x: 40, y: 0 }).moveX).toBe(1)
      expect(stickVector({ x: 40, y: 0 }).moveY).toBe(0)
      expect(stickVector({ x: -40, y: 0 }).moveX).toBe(-1)
      expect(stickVector({ x: 0, y: -40 }).moveY).toBe(-1)
      expect(stickVector({ x: 0, y: 40 }).moveY).toBe(1)
    })

    await it('pre-scales diagonals the way the keyboard does', async () => {
      // `readMovementInput` scales a two-key diagonal by 1/sqrt(2); the
      // stick must match it exactly or touch moves faster than keys.
      const vector = stickVector({ x: 30, y: 30 })
      expect(close(vector.moveX, 1 / Math.SQRT2)).toBe(true)
      expect(close(vector.moveY, 1 / Math.SQRT2)).toBe(true)
    })

    await it('never exceeds unit length in any direction', async () => {
      // The property the quantisation exists to guarantee: one speed,
      // whichever way the thumb points.
      for (let degrees = 0; degrees < 360; degrees += 3) {
        const radians = (degrees * Math.PI) / 180
        const vector = stickVector({ x: Math.cos(radians) * 40, y: Math.sin(radians) * 40 })
        expect(Math.hypot(vector.moveX, vector.moveY) <= 1 + 1e-9).toBe(true)
      }
    })

    await it('quantises every angle to one of the eight keyboard vectors', async () => {
      const diagonal = 1 / Math.SQRT2
      const allowed = [0, 1, -1, diagonal, -diagonal]
      for (let degrees = 0; degrees < 360; degrees += 1) {
        const radians = (degrees * Math.PI) / 180
        const vector = stickVector({ x: Math.cos(radians) * 40, y: Math.sin(radians) * 40 })
        expect(allowed.some((value) => close(value, vector.moveX))).toBe(true)
        expect(allowed.some((value) => close(value, vector.moveY))).toBe(true)
      }
    })
  })
}
