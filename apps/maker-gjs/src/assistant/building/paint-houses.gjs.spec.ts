/** Houses an assistant builds by name. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'

const PATIENT = { timeout: 60_000 }
const MAP = 'blank-scene'

/** What stands on a map and where, a door by what it is. */
const placesOf = ({ objectPlacements = [] }: MapData): string[] =>
  objectPlacements.map(({ inline, id, tileX, tileY }) => {
    const isDoor = inline?.components.some(({ type }) => type === 'teleport')
    return `${isDoor ? 'door' : id} ${tileX},${tileY}`
  })

/** `isBare`: its map does not say which ground lies under everything, as those of older games. */
async function openField(isBare = false) {
  return openMap(templateCopy('blank-starter'), isBare)
}

async function openMap(folder: string, isBare = false, id = MAP) {
  if (isBare) {
    const file = `${folder}/maps/${id}.json`
    const { floor: _floor, ...map } = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(file)[1]))
    GLib.file_set_contents(file, JSON.stringify(map))
  }
  const bench = await benchAt(folder)
  return {
    async build(...changes: object[]) {
      const { text } = await callTool(bench, 'build', { why: 'a village', changes })
      return text.split('\n')
    },
    tryOut: async (change: object) =>
      (await callTool(bench, 'build', { why: 'a village', changes: [change], only_try: true })).text.split('\n'),
    undo: (undo: string) => callTool(bench, 'build', { undo }),
    map: (): MapData => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/maps/${id}.json`)[1])),
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('build: houses by name', async () => {
      await it(
        'builds one as big as its box with a door in it, tells it as a house, and moves the start before the door',
        async () => {
          const t = await openField()
          const before = t.map()
          const house = { paint: MAP, shapes: { House: 'box row 3-7 column 4-10' } }
          const told = await t.build(house)
          expect(told).toContain(
            `Built on ${MAP}: House row 3-7 column 4-10 (4,3 to 10,7) with its door at 7,7. One walks behind the upper row of House.`,
          )
          expect(told).toContain('The start was where House stands now, and is at 7,8.')
          expect(told.some((line) => line.includes(`{"door":["${MAP}",7,7],"room":true}`))).toBe(true)
          // Its walls and roofs are no news of their own.
          expect(told.filter((line) => /wall|roof/.test(line.replace('# wall', '')))).toStrictEqual([])
          expect(placesOf(t.map())).toContain('door 7,7')
          expect(placesOf(t.map())).toContain('start 7,8')
          expect(await t.build(house).catch(String)).toContain('It is like that already.')
          await t.undo('b1')
          expect([placesOf(t.map()), t.map().layers]).toStrictEqual([placesOf(before), before.layers])
        },
        PATIENT,
      )

      await it(
        'takes a box for each, the smallest for a dot, and leads a door on in the same call',
        async () => {
          const t = await openField()
          const told = await t.build(
            {
              paint: MAP,
              shapes: { 'Gable house': ['dots row 8 column 14', 'box row 8-9 column 1-2', 'box row 1-4 column 1-4'] },
            },
            { door: [MAP, 15, 12], room: true },
          )
          const places = placesOf(t.map()).filter((one) => one.startsWith('door'))
          expect(places.sort()).toStrictEqual(['door 15,12', 'door 2,12', 'door 2,5'])
          expect(told).toContain('Gable house at 1,8 is 4x5 and not 2x2: that is the nearest size it has.')
          expect(told.some((line) => line.startsWith('2 doors lead nowhere yet'))).toBe(true)
        },
        PATIENT,
      )

      await it(
        'takes letters too, and a tree in its walls goes as a whole',
        async () => {
          const t = await openField()
          await t.build({ paint: MAP, shapes: { 'Apple tree': 'dots row 9 column 15' } })
          const rows = ['hhhhh', 'hhhhh', 'hhhhh', 'hhhhh']
          const told = await t.build({
            paint: MAP,
            letters: { h: 'house' },
            block: { at: 'row 9 column 13', rows },
          })
          expect(told.some((line) => line.includes('gone: Apple tree 15,9..15,10'))).toBe(true)
          expect(told.some((line) => line.includes('House row 9-12 column 13-17'))).toBe(true)
        },
        PATIENT,
      )

      await it(
        'builds a castle with its door, and a market stall that has none',
        async () => {
          const t = await openField()
          const told = await t.build({
            paint: MAP,
            shapes: { Castle: 'box row 1-7 column 1-9', 'Market stall': 'box row 9-11 column 11-15' },
          })
          expect(told).toContain(
            `Built on ${MAP}: Castle row 1-7 column 1-9 (1,1 to 9,7) with its door at 5,7; Market stall row 9-11 column 11-15 (11,9 to 15,11). One walks behind the upper row of Castle, Market stall.`,
          )
          // The places of the walls are no news of their own here either.
          expect(
            told.filter((line) => /wall|stall/.test(line.replace('# wall', '')) && !/^Built/.test(line)),
          ).toStrictEqual([])
          expect(placesOf(t.map()).filter((one) => one.startsWith('door'))).toStrictEqual(['door 5,7'])
        },
        PATIENT,
      )

      await it(
        'builds a room with a door that leads out, and a cave with a gap',
        async () => {
          const t = await openField()
          const told = await t.build({
            paint: MAP,
            shapes: { Room: 'box row 1-6 column 1-7', Cave: 'box row 8-13 column 1-5' },
          })
          expect(told).toContain(
            `Built on ${MAP}: Room row 1-6 column 1-7 (1,1 to 7,6) with its door at 4,6; Cave row 8-13 column 1-5 (1,8 to 5,13) with its way in at 3,13.`,
          )
          expect(told).toContain(`The way out of Room leads nowhere yet: {"door":["${MAP}",4,6],"to":["<map>",0,0]}.`)
          expect(told.some((line) => line.includes('makes a room behind it'))).toBe(false)
          expect(placesOf(t.map()).filter((one) => one.startsWith('door'))).toStrictEqual(['door 4,6'])
        },
        PATIENT,
      )

      await it(
        'paints one in the colours somebody names, over the one before too, and says which there are',
        async () => {
          const t = await openField()
          const shapes = (name: string) => ({ paint: MAP, shapes: { [name]: 'box row 3-7 column 4-10' } })
          await t.build(shapes('House'))
          const plain = JSON.stringify(t.map().layers)
          const told = await t.build(shapes('House, blue roof, grey walls'))
          expect(told.some((line) => line.includes('House row 3-7 column 4-10'))).toBe(true)
          const blue = JSON.stringify(t.map().layers)
          expect(blue).not.toBe(plain)
          // The first colours are the plain one.
          await t.build(shapes('House with an orange roof and sand walls'))
          expect(JSON.stringify(t.map().layers)).toBe(plain)
          expect(placesOf(t.map()).filter((one) => one.startsWith('door'))).toStrictEqual(['door 7,7'])
          expect(String(await t.build(shapes('House, pink roof')).catch(String))).toContain(
            'House has no pink roof, as "House, brown roof". It has wall in sand, grey, light blue or brown; roof in orange, sand, light blue or brown',
          )
        },
        PATIENT,
      )

      await it(
        'takes a building away in one call, with its door and what stands in it, and leaves the ground',
        async () => {
          const t = await openField()
          const before = [t.map().layers, placesOf(t.map()).filter((one) => !one.startsWith('start'))]
          const now = () => [
            t.map().layers.slice(0, (before[0] as unknown[]).length),
            placesOf(t.map()).filter((one) => !one.startsWith('start')),
          ]
          const box = 'box row 1-7 column 1-7'
          for (const name of ['House, blue roof', 'Gable house', 'Castle', 'Room', 'Cave', 'Market stall']) {
            const at = name === 'Market stall' ? 'box row 1-3 column 1-7' : box
            await t.build({ paint: MAP, shapes: { [name]: at } })
            const told = await t.build({ paint: MAP, shapes: { nothing: at } })
            expect([name, now()]).toStrictEqual([name, before])
            const gone = `: gone: ${name.replace('blue', 'light blue')} 1,1..${name === 'Gable house' ? 6 : 7},${name === 'Market stall' ? 3 : 7}; Grass lies there now.`
            expect(told.find((line) => line.startsWith('Painted'))).toContain(gone)
            const hasDoor = !['Cave', 'Market stall'].includes(name)
            expect(told.some((line) => /^"Door" at \d,7 went with its building\.$/.test(line))).toBe(hasDoor)
            const again = (await t.undo(/Done as (b[0-9]+)/.exec(told[0])?.[1] ?? '')).text
            expect(again.split('\n').find((line) => line.startsWith('Painted'))).toMatch(/: new there: [A-Z][^;]*\.$/)
            expect(placesOf(t.map()).some((one) => one.startsWith('door'))).toBe(hasDoor)
            await t.build({ paint: MAP, shapes: { nothing: at } })
          }
        },
        { timeout: 110_000 },
      )

      await it(
        'takes the whole house from any tile of it, tells where its door led, and keeps the door where a new house comes',
        async () => {
          const t = await openField()
          const ground = t.map().layers[0].sprites
          const house = { House: 'box row 3-7 column 4-10' }
          const doorAt = () => t.map().objectPlacements?.filter(({ tileX, tileY }) => tileX === 7 && tileY === 7)
          await t.build({ paint: MAP, shapes: house }, { door: [MAP, 7, 7], room: true })
          await t.build({ change: 'Door', at: [MAP, 7, 7], talk: 'The bell rings.' })
          const door = doorAt()
          await t.build({ paint: MAP, shapes: { nothing: house.House, 'House, grey wall': house.House } })
          expect(doorAt()).toStrictEqual(door)
          // A ridge, a roof, a window and the wall beside the door.
          for (const tile of ['row 3 column 4', 'row 4 column 6', 'row 6 column 5', 'row 7 column 8']) {
            const told = await t.build({ paint: MAP, shapes: { nothing: tile } })
            expect([tile, doorAt(), t.map().layers[0].sprites]).toStrictEqual([tile, [], ground])
            expect(told.some((line) => line.includes('gone: House, grey wall 4,3..10,7'))).toBe(true)
            expect(
              told.some((line) =>
                /^"Door" at 7,7 went with its building\. It led to \S+ \d+,\d+\. It said: 0 "The bell rings\."\.$/.test(
                  line,
                ),
              ),
            ).toBe(true)
            // The way out of the room behind it is still there.
            expect(told.some((line) => line.includes(`still leads to ${MAP}, beside 7,7.`))).toBe(true)
            await t.undo(/Done as (b[0-9]+)/.exec(told[0])?.[1] ?? '')
            expect(doorAt()).toStrictEqual(door)
          }
        },
        PATIENT,
      )

      await it(
        'leaves the house beside it, a fir in front of it, and takes walls nobody built as a house tile by tile',
        async () => {
          const t = await openField()
          const two = { 'House, blue roof': 'box row 1-5 column 1-5', House: 'box row 1-5 column 6-10' }
          await t.build({ paint: MAP, shapes: { House: two.House } })
          const alone = t.map().layers
          // Its top lies over the foot of the house, and it stands below the marks.
          const fir = { paint: MAP, shapes: { 'Apple tree': 'dots row 5 column 2' } }
          await t.build({ paint: MAP, shapes: { 'House, blue roof': two['House, blue roof'] } }, fir)
          const told = await t.build({ paint: MAP, shapes: { nothing: two['House, blue roof'] } })
          expect(told.some((line) => line.includes('gone: House, light blue roof 1,1..5,5;'))).toBe(true)
          expect(placesOf(t.map()).filter((one) => one.startsWith('door'))).toStrictEqual(['door 8,5'])
          const isFir = ({ x = 0, y = 0 }) => x === 2 && (y === 5 || y === 6)
          const tiles = (layers = alone) =>
            layers
              .flatMap(({ sprites = [], id }) => sprites.map((one) => ({ id, one })))
              .map(({ id, one }) => `${id} ${one.y},${one.x} ${one.spriteId}`)
              .toSorted()
          const more = tiles(t.map().layers).filter((one) => !tiles().includes(one))
          expect(more.length).toBe(2)
          expect(tiles().filter((one) => !tiles(t.map().layers).includes(one))).toStrictEqual([])
          expect(t.map().layers.flatMap(({ sprites = [] }) => sprites.filter(isFir)).length).toBe(4)

          // The ridge of one before it lies over its foot.
          await t.build({ paint: MAP, shapes: { 'House, brown roof': 'box row 5-9 column 7-9' } })
          const behind = await t.build({ paint: MAP, shapes: { nothing: two.House } })
          expect(behind.find((line) => line.startsWith('Painted'))).toContain(
            'gone: House 6,1..10,5; Grass lies there now; still standing on it or above it: House, brown roof 7,5..9,9',
          )

          // Three pieces of a wall are no house.
          const wall = { paint: MAP, shapes: { 'roguelike#873': 'box row 12-13 column 2-4' } }
          await t.build(wall)
          const before = tiles(t.map().layers)
          await t.build({ paint: MAP, shapes: { nothing: 'row 12 column 3' } })
          expect(before.filter((one) => !tiles(t.map().layers).includes(one)).length).toBe(1)
        },
        PATIENT,
      )

      await it(
        'leaves no wall on a map that does not name its ground',
        async () => {
          const t = await openField(true)
          const ground = t.map().layers[0].sprites
          const box = 'box row 3-7 column 4-10'
          await t.build({ paint: MAP, shapes: { House: box } })
          await t.build({ paint: MAP, shapes: { nothing: box } })
          const inOrder = (sprites = ground) => sprites?.map(({ x, y, spriteId }) => `${y},${x} ${spriteId}`).toSorted()
          expect(inOrder(t.map().layers[0].sprites)).toStrictEqual(inOrder())
        },
        PATIENT,
      )

      await it(
        'says which house a new one covers a part of, also when it is only tried, and nothing of one it only hides',
        async () => {
          const t = await openField()
          await t.build({ paint: MAP, shapes: { House: 'box row 2-7 column 2-8' } })
          // Its ridge lies over the foot of the other, and its walls begin below.
          const before = await t.build({ paint: MAP, shapes: { House: 'box row 7-11 column 3-5' } })
          expect(before.find((line) => line.includes('covers'))).toBe(undefined)
          await t.undo('b2')
          const over = { paint: MAP, shapes: { 'House, grey wall': 'box row 5-9 column 6-11' } }
          const words = 'House 6,5..11,9 covers a part of House 2,2..8,7, and the rest of it still stands.'
          const tried = await t.tryOut(over)
          expect(tried).toContain(words)
          const told = await t.build(over)
          expect(told).toContain(words)
          expect(told.some((line) => line.includes('gone: House'))).toBe(false)
          await t.undo(/Done as (b[0-9]+)/.exec(told[0])?.[1] ?? '')
          // All of it makes room, and nothing is left.
          const all = await t.build({ paint: MAP, shapes: { 'House, blue roof': 'box row 2-8 column 1-9' } })
          expect(all.find((line) => line.includes('covers'))).toBe(undefined)
          expect(all.some((line) => line.includes('gone: House 2,2..8,7'))).toBe(true)
        },
        PATIENT,
      )

      await it(
        'takes the door of a house that is one picture along, whatever takes the house, and no door beside it',
        async () => {
          const t = await openMap(harvestCopy(), false, 'village')
          const doors = () => t.map().objectPlacements?.flatMap(({ id }) => (/door|cellar-way/.test(id) ? [id] : []))
          const all = doors()
          const others = all?.filter((id) => id !== 'p-bakery-door')
          const words = 'at 23,9 went with Bakery. It led to bakery 5,6.'
          for (const shapes of [
            { nothing: 'row 6 column 20' },
            { nothing: 'box row 4-9 column 19-24' },
            { Bush: 'dots row 9 column 20' },
            { 'garden:Red house': 'box row 4-9 column 17-22' },
          ]) {
            const told = await t.build({ paint: 'village', shapes })
            expect([shapes, doors()]).toStrictEqual([shapes, others])
            expect(told.some((line) => line.includes(words))).toBe(true)
            await t.undo(/Done as (b[0-9]+)/.exec(told[0])?.[1] ?? '')
            expect(doors()).toStrictEqual(all)
          }
          // The one that comes in its place has its own door there.
          const everything = t.map().objectPlacements
          await t.build({ paint: 'village', shapes: { nothing: 'row 6 column 20', Bakery: 'dots row 4 column 19' } })
          expect(t.map().objectPlacements).toStrictEqual(everything)
          // Another one in the very same place only looks different: its windows are where they were.
          const other = { nothing: 'row 6 column 20', 'garden:Red house': 'box row 4-9 column 19-24' }
          await t.build({ paint: 'village', shapes: other })
          expect(t.map().objectPlacements?.filter(({ id }) => id.startsWith('p-window-2')).length).toBe(10)
        },
        PATIENT,
      )

      await it('is among the names one hears', async () => {
        const t = await openField()
        const told = await t.build({ paint: MAP }).catch(String)
        expect(String(told)).toContain(
          'buildings as big as their box: House, Gable house, Castle, Market stall, Room, Cave',
        )
      })
    })
  })
}
