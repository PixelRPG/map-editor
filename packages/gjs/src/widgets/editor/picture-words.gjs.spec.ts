/** What a child types finds the picture on the starter's own sheet, in both languages. */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'

import { cellsCalled, type PictureSetData } from './picture-picker.model.ts'
import {
  firstWord,
  picturesToLookFor,
  pictureWords,
  searchWords,
  sharedWords,
  SORTS,
  tagsWritten,
  wordLists,
  wordOfTile,
} from './picture-words.ts'
import { SHIPPED_PICTURE_NAMES } from './shipped-picture-names.ts'
import { SHIPPED_TERRAIN_NAMES } from './terrain-label.ts'

type Finds = Readonly<Record<string, readonly [col: number, row: number]>>

const ENGLISH: Finds = {
  chair: [21, 4],
  table: [19, 6],
  bed: [15, 1],
  lamp: [51, 17],
  torch: [17, 7],
  barrel: [22, 0],
  pot: [31, 3],
  apple: [23, 9],
  fish: [51, 13],
  potion: [54, 12],
  clock: [26, 8],
  mirror: [23, 7],
  cart: [49, 18],
  tent: [46, 10],
  grave: [51, 9],
  skull: [49, 9],
  beds: [15, 1],
  books: [46, 15],
  'blue flower': [28, 9],
  'apple tree': [23, 11],
  castle: [24, 15],
  'brown roof': [34, 23],
  'fruit stall': [17, 6],
  'golden key': [38, 4],
  lantern: [52, 17],
  curtains: [45, 3],
}

const GERMAN: Finds = {
  Stuhl: [21, 4],
  Tisch: [19, 6],
  Bett: [15, 1],
  Lampe: [51, 17],
  Kerze: [19, 7],
  Schrank: [28, 3],
  Regal: [43, 13],
  Buch: [46, 15],
  Kiste: [32, 10],
  Fass: [22, 0],
  Topf: [31, 3],
  Apfel: [23, 9],
  Fleisch: [54, 15],
  Fisch: [51, 13],
  Ei: [50, 9],
  Flasche: [54, 12],
  Axt: [53, 21],
  Schild: [19, 0],
  Schlüssel: [38, 4],
  Münze: [45, 10],
  Fenster: [40, 0],
  Tür: [32, 0],
  Treppe: [13, 17],
  Leiter: [39, 8],
  Brücke: [53, 12],
  Stühle: [21, 4],
  Schränke: [28, 3],
  Bücher: [46, 15],
  Fässer: [22, 0],
  Türen: [32, 0],
  Apfelbaum: [23, 11],
  Burgmauer: [24, 15],
  'braunes Dach': [34, 23],
  Obststand: [17, 6],
  Nachttisch: [25, 5],
  Fliegenpilz: [48, 5],
  Küchenregal: [30, 0],
  Vorhängen: [45, 3],
  Zelt: [46, 10],
  Torbogen: [17, 16],
}

/** Nobody drew these, and nothing else may come up for them. */
const NOT_THERE = ['bread', 'sword', 'shovel', 'pickaxe', 'boots', 'heart']
const NICHT_DA = ['Brot', 'Käse', 'Schwert', 'Hammer', 'Helm', 'Krone', 'Ring', 'Brunnen', 'Drache']

/** The suites run in the folder of their package. */
const read = (path: string) => new TextDecoder().decode(readFileSync(path))
const sheet: PictureSetData = JSON.parse(read('../../games/blank-starter/spritesets/roguelike.json'))
const german = new Map(
  [...read('../translations/de.po').matchAll(/^msgid "(.+)"\nmsgstr "(.+)"$/gm)].map(([, said, translated]) => [
    said,
    translated,
  ]),
)
const germanWords = (text: string) =>
  SHIPPED_PICTURE_NAMES.has(text)
    ? (german.get(text) ?? '')
    : text
        .split('-')
        .map((part) => german.get(pictureWords(part)) ?? '')
        .join(' ')

