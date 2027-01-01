/** Houses an assistant builds by name. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, templateCopy } from '../bench.fixture.ts'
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
  const folder = templateCopy('blank-starter')
  if (isBare) {
    const file = `${folder}/maps/${MAP}.json`
    const { floor: _floor, ...map } = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(file)[1]))
    GLib.file_set_contents(file, JSON.stringify(map))
  }
  const bench = await benchAt(folder)
  return {
    async build(...changes: object[]) {
      const { text } = await callTool(bench, 'build', { why: 'a village', changes })
      return text.split('\n')
    },
    undo: (undo: string) => callTool(bench, 'build', { undo }),
    map: (): MapData => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/maps/${MAP}.json`)[1])),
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
            expect(told.find((line) => line.startsWith('Painted'))).toMatch(/: the building at row 1-\d .* is gone\.$/)
            const hasDoor = !['Cave', 'Market stall'].includes(name)
            expect(told.some((line) => /^"Door" at \d,7 went with its building\.$/.test(line))).toBe(hasDoor)
            await t.undo(/Done as (b[0-9]+)/.exec(told[0])?.[1] ?? '')
            expect(placesOf(t.map()).some((one) => one.startsWith('door'))).toBe(hasDoor)
            await t.build({ paint: MAP, shapes: { nothing: at } })
          }
        },
        { timeout: 110_000 },
      )

      await it(
        'takes a window alone from its wall, gives the map its ground back, and keeps the door where a new house comes',
        async () => {
          const t = await openField()
          const spritesAt = (x: number, y: number) =>
            t.map().layers.flatMap(({ sprites = [] }) => sprites.filter((one) => one.x === x && one.y === y))
          const house = { House: 'box row 3-7 column 4-10' }
          const ground = spritesAt(5, 5)
          await t.build({ paint: MAP, shapes: house }, { door: [MAP, 7, 7], room: true })
          const door = JSON.stringify(
            t.map().objectPlacements?.filter(({ tileX, tileY }) => tileX === 7 && tileY === 7),
          )
          const wall = spritesAt(5, 5).length
          await t.build({ paint: MAP, shapes: { nothing: 'row 5 column 5' } })
          expect(spritesAt(5, 5).length).toBe(wall - 1)

          await t.build({ paint: MAP, shapes: { nothing: house.House, 'House, grey wall': house.House } })
          expect(placesOf(t.map())).toContain('door 7,7')
          expect(
            JSON.stringify(t.map().objectPlacements?.filter(({ tileX, tileY }) => tileX === 7 && tileY === 7)),
          ).toBe(door)
          const told = await t.build({ paint: MAP, shapes: { nothing: house.House } })
          expect(placesOf(t.map())).not.toContain('door 7,7')
          // The way out of the room behind it is still there.
          expect(told.some((line) => line.includes(`still leads to ${MAP}, beside 7,7.`))).toBe(true)
          expect(spritesAt(5, 5)).toStrictEqual(ground)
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
