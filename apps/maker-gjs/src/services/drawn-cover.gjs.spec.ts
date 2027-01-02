import { describe, expect, it } from '@gjsify/unit'
import type { SpriteSetData } from '@pixelrpg/engine'

import { coverOfDrawn } from './drawn-cover.ts'

const sheet = (more: Partial<SpriteSetData> = {}): SpriteSetData => ({
  version: '1.0.0',
  id: 'sheet',
  name: 'Sheet',
  spriteWidth: 16,
  spriteHeight: 16,
  columns: 8,
  rows: 4,
  sprites: [0, 9, 1, 2].map((id) => ({ id, col: id % 8, row: Math.floor(id / 8) })),
  ...more,
})

export default async () => {
  await describe('the picture that stands for what somebody drew', async () => {
    await it('is the last small one', async () => {
      expect(coverOfDrawn('own-drawings', sheet())).toMatchObject({ x: 16, y: 16, width: 16, height: 16 })
    })

    await it('is all of the last large one', async () => {
      const pieces = [
        { col: 0, row: 0, columns: 1, rows: 1 },
        { col: 1, row: 0, columns: 1, rows: 2 },
      ]
      expect(coverOfDrawn('own-pieces-2', sheet({ pieces }))).toStrictEqual({ x: 16, y: 0, width: 16, height: 32 })
    })

    await it('is there for no other sheet, nor for an empty one', async () => {
      expect(coverOfDrawn('forest', sheet())).toBe(undefined)
      expect(coverOfDrawn('own-drawings', sheet({ sprites: [] }))).toBe(undefined)
    })
  })
}
