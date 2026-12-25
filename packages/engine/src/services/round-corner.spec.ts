import { describe, expect, it } from '@gjsify/unit'
import { type FootBox, type Heading, wayRoundCorner } from './round-corner.ts'

const TILE = 16
type Wall = [left: number, top: number, right: number, bottom: number]

/** The feet of a hero, `aside` pixels from the middle of tile (0, 0), standing at its edge that way. */
function feet({ x, y }: Heading, aside: number, halfX = 6, halfY = 4): FootBox {
  const middle = TILE / 2
  return {
    x: middle + (x ? x * (middle - halfX) : aside),
    y: middle + (y ? y * (middle - halfY) : aside),
    halfX,
    halfY,
  }
}

const among =
  (walls: Wall[]) =>
  ({ x, y, halfX, halfY }: FootBox): boolean =>
    !walls.some(
      ([left, top, right, bottom]) => x - halfX < right && x + halfX > left && y - halfY < bottom && y + halfY > top,
    )

const tile = (x: number, y: number): Wall => [x * TILE, y * TILE, (x + 1) * TILE, (y + 1) * TILE]
const DOWN = { x: 0, y: 1 }

export default async () => {
  await describe('the way round a corner', async () => {
    await it('leads as far aside as the feet need, whichever way they are held', async () => {
      const ways: [Heading, Wall[]][] = [
        [DOWN, [tile(-1, 1), tile(1, 1)]],
        [{ x: 0, y: -1 }, [tile(-1, -1), tile(1, -1)]],
        [{ x: 1, y: 0 }, [tile(1, -1), tile(1, 1)]],
        [{ x: -1, y: 0 }, [tile(-1, -1), tile(-1, 1)]],
      ]
      for (const [heading, walls] of ways) {
        // A hero drawn small has small feet; the widest are 12 pixels.
        for (const halfX of [6, 3]) {
          const room = TILE / 2 - (heading.x ? 4 : halfX)
          for (let aside = -7.5; aside <= 7.5; aside += 0.5) {
            const way = wayRoundCorner(feet(heading, aside, halfX), heading, among(walls))
            const needed = Math.max(0, Math.abs(aside) - room)
            const where = [heading, halfX, aside]
            expect([...where, way]).toStrictEqual([...where, needed ? -Math.sign(aside) * needed : 0])
          }
        }
      }
    })

    await it('leaves who stands with the middle at the wall', async () => {
      for (const aside of [8.5, 9, 12, 16]) {
        expect(wayRoundCorner(feet(DOWN, aside), DOWN, among([tile(1, 1)]))).toBe(0)
      }
    })

    await it('leads nowhere the feet have no room', async () => {
      // A gap of ten pixels, a niche two pixels deep, and a wall where one would have to go.
      const narrow: Wall[] = [tile(-1, 1), [10, TILE, 32, 32]]
      const shallow: Wall[] = [tile(-1, 1), [0, TILE + 2, 32, 32]]
      const beside: Wall[] = [tile(-1, 1), [11, 0, 32, TILE]]
      for (const walls of [narrow, shallow, beside]) {
        for (const aside of [-5, -3]) expect(wayRoundCorner(feet(DOWN, aside), DOWN, among(walls))).toBe(0)
      }
    })

    await it('says nothing where nothing is in the way', async () => {
      expect(wayRoundCorner(feet(DOWN, 5), DOWN, among([]))).toBe(0)
    })
  })
}
