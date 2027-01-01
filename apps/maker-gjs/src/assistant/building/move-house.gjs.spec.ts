/** Houses an assistant moves with all that is in them. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import { type MapData, withArrivals } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'

const PATIENT = { timeout: 60_000 }
const MAP = 'blank-scene'
const SIX_BY_SIX = 'box row 2-7 column 2-7'

/** Writes into a file of a game before anybody opens it. */
function edit<T>(folder: string, file: string, change: (data: T) => void): void {
  const path = `${folder}/${file}`
  const data: T = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
  change(data)
  GLib.file_set_contents(path, JSON.stringify(data))
}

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
          map(id).zones?.toSorted((a, b) => a.id.localeCompare(b.id)),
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

    await describe('build: what belongs to a house that is moved', async () => {
      const box = (left: number, top: number, right: number, bottom: number) =>
        Array.from({ length: bottom - top + 1 }, (_, i): [number, number, number] => [top + i, left, right])
      const look = (tileX: number, tileY: number) => ({
        ...{ id: `look-${tileX}`, type: 'camera-look-at', target: 'tile', tileX, tileY },
      })
      /** At the end of what happens on a tile of the village. */
      const letLook = (map: MapData, ...looks: object[]) => {
        const first = map.objectPlacements?.find(({ id }) => id === 'p-first-look')
        const list = first?.inline?.components.find(({ type }) => type === 'actions')
        if (list) list.actions = [...(list.actions as object[]), ...looks]
      }
      const looksIn = (value: unknown) =>
        [...JSON.stringify(value).matchAll(/"target":"tile","tileX":(\d+),"tileY":(\d+)/g)].map(
          ([, x, y]) => `${x},${y}`,
        )

      await it(
        'takes its area and the camera along, lets people step aside, and one Undo takes it all back',
        async () => {
          const folder = harvestCopy()
          edit<MapData>(folder, 'maps/village.json', (map) => {
            map.zones = [
              { id: 'oven', name: 'Oven', mood: 'night', cells: box(18, 4, 25, 10) },
              { id: 'square', name: 'Square', cells: box(4, 11, 26, 18) },
            ]
            letLook(map, look(21, 4), look(16, 12))
          })
          const t = await openGame(folder)
          const before = t.all('village', 'bakery')
          const told = await t.build({ move: ['village', 20, 6], to: ['village', 20, 9] })
          const zones = t.map('village').zones ?? []
          expect(zones.find(({ id }) => id === 'oven')?.cells).toStrictEqual(box(18, 7, 25, 13))
          expect(zones.find(({ id }) => id === 'square')?.cells[0]).toStrictEqual([11, 4, 17])
          expect(told.some((line) => line.includes('the area "Oven" of village, row 7-13 column 18-25'))).toBe(true)
          const sign = t.map('village').objectPlacements?.find(({ id }) => id === 'p-first-look')
          expect(looksIn(sign).slice(-2)).toStrictEqual(['21,7', '16,12'])
          expect(told.some((line) => /^The camera of ".*" looks at 21,7 now\.$/.test(line))).toBe(true)
          // The mayor stood at 21,11.
          expect(told.some((line) => line.startsWith('"Mayor" was where Bakery stands now, and is at '))).toBe(true)
          expect(t.at('p-mayor', 'village')).not.toBe('21,11')
          expect(told.some((line) => /^Changed: .*Mayor/.test(line))).toBe(false)
          await t.undo('b1')
          expect(t.all('village', 'bakery')).toBe(before)
        },
        PATIENT,
      )

      for (const { how, call } of [
        { how: 'moved onto it', call: { move: ['village', 14, 9], to: ['village', 18, 9] } },
        {
          how: 'painted over it',
          call: { paint: 'village', shapes: { 'garden:Red house': 'box row 4-9 column 17-22' } },
        },
        { how: 'not there any more', call: { paint: 'village', shapes: { nothing: 'row 6 column 20' } } },
      ]) {
        await it(
          `takes the lights, the area and the door of a house along when another one is ${how}`,
          async () => {
            const folder = harvestCopy()
            edit<MapData>(folder, 'maps/village.json', (map) => {
              map.zones = [{ id: 'oven', name: 'Oven', cells: box(19, 6, 24, 9) }]
              const list = map.objectPlacements?.find(({ id }) => id === 'p-first-look')?.inline?.components
              const steps = list?.find(({ type }) => type === 'actions')
              const target = { type: 'camera-look-at', target: 'placement', targetPlacementId: 'p-window-22-9' }
              if (steps) steps.actions = [...(steps.actions as object[]), { id: 'look-at-it', ...target }]
            })
            const t = await openGame(folder)
            const before = t.all('village', 'bakery')
            const told = await t.build(call)
            const left = t
              .map('village')
              .objectPlacements?.flatMap(({ id }) => (/window-2|bakery/.test(id) ? [id] : []))
            expect(left).toStrictEqual(['p-window-22-9'])
            expect(t.map('village').zones).toBe(undefined)
            expect(told.filter((line) => line.includes('went with Bakery'))).toStrictEqual([
              '"Bakery door" at 23,9 went with Bakery. It led to bakery 5,6.',
              'Light in a window (9) went with Bakery.',
            ])
            expect(told).toContain('"Light in a window" at 22,9 stays: something else in the game needs it.')
            expect(told.some((line) => line.includes('the area "Oven" of village'))).toBe(true)
            expect(told.some((line) => line.includes('at bakery') && line.includes('still leads to village'))).toBe(
              true,
            )
            expect(told.some((line) => /^Gone: .*Light in a window/.test(line))).toBe(false)
            expect(t.at('p-mayor', 'village')).not.toBe(undefined)
            await t.undo('b1')
            expect(t.all('village', 'bakery')).toBe(before)
          },
          PATIENT,
        )
      }

      await it(
        'takes the area to another map, and says which camera stays',
        async () => {
          const folder = harvestCopy()
          edit<MapData>(folder, 'maps/village.json', (map) => {
            map.zones = [{ id: 'oven', name: 'Oven', mood: 'night', cells: box(19, 4, 24, 9) }]
            letLook(map, look(21, 6))
          })
          const t = await openGame(folder)
          const before = t.all('village', 'forest')
          const told = await t.build({ move: ['village', 20, 6], to: ['forest', 8, 8] })
          expect(t.map('village').zones).toBe(undefined)
          expect(t.map('forest').zones?.find(({ id }) => id === 'oven')?.cells).toStrictEqual(box(7, 6, 12, 11))
          expect(told.some((line) => line.includes('still looks at 21,6'))).toBe(true)
          await t.undo('b1')
          expect(t.all('village', 'forest')).toBe(before)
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
