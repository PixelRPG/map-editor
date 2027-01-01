/** Two people who make a building in the same moment, with real stores, files and a session. */

import { describe, expect, it, on } from '@gjsify/unit'
import { pictureOf } from '@pixelrpg/drawing'
import { buildingsIn, type SheetBuilding } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { buildingOfPicture } from './growing-picture.ts'
import { putPiece } from './piece-on-sheet.ts'
import type { Person } from './random-game.test-data.ts'
import { Two } from './two-people.test-data.ts'

const SIZE = { columns: 2, rows: 1, above: 0 }
const cells = (...ids: number[]) => ids.map((id) => ({ id }))

const make = ({ store }: Person, sheet: string, building: SheetBuilding) =>
  store.sheets.mutateSpriteSetData(sheet, (draft) => {
    draft.buildings = [...(draft.buildings ?? []), building]
  })
const buildings = ({ store }: Person, sheet: string) => {
  const data = store.resource?.spriteSets.get(sheet)?.data
  return data ? buildingsIn(data) : []
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a building each, made in the same moment', async () => {
      for (const [first, then] of [
        ['host', 'guest'],
        ['guest', 'host'],
      ] as const) {
        /** Both make theirs before they hear of the other, and `first` is heard first. */
        const bothMake = async (ofHost: SheetBuilding, ofGuest: SheetBuilding) => {
          const two = await Two.meet()
          const sheet = await two.sheet()
          await two.quiet()
          two.hold('host')
          two.hold('guest')
          make(two.host, sheet, ofHost)
          make(two.guest, sheet, ofGuest)
          await two.hear(first)
          await two.hear(then)
          await until(() => buildings(two.host, sheet).length > 0 && buildings(two.guest, sheet).length > 0)
          await two.quiet()
          return [two.host, two.guest].map((one) => buildings(one, sheet))
        }

        await it(`of two pictures: both have both, the ${first} heard first`, async () => {
          const [hut, mill] = [
            buildingOfPicture('Hut', SIZE, { wider: [0] }, cells(0, 1)),
            buildingOfPicture('Mill', SIZE, { wider: [1] }, cells(2, 3)),
          ]
          const [host, guest] = await bothMake(hut, mill)
          expect(host.map(({ name }) => name).sort()).toStrictEqual(['Hut', 'Mill'])
          expect(guest).toStrictEqual(host)
        })

        await it(`of the same picture: both have the same one, the ${first} heard first`, async () => {
          const [hut, mill] = [
            buildingOfPicture('Hut', SIZE, { wider: [0] }, cells(0, 1)),
            buildingOfPicture('Mill', SIZE, { wider: [1] }, cells(0, 1)),
          ]
          const [host, guest] = await bothMake(hut, mill)
          expect(host.length).toBe(1)
          expect([hut, mill].some(({ name }) => name === host[0].name)).toBe(true)
          expect(guest).toStrictEqual(host)
        })
      }

      await it('takes the place of one with the id of its picture that is another building', async () => {
        const two = await Two.meet()
        const spriteSetId = await two.sheet()
        make(two.host, spriteSetId, buildingOfPicture('Old', { ...SIZE, columns: 1 }, { wider: [0] }, cells(0)))
        const hut = buildingOfPicture('Hut', SIZE, { wider: [0] }, cells(0, 1))
        await putPiece(two.host.store, null, {
          ...{ spriteSetId, across: 2, piece: { col: 0, row: 0, columns: 2, rows: 1 }, building: hut },
          sprites: [0, 1].map((id) => ({ id, col: id, row: 0 })),
          picture: pictureOf({ rows: Array.from({ length: 16 }, () => 'r'.repeat(32)), colours: { r: '#d2504f' } }),
        })
        expect(buildings(two.host, spriteSetId)).toStrictEqual([hut])
      })
    })
  })
}
