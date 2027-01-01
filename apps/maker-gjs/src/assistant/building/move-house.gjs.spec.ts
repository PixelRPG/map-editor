/** Houses an assistant moves with all that is in them. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import { type MapData, withArrivals } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'

const PATIENT = { timeout: 60_000 }
const MAP = 'blank-scene'
const SIX_BY_SIX = 'box row 2-7 column 2-7'

async function openGame(folder: string) {
  const bench = await benchAt(folder)
  const read = (file: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/${file}`)[1]))
  const map = (id = MAP): MapData => read(`maps/${id}.json`)
  return {
    map,
    /** All of some maps; what came back may stand elsewhere in the file. */
    all: (...ids: string[]) =>
      JSON.stringify(
        ids.map((id) => [
          map(id).layers.map(({ sprites = [], ...layer }) => [
            layer,
            sprites.map((one) => JSON.stringify(one)).toSorted(),
          ]),
          map(id).objectPlacements?.toSorted((a, b) => a.id.localeCompare(b.id)),
        ]),
      ),
    async build(...changes: object[]) {
      const { text } = await callTool(bench, 'build', { why: 'a village', changes })
      return text.split('\n')
    },
    undo: (undo: string) => callTool(bench, 'build', { undo }),
    /** Where the things of a map are, by their ids. */
    at: (id: string, map_ = MAP) => {
      const one = map(map_).objectPlacements?.find((thing) => thing.id === id)
      return one && `${one.tileX},${one.tileY}`
    },
    /** Every tile a map leads to another one with. */
    ways(id: string): string[] {
      const found: string[] = []
      withArrivals(map(id).objectPlacements, ({ mapId, tileX, tileY }) => {
        found.push(`${mapId} ${tileX},${tileY}`)
        return null
      })
      return found
    },
  }
}

/** The tiles of a map without the ground that was there before, from a corner on. */
const tilesFrom = ({ layers }: MapData, [left, top, columns, rows]: readonly number[], ground: MapData) => {
  const meadow = new Set(
    ground.layers.flatMap(({ sprites = [] }) =>
      sprites.map(({ spriteSetId, spriteId }) => `${spriteSetId}#${spriteId}`),
    ),
  )
  return layers
    .flatMap(({ plane, sprites = [] }) =>
      sprites
        .filter(({ x, y }) => x >= left && y >= top && x < left + columns && y < top + rows)
        .filter(({ spriteSetId, spriteId }) => !meadow.has(`${spriteSetId}#${spriteId}`))
        .map(({ x, y, spriteId }) => `${plane} ${x - left},${y - top} ${spriteId}`),
    )
    .toSorted()
}

