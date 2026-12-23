/** The pause window: in the middle, whole, with a button a thumb can hit. */
import { describe, expect, it } from '@gjsify/unit'

import { PAUSE_CONTINUE, PAUSE_TITLE, pauseLayout } from './pause-layout.ts'
import { pixelAdvance } from './pixel-font.ts'
import { TOUCH_MIN_TARGET } from './touch-layout.ts'

const SIZES = [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 640, height: 360 },
  { width: 1280, height: 720 },
]

export default async () => {
  await describe('pause layout', async () => {
    await it('keeps off what the host has in the corner of a low picture', async () => {
      const viewport = { x: 20, y: 0, width: 320, height: 180, k: 1 }
      const words = { title: PAUSE_TITLE.en, label: PAUSE_CONTINUE.en }
      const free = pauseLayout({ viewport, ratio: 1 }, words, pixelAdvance).window
      const toolbar = { x: 160, y: 0, width: 200, height: 70 }
      const { window } = pauseLayout({ viewport, ratio: 1, reserved: [toolbar] }, words, pixelAdvance)
      expect(free.y < 70).toBe(true)
      expect([window.x, window.y]).toStrictEqual([free.x, 70])
      expect(window.y + window.height <= 180).toBe(true)
    })

    for (const { width, height } of SIZES) {
      for (const language of ['en', 'de'] as const) {
        await it(`fits at ${width}×${height} in ${language}`, async () => {
          for (const ratio of [1, 1.5, 2, 3]) {
            for (const bottom of [0, 60]) {
              const viewport = { width: width * ratio, height: height * ratio }
              const inset = { bottom: bottom * ratio }
              const words = { title: PAUSE_TITLE[language], label: PAUSE_CONTINUE[language] }
              const { k, window, button } = pauseLayout({ viewport, inset, ratio }, words, pixelAdvance)
              expect(button.height >= TOUCH_MIN_TARGET * ratio && button.width >= TOUCH_MIN_TARGET * ratio).toBe(true)
              expect(button.x > window.x && button.y > window.y).toBe(true)
              expect(button.x + button.width < window.x + window.width).toBe(true)
              expect(button.y + button.height < window.y + window.height).toBe(true)
              expect(window.x >= 0 && window.y >= 0).toBe(true)
              expect(window.y + window.height <= viewport.height - inset.bottom).toBe(true)
              // In the middle, but for the pixels that keep it on the grid.
              expect(Math.abs(2 * window.x + window.width - viewport.width) <= 3 * k).toBe(true)
              expect(Math.abs(2 * window.y + window.height - viewport.height + inset.bottom) <= 3 * k).toBe(true)
            }
          }
        })
      }
    }
  })
}
