import { describe, expect, it } from '@gjsify/unit'
import { actorSpawnPosition, actorTile, footOffsetY } from './actor-tile.ts'

const TW = 16
const TH = 16

export default async () => {
  await describe('actor tile', async () => {
    await it('puts a 32 px hero on the row of its feet, not of its centre', async () => {
      const off = footOffsetY(32)
      expect(off).toBe(12)
      // centre in row 60, feet in row 61
      expect(actorTile(68 * TW + 8, 60 * TH + 8, off, TW, TH).tileY).toBe(61)
    })

    await it('lands the feet on the spawn tile and reads it back', async () => {
      const off = footOffsetY(32)
      const at = actorSpawnPosition(68, 60, off, TW, TH)
      const tile = actorTile(at.x, at.y, off, TW, TH)
      expect(tile.tileX).toBe(68)
      expect(tile.tileY).toBe(60)
    })

    await it('does not drift when saved at rest and respawned, again and again', async () => {
      const off = footOffsetY(32)
      let tile = { tileX: 72, tileY: 60 }
      for (let round = 0; round < 5; round++) {
        const at = actorSpawnPosition(tile.tileX, tile.tileY, off, TW, TH)
        tile = actorTile(at.x, at.y, off, TW, TH)
      }
      expect(tile.tileX).toBe(72)
      expect(tile.tileY).toBe(60)
    })
  })
}