/** Every sheet to paint with that somebody can bring into a game. */
const packs: (PictureSetData & { terrains: { name: string }[] })[] = JSON.parse(read('../../games/starter-packs.json'))
  .packs.filter(({ figure }: { figure?: true }) => !figure)
  .map(({ spriteSet }: { spriteSet: string }) => JSON.parse(read(`../../games/${spriteSet}`)))

const tags = new Set(sheet.sprites.flatMap((sprite) => sprite.tags ?? []))

export default async () => {
  await describe('the pictures of the starter', async () => {
    await it('puts its words together once, not for every tag and letter', async () => {
      const lists = wordLists()
      pictureWords('gem-red')
      picturesToLookFor(new Set(['tree']))
      expect(wordLists() === lists).toBe(true)
    })

    const languages = [
      { finds: ENGLISH, not: NOT_THERE, wordsOf: searchWords },
      { finds: GERMAN, not: NICHT_DA, wordsOf: germanWords },
    ]
    for (const { finds, not, wordsOf } of languages) {
      for (const [typed, [col, row]] of Object.entries(finds)) {
        await it(`are found by "${typed}"`, async () => {
          expect(cellsCalled(sheet, typed, wordsOf).has(row * sheet.columns + col)).toBe(true)
        })
      }
      await it(`are not found by "${not.join('", "')}"`, async () => {
        expect(not.filter((typed) => cellsCalled(sheet, typed, wordsOf).size > 0)).toStrictEqual([])
      })
    }

    await it('are only the doors for "Tür", nothing turquoise', async () => {
      const found = cellsCalled(sheet, 'Tür', germanWords)
      const called = sheet.sprites.filter(({ row, col }) => found.has(row * sheet.columns + col))
      expect(called.every((sprite) => sprite.tags?.includes('door'))).toBe(true)
    })

    await it('have words for every tag, in English and in German', async () => {
      const all = packs.flatMap(({ sprites }) => sprites.flatMap((sprite) => sprite.tags ?? []))
      expect(all.length).toBeGreaterThan(tags.size)
      const parts = [...new Set(all.flatMap((tag) => tag.split('-')))].filter((part) => !SORTS.includes(part))
      expect(parts.filter((part) => !pictureWords(part))).toStrictEqual([])
      expect(parts.filter((part) => !germanWords(part))).toStrictEqual([])
    })

    await it('have a name each where they are several tiles large, in English and in German', async () => {
      const names = (sheet.pieces ?? []).map(({ col, row, columns, rows }) => {
        const inIt = sheet.sprites.filter(
          (one) => one.col >= col && one.col < col + columns && one.row >= row && one.row < row + rows,
        )
        return [...new Set(inIt.map(({ name }) => name))].join(' and ')
      })
      expect(names.filter((name) => !SHIPPED_PICTURE_NAMES.has(name))).toStrictEqual([])
      expect(new Set(names).size).toBe(names.length)
    })

    await it('have no name that is on no picture, on two, or without German', async () => {
      const inPiecesOf = ({ pieces = [] }: PictureSetData) =>
        new Set(
          pieces.flatMap(({ col, row, columns, rows }) =>
            Array.from({ length: columns * rows }, (_cell, i) =>
              [col + (i % columns), row + Math.floor(i / columns)].join(),
            ),
          ),
        )
      const inPieces = inPiecesOf(sheet)
      const names = [...SHIPPED_PICTURE_NAMES]
      const single = names.map(
        (name) => sheet.sprites.filter((one) => one.name === name && !inPieces.has([one.col, one.row].join())).length,
      )
      // One of several tiles may be on another sheet that comes with the app, as the house of the harvest.
      const large = new Set(
        packs.flatMap((pack) => {
          const cells = inPiecesOf(pack)
          return pack.sprites.flatMap((one) => (cells.has([one.col, one.row].join()) ? one.name : []))
        }),
      )
      expect(names.filter((name, i) => !large.has(name) && single[i] !== 1)).toStrictEqual([])
      expect(names.filter((name) => !german.get(name))).toStrictEqual([])
      expect(new Set(names.map((name) => german.get(name))).size).toBe(names.length)
    })

    await it('are asked for by one of them alone', async () => {
      const apple = cellsCalled(sheet, 'Apfelbaum', germanWords)
      expect([...apple]).toStrictEqual([10, 11].map((row) => row * sheet.columns + 23))
    })

    await it('lie beside ground brushes with a German name', async () => {
      const names = packs.flatMap(({ terrains = [] }) => terrains.map(({ name }) => name))
      expect(names).toContain('Cobbles')
      expect(names.filter((name) => !SHIPPED_TERRAIN_NAMES.includes(name) || !german.get(name))).toStrictEqual([])
    })

    await it('give only a few examples when nothing was found', async () => {
      const examples = picturesToLookFor(tags)
      expect(examples.length).toBe(18)
      expect(examples[0]).toBe('Tree')
    })

    await it('name the words of somebody first, and none that only sorts', async () => {
      expect(picturesToLookFor(new Set(['tree', 'nature', 'Castle']))).toStrictEqual(['Castle', 'Tree'])
    })

    await it('show what all the tiles share', async () => {
      expect(sharedWords([['tree', 'nature', 'Castle'], ['tree']])).toStrictEqual(['Tree'])
      expect(sharedWords([['flower-red']])).toStrictEqual(['Flowers red'])
      expect(sharedWords([['tree'], []])).toStrictEqual([])
      expect(sharedWords([])).toStrictEqual([])
    })

    await it('have one that is said for a tile', async () => {
      expect(firstWord(['terrain', 'water'])).toBe('Water')
      expect(firstWord(['terrain'])).toBe(null)
      expect(firstWord()).toBe(null)
    })

    await it('are said for a tile of a sheet too, before the name that came with it', async () => {
      expect(wordOfTile({ name: 'Pond 3', tags: ['terrain', 'water'] })).toBe('Water')
      expect(wordOfTile({ name: 'Pond 3', tags: ['terrain'] })).toBe('Pond 3')
      expect(wordOfTile({ name: '' })).toBe(null)
    })

    await it('that are more than one tile large lie on the sheet, and share no tile', async () => {
      const taken = (sheet.pieces ?? []).flatMap(({ col, row, columns, rows }) =>
        Array.from({ length: columns * rows }, (_cell, i) =>
          [col + (i % columns), row + Math.floor(i / columns)].join(),
        ),
      )
      const cells = new Set(sheet.sprites.map(({ col, row }) => [col, row].join()))
      expect(taken.length).toBeGreaterThan(100)
      expect(new Set(taken).size).toBe(taken.length)
      expect(taken.filter((one) => !cells.has(one))).toStrictEqual([])
    })

    await it('may be tagged like something every object has', async () => {
      expect(pictureWords('constructor')).toBe('')
      expect(sharedWords([['constructor', 'toString', 'red-valueOf']])).toStrictEqual([
        'constructor',
        'toString',
        'red-valueOf',
      ])
    })

    await it('are written with commas, and what was not on show stays', async () => {
      expect(tagsWritten(['tree', 'nature'], ['Tree'], 'Tree, old  castle,,')).toStrictEqual([
        'tree',
        'nature',
        'old castle',
      ])
      expect(tagsWritten(['tree', 'nature', 'Boat'], ['Tree'], '')).toStrictEqual(['nature', 'Boat'])
      expect(tagsWritten(['flower-red'], ['Flowers red'], 'flowers red')).toStrictEqual(['flower-red'])
      expect(tagsWritten(['Castle'], ['Castle'], 'castle, Castle')).toStrictEqual(['Castle'])
    })

    await it('take the tag of the list for a word of it, so every form finds the tile', async () => {
      expect(tagsWritten([], [], 'tree, RED')).toStrictEqual(['tree', 'red'])
    })
  })
}
