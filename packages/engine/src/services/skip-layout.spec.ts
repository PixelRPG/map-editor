/**
 * Where the Skip control sits: big enough for a thumb and on top of
 * nothing else, at the sizes people play at.
 */

import { describe, expect, it } from '@gjsify/unit'

import { dialogueGeometry } from './dialogue-layout.ts'
import { pixelAdvance } from './pixel-font.ts'
import { hitSkip, SKIP_LABEL, SKIP_MIN_TARGET, skipLayout } from './skip-layout.ts'

/** What the maker's action button covers at the bottom: 64 px and its margin. */
const ACTION_BUTTON = 88
/** The heart row and the app's Stop pill end above this line. */
const TOP_CHROME = 62
/** The corner the joystick owns, see `virtual-stick.ts` in `@pixelrpg/gjs`. */
const STICK = { width: 0.55, height: 0.45 }

const SIZES = [
  { name: 'phone', width: 360, height: 720, touch: true },
  { name: 'small phone', width: 320, height: 568, touch: true },
  { name: 'phone, landscape', width: 720, height: 360, touch: true },
  { name: 'long phone, landscape', width: 844, height: 390, touch: true },
  { name: 'tablet', width: 768, height: 1024, touch: true },
  { name: 'desktop', width: 1280, height: 800, touch: false },
  { name: 'big desktop', width: 1920, height: 1200, touch: false },
]

export default async () => {
  await describe('skip layout', async () => {
    for (const { name, width, height, touch } of SIZES) {
      for (const ratio of [1, 1.5, 2, 3]) {
        for (const label of Object.values(SKIP_LABEL)) {
          await it(`${label} on a ${name} at ${ratio}x`, async () => {
            const viewport = { width: Math.round(width * ratio), height: Math.round(height * ratio) }
            const box = dialogueGeometry(viewport, { bottom: (touch ? ACTION_BUTTON : 0) * ratio })
            const at = skipLayout(box, label, ratio, pixelAdvance)
            expect(at.width >= SKIP_MIN_TARGET * ratio).toBe(true)
            expect(at.height >= SKIP_MIN_TARGET * ratio).toBe(true)
            expect([at.width % at.k, at.height % at.k]).toStrictEqual([0, 0])
            expect(at.x >= 0 && at.x + at.width <= viewport.width).toBe(true)
            // Above the text box, below what sits at the top.
            expect(at.y + at.height <= box.originY).toBe(true)
            expect(at.y >= TOP_CHROME * ratio).toBe(true)
            const besideStick = at.x > viewport.width * STICK.width
            const aboveStick = at.y + at.height <= viewport.height * (1 - STICK.height)
            if (touch) expect(besideStick || aboveStick).toBe(true)
          })
        }
      }
    }

    await it('is hit on what is drawn and nowhere else', async () => {
      const at = skipLayout(dialogueGeometry({ width: 360, height: 720 }), 'Skip', 1, pixelAdvance)
      expect(hitSkip(at, at.x, at.y)).toBe(true)
      expect(hitSkip(at, at.x + at.width - 1, at.y + at.height - 1)).toBe(true)
      expect(hitSkip(at, at.x - 1, at.y)).toBe(false)
      expect(hitSkip(at, at.x, at.y + at.height)).toBe(false)
    })
  })
}
