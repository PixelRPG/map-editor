import { describe, expect, it } from '@gjsify/unit'
import { SpriteSetFormat } from './SpriteSetFormat.ts'

const read = (characterAnimations: unknown[]) =>
  SpriteSetFormat.deserialize(
    JSON.stringify({ version: '1.0.0', id: 's', name: 'S', sprites: [], characterAnimations }),
  ).characterAnimations

export default async () => {
  await describe('the movements of an old sheet', async () => {
    await it('give each picture the time all had together', async () => {
      expect(read([{ id: 'walk-up', frames: [1, 2], durationMs: 120, loop: false }])).toStrictEqual([
        {
          id: 'walk-up',
          loop: false,
          frames: [
            { spriteId: 1, duration: 120 },
            { spriteId: 2, duration: 120 },
          ],
        },
      ])
    })

    await it('stay as they are when they are of today', async () => {
      const now = [{ id: 'idle-up', frames: [{ spriteId: 1, duration: 90, mirrored: true }] }]
      expect(read(now)).toStrictEqual(now)
    })
  })
}
