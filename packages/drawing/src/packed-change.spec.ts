import { describe, expect, it } from '@gjsify/unit'

import type { ChangedPixel } from './change.ts'
import { packedChange, unpackedChange } from './packed-change.ts'

const RED = '#d2504f'
const BOX = { left: -2, top: 0, width: 4, height: 3 }

export default async () => {
  await describe('a change on its way', async () => {
    await it('says each colour once, and where it is in runs', async () => {
      const cells: ChangedPixel[] = [
        [1, 0, RED],
        [0, 0, RED],
        [-1, 1, null],
        [-2, 0, RED],
      ]
      expect(packedChange({ cells })).toStrictEqual([
        [RED, 0, -2, -2, 0, 0, 1],
        [null, 1, -1, -1],
      ])
    })

    await it('comes back as it was', async () => {
      const cells: ChangedPixel[] = [
        [-2, 0, RED],
        [-1, 0, RED],
        [1, 2, null],
      ]
      const sent = JSON.parse(JSON.stringify(packedChange({ cells })))
      expect(unpackedChange(sent, BOX)?.cells).toStrictEqual(cells)
    })

    await it('is under a kilobyte for a filled picture of 64x64', async () => {
      const cells = Array.from({ length: 64 * 64 }, (_, at): ChangedPixel => [at % 64, Math.floor(at / 64), RED])
      expect(JSON.stringify(packedChange({ cells })).length < 1024).toBe(true)
    })

    await it('leaves out what is not in the picture', async () => {
      expect(unpackedChange([[RED, 0, -9, -2, 9, 0, 0]], BOX)?.cells).toStrictEqual([[-2, 0, RED]])
      expect(unpackedChange([[RED, 1, -1_000_000_000, 1_000_000_000]], BOX)?.cells.length).toBe(4)
    })

    await it('is nothing when it is no change', async () => {
      const wrong = [
        null,
        {},
        [RED],
        [[RED, 0, 1]],
        [['red', 0, 0, 0]],
        [[7, 0, 0, 0]],
        [[RED, 0, 1, 0]],
        [[RED, 0.5, 0, 0]],
        [[RED, '0', 0, 0]],
        // More pixels than the picture has.
        [[RED, ...Array.from({ length: 4 }, () => [0, -2, 1]).flat()]],
      ]
      expect(wrong.map((packed) => unpackedChange(packed, BOX))).toStrictEqual(wrong.map(() => null))
    })
  })
}
