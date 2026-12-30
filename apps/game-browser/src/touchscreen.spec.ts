import { describe, expect, it } from '@gjsify/unit'
import { isPhone, reportTouchscreen } from './touchscreen.ts'

export default async () => {
  await describe('reportTouchscreen', async () => {
    await it('has the buttons ready on a touchscreen, and only there', async () => {
      const noted = (maxTouchPoints: number) => {
        let times = 0
        reportTouchscreen({ noteTouchscreen: () => void times++ }, { maxTouchPoints })
        return times
      }
      expect([noted(0), noted(1), noted(10)]).toStrictEqual([0, 1, 1])
    })
  })

  await describe('isPhone', async () => {
    await it('is a small screen for fingers, held either way, and neither a tablet nor a small window', async () => {
      const is = (innerWidth: number, innerHeight: number, maxTouchPoints = 5) =>
        isPhone({ innerWidth, innerHeight }, { maxTouchPoints })
      expect([is(360, 640), is(640, 360), is(932, 430)]).toStrictEqual([true, true, true])
      expect([is(600, 960), is(1280, 800), is(360, 640, 0)]).toStrictEqual([false, false, false])
    })
  })
}
