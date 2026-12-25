import { describe, expect, it } from '@gjsify/unit'

import { naturalSize } from './natural-size.ts'

export default async () => {
  await describe('the size a picture asks for', async () => {
    await it('is its own for pixel art', async () => {
      expect(naturalSize(16, 32)).toStrictEqual({ width: 16, height: 32 })
      expect(naturalSize(64, 64)).toStrictEqual({ width: 64, height: 64 })
    })

    await it('is a small one of the same shape for a drawing', async () => {
      expect(naturalSize(1080, 1440)).toStrictEqual({ width: 48, height: 64 })
    })

    await it('stays a card for a picture that is a line', async () => {
      expect(naturalSize(3000, 300)).toStrictEqual({ width: 64, height: 32 })
      expect(naturalSize(300, 3000)).toStrictEqual({ width: 32, height: 64 })
    })
  })
}
