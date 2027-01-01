/** Which part of a drawn house is which, and what it looks like in other colours. */

import { describe, expect, it } from '@gjsify/unit'

import { rampsOf } from './colour-ramps.ts'
import { changesOfLook, housePartsOf, looksForHouse, LOOKS_ON_OFFER, onlyPart } from './house-parts.ts'
import { hut } from './huts.test-data.ts'
import { colourAt, type Picture } from './picture.ts'
import { recoloured } from './recolour.ts'

const TILE = { width: 16, height: 16 }
const [ROOF, WALL, DOOR] = ['#c84a3e', '#e8cfa0', '#805232']
/** A hut in these colours instead. */
const painted = (picture: Picture, colours: Record<string, string>) =>
  recoloured(picture, new Map(Object.entries(colours)))

export default async () => {
  await describe('the parts of a drawn house', async () => {
    await it('are found in huts of every size, with windows and planks', async () => {
      for (const [columns, rows, door] of [
        [3, 3, 1],
        [3, 2, 1],
        [5, 4, 2],
        [7, 5, 3],
      ]) {
        for (const hasPlanks of [false, true]) {
          const parts = housePartsOf(hut({ columns, rows, door, windows: rows > 2 ? [0] : [], hasPlanks }), TILE, {
            x: door,
            y: rows - 1,
          })
          expect([parts.roof, parts.wall?.[0], parts.door]).toStrictEqual([[ROOF], WALL, [DOOR]])
        }
      }
    })

    await it('have no roof where it is drawn in the colour of the wall', async () => {
      const plain = painted(hut({ columns: 5, rows: 4, door: 2 }), { [ROOF]: WALL })
      expect(Object.keys(housePartsOf(plain, TILE, { x: 2, y: 3 }))).toStrictEqual(['wall', 'door'])
    })

    await it('take their shadows with them', async () => {
      const house = hut({ columns: 5, rows: 4, door: 2 })
      const rows = Array.from({ length: 6 }, (_, y) => y + 4)
      for (const y of rows) house.data.set([150, 40, 40, 255], (y * house.width + 30) * 4)
      expect(housePartsOf(house, TILE, { x: 2, y: 3 }).roof).toStrictEqual([ROOF, '#962828'])
    })
  })

  await describe('the looks for a drawn house', async () => {
    const house = hut({ columns: 5, rows: 4, door: 2, windows: [1] })
    const parts = housePartsOf(house, TILE, { x: 2, y: 3 })
    const ramps = rampsOf(new Map())

    await it('are more than are on offer, and each changes what it names and keeps the window', async () => {
      const looks = looksForHouse(parts)
      expect(looks.length).toBeGreaterThan(LOOKS_ON_OFFER)
      const seen = looks.map((look) => {
        const now = recoloured(house, changesOfLook(parts, look, ramps))
        expect(colourAt(now, 22, 30)).toBe(colourAt(house, 22, 30))
        return [colourAt(now, 40, 10) !== ROOF, colourAt(now, 60, 30) !== WALL, colourAt(now, 40, 58) !== DOOR]
      })
      expect(seen).toStrictEqual(looks.map(({ roof, wall, door }) => [!!roof, !!wall, !!door]))
    })

    await it('never give a part what it has, nor the roof what the wall has', async () => {
      const blue = { roof: ['#3366cc'], wall: ['#66aa44'] }
      const looks = looksForHouse(blue)
      expect(looks.filter(({ roof, wall, door }) => roof === 'blue' || wall === 'blue' || door)).toStrictEqual([])
      expect(looks.filter(({ roof, wall }) => roof === 'green' && !wall)).toStrictEqual([])
      expect(looks.length).toBeGreaterThan(0)
      expect(looksForHouse({})).toStrictEqual([])
    })

    await it('may have a colour of somebody’s own, as it is', async () => {
      const now = recoloured(house, changesOfLook(parts, { door: '#123456' }, ramps))
      expect([colourAt(now, 40, 58), colourAt(now, 40, 10)]).toStrictEqual(['#123456', ROOF])
      const only = onlyPart(house, parts.door ?? [])
      expect([only.data[(58 * 80 + 40) * 4 + 3], only.data[(10 * 80 + 40) * 4 + 3]]).toStrictEqual([255, 64])
    })
  })
}
