import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import type { LayerPlane, MapData, SpriteSetData } from '@pixelrpg/engine'

import { mendOldBridges, oldBridges } from './old-bridges.ts'

type Sprite = SpriteSetData['sprites'][number]

const read = () =>
  JSON.parse(
    new TextDecoder().decode(readFileSync('../../games/blank-starter/spritesets/roguelike.json')),
  ) as SpriteSetData
const STARTER = read()
const PIER = 737
const DOOR = 37
const ARCH = 986

/** The sheet as it came before: walls, but for the arches. */
function sheetBefore(): SpriteSetData {
  const sheet = read()
  for (const sprite of sheet.sprites) {
    if (!sprite.tileProperties?.carries) continue
    delete sprite.tileProperties
    if (!(sprite.id >= ARCH && sprite.id <= 1009 && sprite.tags?.includes('arch'))) sprite.solid = true
  }
  return sheet
}

const mapWith = (spriteId: number, plane: LayerPlane = 'ground') =>
  ({
    id: 'm',
    layers: [{ id: 'l', plane, sprites: [{ x: 0, y: 0, spriteSetId: 's', spriteId }] }],
  }) as unknown as MapData

function game(sheet: SpriteSetData, map: MapData, isCopy = true) {
  const starterOf = () => (isCopy ? STARTER : null)
  const set = { data: sheet, path: 's.json' }
  const sets = new Map([['s', set]])
  const store = {
    resource: { spriteSets: sets },
    mapDatas: () => [map],
    sheets: {
      changeTiles(_id: string, ids: readonly number[], change: (def: Sprite) => void) {
        const before = structuredClone(set.data)
        const next = structuredClone(set.data)
        for (const sprite of next.sprites) if (ids.includes(sprite.id)) change(sprite)
        set.data = next
        return {
          left: () => JSON.stringify(set.data),
          undo() {
            set.data = before
          },
        }
      },
    },
  } as unknown as Parameters<typeof mendOldBridges>[0]
  return {
    set,
    found: () => oldBridges(sets, [map], starterOf),
    mend: () => mendOldBridges(store, starterOf),
  }
}

export default async () => {
  await describe('bridges of a game older than them', async () => {
    await it('are found and become what the starter has today, and Undo takes that back', async () => {
      const { set, found, mend } = game(sheetBefore(), mapWith(PIER))
      const before = structuredClone(set.data)
      expect(found()[0].tileIds).toStrictEqual(
        STARTER.sprites.filter(({ tileProperties }) => tileProperties?.carries).map(({ id }) => id),
      )
      const offer = mend()
      expect(set.data).toStrictEqual(STARTER)
      expect(found()).toStrictEqual([])
      expect(mend()).toBeNull()
      offer?.undo()
      expect(set.data).toStrictEqual(before)
    })

    await it('are left alone where somebody changed them', async () => {
      const sheet = sheetBefore()
      const [door, arch] = [DOOR, ARCH].map((wanted) => sheet.sprites.find(({ id }) => id === wanted) as Sprite)
      door.solid = false
      arch.solid = true
      const { set, found, mend } = game(sheet, mapWith(PIER))
      expect(found()[0].tileIds.some((id) => id === DOOR || id === ARCH)).toBe(false)
      mend()
      const now = set.data.sprites.filter(({ id }) => id === DOOR || id === ARCH)
      expect(now).toStrictEqual([door, arch])
    })

    await it('are none in the new sheet, with a bridge of their own, in another picture, or on no map', async () => {
      expect(game(read(), mapWith(PIER)).found()).toStrictEqual([])
      const own = sheetBefore()
      own.sprites[0].tileProperties = { carries: true }
      expect(game(own, mapWith(PIER)).found()).toStrictEqual([])
      expect(game(sheetBefore(), mapWith(PIER), false).found()).toStrictEqual([])
      expect(game(sheetBefore(), mapWith(PIER, 'overlay')).found()).toStrictEqual([])
      // Through an arch one could walk before.
      for (const other of [ARCH, 5]) expect(game(sheetBefore(), mapWith(other)).found()).toStrictEqual([])
    })
  })
}
