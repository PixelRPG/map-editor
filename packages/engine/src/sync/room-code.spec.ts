import { describe, expect, it } from '@gjsify/unit'

import { generateRoomId } from './room-code.ts'

export default async () => {
  await describe('generateRoomId', async () => {
    await it('returns an 8-character id from the unambiguous alphabet', async () => {
      const id = generateRoomId()
      expect(id).toHaveLength(8)
      expect(id).toMatch(/^[abcdefghijkmnpqrstuvwxyz23456789]{8}$/)
    })

    await it('returns distinct ids on consecutive calls (collision unlikely at 1.1e12)', async () => {
      const ids = new Set<string>()
      for (let i = 0; i < 50; i++) ids.add(generateRoomId())
      expect(ids.size).toBe(50)
    })
  })
}
