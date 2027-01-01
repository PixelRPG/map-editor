import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

import { SpriteSetFormat } from '../format/SpriteSetFormat.ts'
import type { SpriteSetData } from '../types/index.ts'
import { buildingStamp } from './building.ts'
import { HOUSE } from './building.test-data.ts'
import {
  buildingsIn,
  isSheetBuilding,
  pictureOfBuilding,
  tilesBesidePictures,
  planOf,
  type SheetBuilding,
  unreadBuildingsOf,
} from './sheet-building.ts'

const sheetOf = (path: string) => JSON.parse(readFileSync(`../../games/${path}.json`, 'utf8')) as SpriteSetData
const GARDEN = sheetOf('harvest/spritesets/garden')
const STARTER = sheetOf('blank-starter/spritesets/roguelike')

const { colours: _colours, ...PLAIN } = HOUSE
const HUT: SheetBuilding = { ...PLAIN, name: 'Hut' }
const ROOF = { id: 'roof', name: 'Roof', names: ['Red', 'Blue'], tiles: [[10], [11]] }

/** A sheet with tiles that only have a number. */
const withTiles = (ids: readonly number[]) => ({ sprites: ids.map((id) => ({ id, col: id, row: 0 })) })

export default async () => {
  await describe('a building of a sheet', async () => {
    await it('is read from the games that come with the app', async () => {
      expect(buildingsIn(STARTER).map(({ id }) => id)).toStrictEqual([
        'house',
        'house-gable',
        'castle',
        'stall',
        'room',
        'cave',
      ])
      expect(buildingsIn(GARDEN).map(({ name }) => name)).toStrictEqual(['Red house'])
      expect([STARTER, GARDEN].flatMap(unreadBuildingsOf)).toStrictEqual([])
    })

    await it('is none with something in it that nobody could build, and every one of these costs only itself', async () => {
      const [row] = HUT.tiles[0]
      const broken: Record<string, unknown> = {
        nothing: null,
        'a word': 'house',
        'no name': { ...HUT, name: '' },
        'no id': { ...HUT, id: undefined },
        'no drawing': { ...HUT, tiles: [] },
        'an empty drawing': { ...HUT, tiles: [[]] },
        'rows of two lengths': { ...HUT, tiles: [[row, [...row, 1]]] },
        'layers of two sizes': { ...HUT, tiles: [...HUT.tiles, [row]] },
        'half a tile': { ...HUT, tiles: [[[0.5]]] },
        'a drawing as large as a map': { ...HUT, tiles: [[Array(65).fill(1)]] },
        'a column it has not': { ...HUT, columns: [0, 99] },
        'a column twice': { ...HUT, columns: [0, 0] },
        'no column': { ...HUT, columns: [] },
        'a row it has not that repeats': { ...HUT, taller: [99] },
        'all of it above the hero': { ...HUT, above: HUT.tiles[0].length },
        'a door beside it': { ...HUT, door: { x: 99, y: 0 } },
        'a door where the smallest has no column': { ...HUT, columns: [0], door: { x: 1, y: 3 } },
        'an inside without a door': { ...HUT, inside: 'door', door: undefined },
        'an inside of another kind': { ...HUT, inside: 'cellar' },
        'windows without a tile': { ...HUT, windows: { tiles: [], rows: [1] } },
        'a colour without a name': { ...HUT, colours: [{ ...ROOF, names: ['Red'] }] },
        'colours of two lengths': { ...HUT, colours: [{ ...ROOF, tiles: [[10], [11, 12]] }] },
      }
      expect(isSheetBuilding(HUT)).toBe(true)
      expect(Object.keys(broken).filter((why) => isSheetBuilding(broken[why]))).toStrictEqual([])

      const buildings = [broken['a word'], HUT, broken['an empty drawing']] as SheetBuilding[]
      const sheet = { ...GARDEN, buildings }
      expect(buildingsIn(sheet)).toStrictEqual([HUT])
      expect(unreadBuildingsOf(sheet)).toStrictEqual([
        { index: 0, name: '' },
        { index: 2, name: 'Hut' },
      ])
      // The file keeps them, and the rest of the sheet opens.
      const again = SpriteSetFormat.open(SpriteSetFormat.serialize(sheet))
      expect(again.buildings).toStrictEqual(buildings)
      expect(again.sprites.length).toBe(GARDEN.sprites.length)
    })

    await it('is not there where the list is none', async () => {
      const sheet = { ...GARDEN, buildings: { house: HUT } as unknown as SheetBuilding[] }
      expect([buildingsIn(sheet), unreadBuildingsOf(sheet)]).toStrictEqual([[], [{ index: 0, name: '' }]])
      expect([buildingsIn({}), unreadBuildingsOf({ ...GARDEN, buildings: undefined })]).toStrictEqual([[], []])
    })

    await it('needs every tile it is drawn with, and only loses a colour that lacks one', async () => {
      const painted = { ...HUT, colours: [ROOF] }
      const needed = [...new Set([...HUT.tiles.flat(2), ...(HUT.windows?.tiles ?? [])])].filter((tile) => tile >= 0)
      const tiles = (ids: readonly number[]) => planOf(painted, withTiles(ids))?.parts.map(({ colours }) => colours)
      const both = [
        { name: 'Red', tile: 10 },
        { name: 'Blue', tile: 11 },
      ]
      expect(tiles(needed)).toStrictEqual([both])
      expect(tiles(needed.slice(1))).toBe(undefined)
      const far = { ...painted, colours: [{ ...ROOF, tiles: [[10], [999]] }] }
      expect(planOf(far, withTiles(needed))?.parts[0].colours).toStrictEqual([both[0]])
      expect(planOf(far, withTiles(needed))?.plan.colours).toStrictEqual([{ id: 'roof', tiles: [[10]] }])
    })

    await it('is the same as the picture of its smallest size, and as no other', async () => {
      const [house] = buildingsIn(GARDEN)
      expect(pictureOfBuilding(GARDEN, house)).toStrictEqual({ col: 0, row: 10, columns: 6, rows: 6, above: 1 })
      const moved = { ...GARDEN, pieces: [{ col: 1, row: 10, columns: 6, rows: 6 }] }
      expect(pictureOfBuilding(moved, house)).toBe(null)
      expect(buildingsIn(STARTER).map((building) => pictureOfBuilding(STARTER, building))).toStrictEqual(
        Array(6).fill(null),
      )
    })
  })

  await describe('a building that is a picture too', async () => {
    const hut = {
      ...{ id: 'hut', name: 'Hut', tiles: [[[0, 1]]] },
      windows: { tiles: [4], rows: [0] },
      colours: [
        {
          id: 'wall',
          name: 'Wall',
          names: ['Red', 'Blue'],
          tiles: [
            [0, 1],
            [5, 6],
          ],
        },
      ],
    }
    const sheet = { columns: 4, pieces: [{ col: 0, row: 0, columns: 2, rows: 1 }], buildings: [hut] }

    await it('stays one with windows, and knows its other tiles', async () => {
      expect(pictureOfBuilding(sheet, hut)).toBe(sheet.pieces[0])
      expect([...tilesBesidePictures(sheet)]).toStrictEqual([
        [4, null],
        [5, 0],
        [6, 1],
      ])
      expect(tilesBesidePictures({ ...sheet, pieces: [] }).size).toBe(0)
    })
  })

  await describe('the red house of the harvest', async () => {
    const [house] = buildingsIn(GARDEN)
    const roofOf = (columns: number) => {
      const stamp = buildingStamp({ plan: house, spriteSetId: 's' }, { columns, rows: 9 })
      const [ground, above] = stamp.piece.layers.map(({ cells }) => cells.map((stack) => stack[0]?.spriteId ?? '.'))
      const row = (cells: readonly unknown[], y: number) => cells.slice(y * stamp.columns, (y + 1) * stamp.columns)
      return { size: [stamp.columns, stamp.rows], ridge: row(above, 0), eaves: row(ground, 2), door: row(ground, 4) }
    }

    await it('gets wider by two, with its door once and always as tall', async () => {
      expect([6, 7, 8, 10].map((columns) => roofOf(columns).size)).toStrictEqual([
        [6, 6],
        [6, 6],
        [8, 6],
        [10, 6],
      ])
      for (const columns of [6, 8, 10]) {
        const { ridge, door } = roofOf(columns)
        expect([ridge[0], ridge.at(-1)]).toStrictEqual([240, 245])
        expect(door.filter((tile) => tile === 340)).toStrictEqual([340])
      }
      expect(roofOf(10).ridge).toStrictEqual([240, 241, 242, 242, 242, 242, 242, 243, 244, 245])
    })
  })
}
