import { describe, expect, it } from '@gjsify/unit'
import { labelTop } from './piece-frame.ts'

const LABEL = { left: 100, width: 60, height: 20 }
const TOOLBAR = { x: 20, y: 10, width: 200, height: 40 }
const SCREEN = { top: 0, bottom: 600, covered: [TOOLBAR] }

export default async () => {
  await describe('the size beside a frame', async () => {
    await it('stands above it, or below when that is wanted', async () => {
      expect(labelTop({ from: 200, to: 300 }, LABEL, false, SCREEN)).toBe(174)
      expect(labelTop({ from: 200, to: 300 }, LABEL, true, SCREEN)).toBe(306)
    })

    await it('changes the side where a toolbar lies over it or the screen ends', async () => {
      expect(labelTop({ from: 60, to: 300 }, LABEL, false, SCREEN)).toBe(306)
      expect(labelTop({ from: 5, to: 300 }, { ...LABEL, left: 400 }, false, SCREEN)).toBe(306)
      expect(labelTop({ from: 200, to: 590 }, LABEL, true, SCREEN)).toBe(174)
      // Beside the toolbar there is room.
      expect(labelTop({ from: 60, to: 300 }, { ...LABEL, left: 400 }, false, SCREEN)).toBe(34)
    })

    await it('stays in sight with no room on either side', async () => {
      expect(labelTop({ from: -50, to: 700 }, { ...LABEL, left: 400 }, false, SCREEN)).toBe(0)
      expect(labelTop({ from: -50, to: 700 }, { ...LABEL, left: 400 }, true, SCREEN)).toBe(580)
    })
  })
}
