import { describe, expect, it } from '@gjsify/unit'
import { reportTouchscreen } from './touchscreen.ts'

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
}
