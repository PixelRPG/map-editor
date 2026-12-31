import { describe, expect, it } from '@gjsify/unit'
import { MOST_TRACES, NO_TRACES, steppedOff, type Traces, withTrail } from './traces.ts'

const FLOUR = { spriteSetId: 'floor', spriteId: 1 }
const MUD = { spriteSetId: 'floor', spriteId: 2 }
const at = (tileX: number, mapId = 'room') => ({ mapId, tileX, tileY: 0, towards: 'right' as const })
const walk = (traces: Traces, who: string, ...tiles: number[]) =>
  tiles.reduce((now, tileX) => steppedOff(now, who, at(tileX)), traces)
const tilesOf = ({ lying }: Traces) => lying.map(({ tileX }) => tileX)

export default async () => {
  await describe('what lies on the floors of a run', async () => {
    await it('is left by whoever has it on their shoes, for as many tiles as it lasts', async () => {
      const begun = withTrail(NO_TRACES, 'ana', { picture: FLOUR, left: 2 })
      expect(walk(begun, 'ben', 1, 2).lying).toStrictEqual([])
      const after = walk(begun, 'ana', 1, 2, 3)
      expect(tilesOf(after)).toStrictEqual([1, 2])
      expect(after.shoes).toStrictEqual({})
    })

    await it('is the same object where nothing changes, so nobody looks again', async () => {
      const walked = walk(withTrail(NO_TRACES, 'ana', { picture: FLOUR, left: 1 }), 'ana', 1)
      expect(walk(walked, 'ana', 2, 3)).toBe(walked)
      // Nor is there another floor for new shoes alone.
      expect(withTrail(walked, 'ben', { picture: MUD, left: 3 }).lying).toBe(walked.lying)
    })

    await it('has one picture on a tile, the last one, and the same tile of another map apart', async () => {
      let now = walk(withTrail(NO_TRACES, 'ana', { picture: FLOUR, left: 5 }), 'ana', 1, 2, 1)
      expect(tilesOf(now)).toStrictEqual([2, 1])
      now = walk(withTrail(now, 'ben', { picture: MUD, left: 5 }), 'ben', 2)
      expect(now.lying.map(({ tileX, picture }) => [tileX, picture.spriteId])).toStrictEqual([
        [1, 1],
        [2, 2],
      ])
      expect(steppedOff(now, 'ana', at(1, 'yard')).lying.length).toBe(3)
    })

    await it('loses the oldest where there are too many', async () => {
      const many = Array.from({ length: MOST_TRACES + 3 }, (_, i) => i)
      const now = walk(withTrail(NO_TRACES, 'ana', { picture: FLOUR, left: 1000 }), 'ana', ...many)
      expect(tilesOf(now)).toStrictEqual(many.slice(3))
    })
  })
}
