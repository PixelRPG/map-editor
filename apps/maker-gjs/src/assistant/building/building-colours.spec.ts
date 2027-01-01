import { describe, expect, it } from '@gjsify/unit'
import { buildingStamp, nameInColours } from '@pixelrpg/engine'

import { colourWords, inColours } from './building-colours.ts'

const building = (name: string, parts: Readonly<Record<string, readonly string[]>>) => {
  const all = Object.entries(parts).map(([part, names], p) => ({
    ...{ id: part.toLowerCase(), name: part },
    colours: names.map((one, i) => ({ name: one, tile: p * 10 + i })),
  }))
  const colours = all.map(({ id, colours: some }) => ({ id, tiles: some.map(({ tile }) => [tile]) }))
  const plan = { id: name, tiles: [all.map(({ colours: [first] }) => [first.tile])], colours }
  return { name, parts: all, stamp: buildingStamp({ plan, spriteSetId: 'town' }) }
}
const HOUSE = building('House', { Wall: ['Sand', 'Grey'], Roof: ['Orange', 'Light blue', 'Dark brown', 'Light brown'] })
const CAVE = building('Cave', { Wall: ['Sand', 'Grey'], Rocks: ['Brown', 'Brown with grass', 'Grey with grass'] })
const ALL = [
  HOUSE,
  CAVE,
  building('Gable house', { Roof: ['Red', 'Green'] }),
  building('Stall', { Cloth: ['Red', 'Green'] }),
]

const read = (text: string) => {
  const found = inColours(ALL, text, 'here')
  return found && [found.name, ...(found.stamp.building.colours ?? [])]
}
const why = (text: string): string => {
  try {
    return `taken ${read(text)}`
  } catch (error) {
    return (error as Error).message
  }
}

export default async () => {
  await describe('a building in other colours', async () => {
    await it('is the same again by the name it is told with', async () => {
      const all = ALL.flatMap((one) => {
        const [first = { colours: [] }, second = { colours: [0] }] = one.parts
        return [...first.colours.keys()].flatMap((a) =>
          [...second.colours.keys()].map((b) => ({ ...one, plan: one.stamp.building.plan, colours: [a, b] })),
        )
      })
      for (const { colours, ...one } of all) {
        const text = nameInColours(one, colours)
        const isPlain = !text.includes(',')
        expect(isPlain ? text : read(text)).toStrictEqual(
          isPlain ? one.name : [one.name, ...colours.slice(0, one.parts.length)],
        )
      }
    })

    await it('is found by every way somebody says it', async () => {
      for (const text of [
        'House, blue roof, grey walls',
        'house with a light blue roof and grey wall',
        'House (roof light blue, wall gray)',
        'grey wall blue roof house',
        'House: roof: blue; wall: grey',
      ]) {
        expect(read(text)).toStrictEqual(['House', 1, 1])
      }
      expect(read('House, blue roof')).toStrictEqual(['House', 0, 1])
      expect(read('Gable house, green roof')).toStrictEqual(['Gable house', 1])
      expect(read('Green stall')).toStrictEqual(['Stall', 1])
    })

    await it('takes a colour of several words as one', async () => {
      expect(read('Cave, brown with grass rocks and grey wall')).toStrictEqual(['Cave', 1, 1])
      expect(read('Cave with rocks brown with grass')).toStrictEqual(['Cave', 0, 1])
      expect(read('Cave, brown rocks')).toStrictEqual(['Cave', 0, 0])
    })

    await it('shows the tiles of that colour', async () => {
      const cells = inColours(ALL, 'House, blue roof', 'here')?.stamp.piece.layers[0].cells
      expect(cells?.flat().map(({ spriteId }) => spriteId)).toStrictEqual([0, 11])
    })

    await it('is refused with the colours there are', async () => {
      expect(why('House, pink roof')).toBe(
        'here: House has no pink roof, as "House, light brown roof". It has wall in sand or grey; roof in orange, light blue, dark brown or light brown',
      )
      // Two of them are brown.
      expect(why('House, brown roof')).toContain('House has no brown roof')
      expect(why('grey House')).toContain('say what of House is grey')
      expect(why('House with a roof')).toContain('say which colour the roof of House gets')
    })

    await it('is none where the words are of something else', async () => {
      expect([read('House plant'), read('Lighthouse, grey'), read('Tree')]).toStrictEqual([
        undefined,
        undefined,
        undefined,
      ])
    })

    await it('tells only parts that can look different', async () => {
      expect(colourWords(building('Hut', { Wall: ['Red'], Roof: ['Red', 'Blue'] }).parts)).toBe('roof in red or blue')
    })
  })
}
