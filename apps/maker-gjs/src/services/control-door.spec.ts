import { describe, expect, it } from '@gjsify/unit'

import { isControlAskedFor } from './control-door.ts'

export default async () => {
  await describe('isControlAskedFor', async () => {
    await it('keeps the door shut unless somebody asks for it', async () => {
      for (const value of [null, '', '0', 'false', 'no']) expect(isControlAskedFor(value)).toBe(false)
      expect(isControlAskedFor('1')).toBe(true)
    })
  })
}
