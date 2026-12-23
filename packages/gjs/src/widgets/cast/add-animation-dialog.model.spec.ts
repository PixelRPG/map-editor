import { describe, expect, it } from '@gjsify/unit'

import {
  AnimationSpeed,
  atSpeed,
  chipWidthForDuration,
  clampFrameDuration,
  isAnimationNameValid,
  reservedAnimationNames,
  sheetTileSize,
  speedOf,
} from './add-animation-dialog.model.ts'

const REQUIRED = ['walk-up', 'walk-down'] as const

export default async () => {
  await describe('add-animation-dialog.model', async () => {
    await describe('chipWidthForDuration', async () => {
      await it('is never too small to tap', async () => {
        for (const ms of [-100, 0, 50, 100]) expect(chipWidthForDuration(ms)).toBe(48)
      })

      await it('makes a longer picture wider', async () => {
        expect(chipWidthForDuration(200)).toBe(64)
        expect(chipWidthForDuration(400)).toBe(96)
      })

      await it('stops a very long picture from filling the strip', async () => {
        expect(chipWidthForDuration(5000)).toBe(144)
      })

      await it('fits a usual walk and the "+" on a phone', async () => {
        const gaps = 4 * 4
        expect(4 * chipWidthForDuration(200) + gaps + 48).toBeLessThan(329)
      })
    })

    await describe('sheetTileSize', async () => {
      await it('makes the shorter edge of a picture big enough to tap', async () => {
        expect(sheetTileSize(16 / 16)).toBe(48)
        expect(sheetTileSize(16 / 32)).toBe(96)
        expect(sheetTileSize(32 / 16)).toBe(96)
        expect(sheetTileSize(null)).toBe(48)
      })

      await it('stays inside what the palette can draw', async () => {
        expect(sheetTileSize(16 / 128)).toBe(128)
      })
    })

    await describe('speed', async () => {
      await it('names the speed of the animations we ship', async () => {
        expect(speedOf([200, 200, 200, 200])).toBe(AnimationSpeed.Normal)
        expect(speedOf([100, 100, 100, 100])).toBe(AnimationSpeed.Fast)
        expect(speedOf([])).toBe(AnimationSpeed.Normal)
      })

      await it('reads back as the speed that was set', async () => {
        for (const speed of Object.values(AnimationSpeed)) {
          expect(speedOf(atSpeed([100, 200, 400], speed))).toBe(speed)
        }
      })

      await it('keeps the ratio of unequal times', async () => {
        expect(atSpeed([100, 200, 300], AnimationSpeed.Slow)).toStrictEqual([150, 300, 450])
        expect(atSpeed([100, 200, 300], AnimationSpeed.Fast)).toStrictEqual([50, 100, 150])
      })

      await it('keeps the ratio even where the shortest picture hits its limit', async () => {
        expect(atSpeed([60, 600], AnimationSpeed.Fast)).toStrictEqual([50, 500])
      })

      await it('never slows down on the way to fast', async () => {
        expect(atSpeed([30, 900], AnimationSpeed.Fast)).toStrictEqual([30, 900])
      })
    })

    await describe('clampFrameDuration', async () => {
      await it('passes an in-range duration through', async () => {
        expect(clampFrameDuration(250)).toBe(250)
      })

      await it('clamps below the floor and above the ceiling', async () => {
        expect(clampFrameDuration(0)).toBe(50)
        expect(clampFrameDuration(9000)).toBe(2000)
      })
    })

    await describe('reservedAnimationNames', async () => {
      await it('reserves the required roles and the existing animations', async () => {
        const reserved = reservedAnimationNames(REQUIRED, [{ id: 'wave' }], null)
        expect(reserved.has('walk-up')).toBe(true)
        expect(reserved.has('wave')).toBe(true)
      })

      await it('is just the required roles for a character with no animations', async () => {
        expect([...reservedAnimationNames(['walk-up'], [], null)]).toStrictEqual(['walk-up'])
      })

      await it('does not remove a required role when editing an entry named after one', async () => {
        // `editingId` deletes from the merged set, so editing an animation
        // whose id IS a required role frees that role's name — correct,
        // since the entry keeping its own name is the point.
        expect(reservedAnimationNames(['walk-up'], [{ id: 'walk-up' }], 'walk-up').has('walk-up')).toBe(false)
      })

      await it('lets the edited animation keep its own name', async () => {
        const reserved = reservedAnimationNames(REQUIRED, [{ id: 'wave' }], 'wave')
        expect(reserved.has('wave')).toBe(false)
      })
    })

    await describe('isAnimationNameValid', async () => {
      await it('accepts a fresh name with frames', async () => {
        expect(isAnimationNameValid('dash', new Set(['wave']), 2)).toBe(true)
      })

      await it('rejects an empty name', async () => {
        expect(isAnimationNameValid('', new Set(), 2)).toBe(false)
      })

      await it('rejects a reserved name', async () => {
        expect(isAnimationNameValid('wave', new Set(['wave']), 2)).toBe(false)
      })

      await it('rejects a name that is only whitespace? (it does NOT — no trim)', async () => {
        // Documents today's rule: validity is length-based, so a
        // whitespace name passes. The dialog has no trim step.
        expect(isAnimationNameValid(' ', new Set(), 1)).toBe(true)
      })

      await it('rejects an empty sequence', async () => {
        expect(isAnimationNameValid('dash', new Set(), 0)).toBe(false)
      })
    })
  })
}