export default async () => {
  await on('Gjs', async () => {
    await describe('build: a house that is moved', async () => {
      await it(
        'takes its door and what hangs on it along, and the way back leads before the door again',
        async () => {
          const t = await openGame(templateCopy('blank-starter'))
          const bare = t.map()
          await t.build(
            { paint: MAP, shapes: { House: SIX_BY_SIX } },
            { door: [MAP, 4, 7], room: true },
            { thing: 'Shop sign', talk: 'Bread', at: [MAP, 3, 7] },
          )
          const [room] = t.ways(MAP)[0].split(' ')
          expect(t.ways(room)).toStrictEqual([`${MAP} 4,8`])
          const [before, stood] = [t.all(MAP, room), tilesFrom(t.map(), [2, 2, 6, 6], bare)]

          const told = await t.build({ move: [MAP, 5, 5], to: [MAP, 12, 8] })
          const line = told.find((one) => one.startsWith('House 2,2..7,7 stands at 9,5..14,10 now, with '))
          expect(line?.includes('Shop sign')).toBe(true)
          expect(tilesFrom(t.map(), [9, 5, 6, 6], bare)).toStrictEqual(stood)
          expect(tilesFrom(t.map(), [2, 2, 6, 3], bare)).toStrictEqual([])
          expect(t.ways(room)).toStrictEqual([`${MAP} 11,11`])
          expect(t.ways(MAP).length).toBe(1)
          expect(told.some((one) => one.endsWith(`leads to ${MAP} 11,11 now.`))).toBe(true)
          // Told with the house, and not one by one.
          expect(told.some((one) => /^Changed.*Shop sign/.test(one))).toBe(false)
          expect(told.filter((one) => /gone|new there|covers|only edges/.test(one))).toStrictEqual([])

          await t.undo(/Done as (b[0-9]+)/.exec(told[0])?.[1] ?? '')
          expect(t.all(MAP, room)).toBe(before)
        },
        PATIENT,
      )

      await it(
        'goes one tile on over its own place, and a tree there makes room as a whole',
        async () => {
          const t = await openGame(templateCopy('blank-starter'))
          const bare = t.map()
          await t.build({ paint: MAP, shapes: { House: SIX_BY_SIX } })
          const stood = tilesFrom(t.map(), [2, 2, 6, 6], bare)
          await t.build({ move: [MAP, 2, 7], to: [MAP, 3, 7] })
          expect(tilesFrom(t.map(), [3, 2, 6, 6], bare)).toStrictEqual(stood)
          expect(tilesFrom(t.map(), [2, 2, 1, 6], bare)).toStrictEqual([])
          await t.build({ paint: MAP, shapes: { 'Apple tree': 'dots row 5 column 9' } })
          const told = await t.build({ move: [MAP, 3, 7], to: [MAP, 5, 7] })
          expect(told.some((line) => line.includes('gone: Apple tree 9,5..9,6'))).toBe(true)
          expect(tilesFrom(t.map(), [5, 2, 6, 6], bare)).toStrictEqual(stood)
        },
        PATIENT,
      )

      await it(
        'says which house it covers a part of, and where nothing is to be moved',
        async () => {
          const t = await openGame(templateCopy('blank-starter'))
          await t.build({
            paint: MAP,
            shapes: { House: [SIX_BY_SIX, 'box row 2-7 column 12-17'] },
          })
          const told = await t.build({ move: [MAP, 2, 7], to: [MAP, 8, 9] })
          expect(told).toContain('House 8,4..13,9 covers a part of House 12,2..17,7, and the rest of it still stands.')
          const refused = String(await t.build({ move: [MAP, 1, 1], to: [MAP, 2, 2] }).catch(String))
          expect(refused).toContain(`no house and no tree is at ${MAP} 1,1`)
        },
        PATIENT,
      )

      await it(
        'takes a room with its furniture, and is built, moved and painted around in one call',
        async () => {
          const t = await openGame(templateCopy('blank-starter'))
          const bare = t.map()
          await t.build({ paint: MAP, shapes: { Room: 'box row 1-6 column 1-7' } })
          await t.build({ paint: MAP, shapes: { 'Apple tree': 'dots row 3 column 3' } })
          const stood = tilesFrom(t.map(), [1, 1, 7, 6], bare)
          await t.build({ move: [MAP, 1, 1], to: [MAP, 9, 7] })
          expect(tilesFrom(t.map(), [9, 7, 7, 6], bare)).toStrictEqual(stood)
          const told = await t.build(
            { paint: MAP, shapes: { House: 'box row 1-5 column 1-5' } },
            { move: [MAP, 1, 1], to: [MAP, 11, 1] },
          )
          expect(told.some((line) => /^Built on .*House .*\(11,1 to 15,5\) with its door at 13,5/.test(line))).toBe(
            true,
          )
        },
        PATIENT,
      )
    })

    await describe('build: the houses of the harvest village', async () => {
      await it(
        'moves one that is a picture with its door, also to another map',
        async () => {
          const t = await openGame(harvestCopy())
          const before = t.all('village', 'bakery', 'forest')
          const told = await t.build({ move: ['village', 20, 6], to: ['village', 20, 7] })
          expect(told.some((line) => /^Bakery 19,4\.\..* stands at 19,5\.\./.test(line))).toBe(true)
          expect(t.at('p-bakery-door', 'village')).toBe('23,10')
          expect(t.ways('bakery').some((way) => way === 'village 23,11')).toBe(true)
          await t.undo('b1')
          expect(t.all('village', 'bakery', 'forest')).toBe(before)

          const away = await t.build({ move: ['village', 20, 6], to: ['forest', 8, 8] })
          expect(away.some((line) => /^Bakery 19,4\.\..* stands on forest at 7,6\.\./.test(line))).toBe(true)
          expect([t.at('p-bakery-door', 'village'), t.at('p-bakery-door', 'forest')]).toStrictEqual([
            undefined,
            '11,11',
          ])
          expect(t.ways('bakery').some((way) => way.startsWith('forest '))).toBe(true)
        },
        PATIENT,
      )

      await it(
        'takes the way of a gate and of cellar steps along with them, and says where it led',
        async () => {
          const t = await openGame(harvestCopy())
          for (const { tile, thing, words } of [
            {
              tile: 'row 12 column 28',
              thing: 'p-to-forest',
              words: 'at 29,13 went with Gate. It led to forest 5,26.',
            },
            {
              tile: 'row 8 column 25',
              thing: 'p-cellar-way-down',
              words: 'at 25,9 went with Cellar steps going down. It led to bakery-cellar 7,3.',
            },
          ]) {
            const stood = t.at(thing, 'village')
            const told = await t.build({ paint: 'village', shapes: { nothing: tile } })
            expect([thing, t.at(thing, 'village')]).toStrictEqual([thing, undefined])
            expect(told.filter((line) => line.includes(words)).length).toBe(1)
            await t.undo(/Done as (b[0-9]+)/.exec(told[0])?.[1] ?? '')
            expect(t.at(thing, 'village')).toBe(stood)
          }
          await t.build({ move: ['village', 25, 8], to: ['village', 26, 8] })
          expect(t.at('p-cellar-way-down', 'village')).toBe('26,9')
        },
        PATIENT,
      )
    })
  })
}
