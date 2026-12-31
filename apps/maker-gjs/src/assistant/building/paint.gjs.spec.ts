/** Maps a model paints, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 120_000 }

const mapIn = (folder: string, id: string): MapData =>
  JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/maps/${id}.json`)[1]))
const paint = (bench: Workbench, change: object, more: object = {}) =>
  callTool(bench, 'build', { why: 'a map', changes: [change], ...more })
const look = async (bench: Workbench, map: string, area?: string) =>
  (await callTool(bench, 'look_at_place', { map, ...(area && { area }) })).text

const CLEARING = {
  paint: 'forest',
  shapes: {
    nothing: 'box row 2-12 column 8-16',
    'Forest grass': 'box row 2-12 column 8-16',
    'Forest path': 'line row 14 column 10 to row 8 column 10',
    Pond: ['oval row 8-11 column 13-16'],
    House: 'dots row 2 column 8',
  },
}

/** The rows of an answer with their numbers, and what its letters stand for. */
function shownIn(text: string): { rows: string[]; letters: Record<string, string> } {
  const lines = text.split('\n')
  const first = lines.findIndex((line) => /^\s*-?\d+\| /.test(line))
  const end = lines.findIndex((line, i) => i > first && !/^\s*-?\d+\| /.test(line))
  const signs = lines[end].replace(/\.$/, '').split(' · ')
  const letters = signs.filter((one) => /^[a-z] /.test(one)).map((one) => [one[0], one.slice(2)])
  return { rows: lines.slice(first - 1, end), letters: Object.fromEntries(letters) }
}

/** What lies on each tile of a map, whatever the order in the file. */
const tilesOf = ({ layers }: MapData) =>
  layers
    .flatMap(({ id, sprites = [] }) =>
      sprites.map((one) => `${id} ${one.x},${one.y} ${one.spriteSetId}#${one.spriteId}`),
    )
    .sort()

export default async () => {
  await on('Gjs', async () => {
    await describe('build: paint a map', async () => {
      await it(
        'changes the lines of what it painted, and no other line of the files',
        async () => {
          const folder = harvestCopy()
          const names = ['maps/forest.json', 'maps/village.json', 'game-project.json']
          const read = (name: string) =>
            new TextDecoder().decode(GLib.file_get_contents(`${folder}/${name}`)[1]).split('\n')
          const before = names.map(read)
          const bench = await benchAt(folder)
          expect((await paint(bench, CLEARING)).isRefused).toBe(false)
          const [forest, ...others] = names.map(read)
          const known = new Set(before[0])
          const added = forest.filter((line) => !known.has(line))
          expect(added.length > 0 && added.length < 400).toBe(true)
          expect(added.filter((line) => !/^ {8}\{ "x": \d+, "y": \d+, .*\},?$/.test(line))).toStrictEqual([])
          expect(others).toStrictEqual(before.slice(1))
        },
        PATIENT,
      )

      await it(
        'takes what look_at_place shows of every map, and changes nothing',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          for (const { id } of bench.store.mapDatas()) {
            const { rows, letters } = shownIn(await look(bench, id))
            for (const change of [
              { paint: id, letters, block: rows },
              { paint: id, block: rows.join('\n') },
            ]) {
              const { text, isRefused } = await paint(bench, change)
              expect(isRefused ? '' : text).toBe('')
              expect(`${id}: ${text}`).toContain(`${id}: It is like that already.`)
            }
          }
        },
        PATIENT,
      )

      await it(
        'changes the tiles whose letters were changed and joins the edges beside them',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = mapIn(folder, 'garden')
          const { rows } = shownIn(await look(bench, 'garden', 'row 8-14 column 6-20'))
          // Two letters of the meadow become a pond, in the text a model was shown.
          const i = rows.findIndex((row) => row.includes('gggg'))
          rows[i] = rows[i].replace('gggg', 'gzzg')
          const { text, isRefused } = await paint(bench, { paint: 'garden', letters: { z: 'Pond' }, block: rows })
          expect(isRefused ? text : '').toBe('')
          expect(text).toContain('Pond on 2 tiles, row ')
          const now = new Set(tilesOf(mapIn(folder, 'garden')))
          expect(tilesOf(before).filter((one) => !now.has(one)).length <= 2 * 9).toBe(true)
          await callTool(bench, 'build', { undo: 'b1' })
          expect(tilesOf(mapIn(folder, 'garden'))).toStrictEqual(tilesOf(before))
        },
        PATIENT,
      )

      await it(
        'makes a clearing with a path, a pond and a house, and takes all of it back',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = mapIn(folder, 'forest')
          const { text } = await paint(bench, CLEARING)
          expect(text).toContain('Forest path on 6 tiles, row 8-13 column 10 (10,8 to 10,13), instead of Forest grass')
          expect(text).toContain('House 8,2..13,7')
          expect(text).toContain('One walks behind House (the upper row)')
          expect(text).toContain('"Mushroom ring" at forest 12,5 is in a wall now.')
          const after = mapIn(folder, 'forest')
          const on = (x: number, y: number) =>
            after.layers.flatMap(({ plane, sprites = [] }) =>
              sprites.flatMap((one) =>
                one.x === x && one.y === y ? [`${plane} ${one.spriteSetId}#${one.spriteId}`] : [],
              ),
            )
          // The roof is above the hero, the wall at their height, and of the lamp not even the foot is left.
          expect(on(8, 2)).toContain('overlay garden#240')
          expect(on(8, 3)).toContain('hero garden#264')
          expect(on(10, 13).some((one) => one.includes('village#'))).toBe(false)
          expect((await callTool(bench, 'play', { map: 'forest', at: [10, 14], do: ['walk 10,8'] })).text).toContain(
            'Now: forest 10,8',
          )
          expect((await callTool(bench, 'build', { undo: 'b1' })).isRefused).toBe(false)
          expect(tilesOf(mapIn(folder, 'forest'))).toStrictEqual(tilesOf(before))
        },
        PATIENT,
      )

      await it(
        'takes nothing back where somebody painted since',
        async () => {
          const bench = await benchAt(harvestCopy())
          await paint(bench, { paint: 'village', shapes: { Path: 'row 20 column 4-8' } })
          await paint(bench, { paint: 'village', shapes: { Pond: 'row 20 column 8' } })
          const { text, isRefused } = await callTool(bench, 'build', { undo: 'b1' })
          expect(isRefused).toBe(true)
          expect(text).toContain('of village')
          expect((await callTool(bench, 'build', { undo: 'b2' })).isRefused).toBe(false)
          expect((await callTool(bench, 'build', { undo: 'b1' })).isRefused).toBe(false)
        },
        PATIENT,
      )

      await it(
        'gives a map the sheet and the layer it needs, and takes them away again',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = mapIn(folder, 'inn')
          const { text } = await paint(bench, {
            paint: 'inn',
            shapes: { 'garden:Sunflower': 'row 3 column 7' },
          })
          expect(text).toContain('the map got a layer above the hero for it')
          expect(text).toContain('the map draws from garden now as well')
          const after = mapIn(folder, 'inn')
          expect(after.layers.map(({ plane }) => plane)).toContain('overlay')
          expect(after.spriteSets?.some(({ id }) => id === 'garden')).toBe(true)
          await callTool(bench, 'build', { undo: 'b1' })
          const { layers, spriteSets } = mapIn(folder, 'inn')
          expect(layers.map(({ id }) => id)).toStrictEqual(before.layers.map(({ id }) => id))
          expect(spriteSets).toStrictEqual(before.spriteSets)
        },
        PATIENT,
      )

      await it(
        'leaves what stands above a ground, and says so',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { text } = await paint(
            bench,
            { paint: 'village', shapes: { Path: 'row 0-3 column 0-3' } },
            { only_try: true },
          )
          expect(text).toContain('still standing on it or above it: ')
          expect(text).toContain('Only tried')
        },
        PATIENT,
      )

      await it(
        'lays what one sees the ground through beside the ground, so the eraser leaves the ground there',
        async () => {
          const folder = harvestCopy()
          const change = { paint: 'village', shapes: { 'forest:Small mushrooms': 'row 22 column 5' } }
          expect((await paint(await benchAt(folder), change)).isRefused).toBe(false)
          const at = mapIn(folder, 'village').layers.flatMap(({ plane, sprites = [] }) =>
            sprites.filter(({ x, y }) => x === 5 && y === 22).map(({ spriteSetId }) => `${plane} ${spriteSetId}`),
          )
          expect(at).toStrictEqual(['ground garden', 'hero forest'])
          const again = await paint(await benchAt(folder), change)
          expect(again.text).toContain('Nothing')
        },
        PATIENT,
      )

      await it(
        'keeps the wall behind what hangs on it or stands in it, and takes only that away again',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const room = { map: 'Cellar', size: '10x8', ground: 'village:Cellar floor' }
          const wall = { paint: 'Cellar', shapes: { 'village:Cellar wall': 'row 1-2 column 1-8' } }
          const things = {
            paint: 'Cellar',
            shapes: {
              'village:Cellar steps going up': 'dots row 1 column 5',
              'kitchen:Shelf with jars': 'dots row 1 column 1',
            },
          }
          const built = await callTool(bench, 'build', { why: 'a cellar', changes: [room, wall, things] })
          expect(built.isRefused ? built.text : '').toBe('')
          const at = (x: number, y: number) =>
            mapIn(folder, 'cellar').layers.flatMap(({ sprites = [] }) =>
              sprites.filter((one) => one.x === x && one.y === y).map((one) => `${one.spriteSetId}#${one.spriteId}`),
            )
          expect(at(1, 2)).toStrictEqual(['village#394', 'village#362', 'kitchen#28'])
          expect([at(5, 1), at(5, 2)]).toStrictEqual([
            ['village#394', 'village#330', 'village#326'],
            ['village#394', 'village#362', 'village#358'],
          ])
          const seen = tilesOf(mapIn(folder, 'cellar'))
          expect((await paint(bench, things)).text).toContain('It is like that already')
          // Another picture takes the place of the shelf and not of the wall.
          await paint(bench, { paint: 'Cellar', shapes: { 'kitchen:Window': 'dots row 1 column 1' } })
          expect(at(1, 2)).toStrictEqual(['village#394', 'village#362', 'kitchen#26'])
          await callTool(bench, 'build', { undo: 'b2' })
          expect(tilesOf(mapIn(folder, 'cellar'))).toStrictEqual(seen)
          const nothing = { paint: 'Cellar', shapes: { nothing: 'row 2 column 1' } }
          await paint(bench, nothing)
          expect(at(1, 2)).toStrictEqual(['village#394', 'village#362'])
          await paint(bench, nothing)
          expect(at(1, 2)).toStrictEqual(['village#394'])
        },
        PATIENT,
      )

      await it(
        'leaves the table under what the map has on a layer for tables',
        async () => {
          const folder = harvestCopy()
          const mushrooms = (at: string) => ({ paint: 'village', shapes: { 'forest:Small mushrooms': at } })
          await paint(await benchAt(folder), mushrooms('row 22 column 5'))
          const village = mapIn(folder, 'village')
          const [things, table] = ['layer_things', 'layer_table'].map((id) =>
            village.layers.find((one) => one.id === id),
          )
          const isMushroom = ({ spriteSetId }: { spriteSetId: string }) => spriteSetId === 'forest'
          const own = things?.sprites?.filter(isMushroom) ?? []
          if (!things?.sprites || !table) throw new Error('The village has other layers')
          table.sprites = own
          things.sprites = things.sprites.filter((one) => !isMushroom(one))
          GLib.file_set_contents(`${folder}/maps/village.json`, JSON.stringify(village))
          const [under] = things.sprites
          await paint(await benchAt(folder), mushrooms(`row ${under.y} column ${under.x}`))
          const after = mapIn(folder, 'village')
          const on = (id: string) =>
            after.layers
              .find((one) => one.id === id)
              ?.sprites?.filter(({ x, y }) => x === under.x && y === under.y)
              .map(({ spriteId }) => spriteId)
          expect(on('layer_things')).toStrictEqual([under.spriteId])
          expect(on('layer_table')?.length).toBe(1)
        },
        PATIENT,
      )

      await it(
        'knows a wall without a word for it by going on beside itself, and a crate by not doing so',
        async () => {
          const folder = harvestCopy()
          const path = `${folder}/spritesets/kitchen.json`
          const sheet = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
          for (const sprite of sheet.sprites) if (sprite.name === 'Inner wall') delete sprite.tags
          GLib.file_set_contents(path, JSON.stringify(sheet))
          const bench = await benchAt(folder)
          const room = { map: 'Cellar', size: '10x8', ground: 'village:Cellar floor' }
          const walls = { 'kitchen#8': ['row 1-2 column 1-4', 'row 1-2 column 7'] }
          const shelves = { 'kitchen:Shelf with jars': ['dots row 1 column 2', 'dots row 1 column 7'] }
          const changes = [room, { paint: 'Cellar', shapes: walls }, { paint: 'Cellar', shapes: shelves }]
          const { text, isRefused } = await callTool(bench, 'build', { why: 'a cellar', changes })
          expect(isRefused ? text : '').toBe('')
          const isWallAt = (x: number) =>
            mapIn(folder, 'cellar').layers.some(({ sprites = [] }) =>
              sprites.some((one) => one.x === x && one.y === 1 && one.spriteId === 8),
            )
          expect([2, 3, 7].map(isWallAt)).toStrictEqual([true, true, false])
        },
        PATIENT,
      )

      await it(
        'names every mistake at once, also rows and columns the other way round',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { text, isRefused } = await callTool(bench, 'build', {
            why: 'x',
            changes: [
              { paint: 'garden', letters: { p: 'Pathh', '#': 'Path' }, shapes: { Pond: 'row 27 column 4-9' } },
              { paint: 'garden', letters: { p: 'Path' }, block: { at: 'row 22 column 30', rows: ['pppp'] } },
              { paint: 'garden' },
              { person: 'Miller', looks: 'people-merchant', at: ['garden', 3, 27] },
            ],
          })
          expect(isRefused).toBe(true)
          for (const part of [
            'called "Pathh". There are: Path',
            '"#" leaves a tile as it is',
            'Are row and column the other way round?',
            'the first at row 22 column 32',
            '"Not on this map yet',
            'Did you mean ["garden", 27, 3]?',
          ]) {
            expect(text).toContain(part.replace(/^"Not/, 'Not'))
          }
        },
        PATIENT,
      )

      await it(
        'asks for the letters somebody put elsewhere without a word',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { rows, letters } = shownIn(await look(bench, 'village', 'row 14-17 column 9-16'))
          expect(letters.c).toBe('Cobbles')
          // Cobbles to where the fountain stands on the same ground are no news; on the meadow they are.
          const { text, isRefused } = await paint(bench, {
            paint: 'village',
            block: { at: 'row 14 column 9', rows: ['c'.repeat(8), 'c'.repeat(8), '', '', '', '', 'c'.repeat(8)] },
          })
          expect(isRefused).toBe(true)
          expect(text).toContain('say what they are: "c" stands on Cobbles and Grass')
          const capital = rows.map((row) => row.replace(/c$/, 'T'))
          const told = await paint(bench, { paint: 'village', letters: { p: 'Path' }, block: [...capital, '18| p'] })
          expect(told.text).toContain('Nothing was painted for T')
        },
        PATIENT,
      )

      await it(
        'puts people of the same call on what it painted, and shows it to who can look',
        async () => {
          const bench = await benchAt(harvestCopy(), 'small')
          const mason = (x: number, y: number) => ({ person: 'Mason', looks: 'people-merchant', at: ['forest', x, y] })
          const call = (person: object) =>
            callTool(bench, 'build', { why: 'a home', changes: [person, CLEARING], only_try: true })
          const inside = await call(mason(9, 5))
          expect(inside.isRefused).toBe(true)
          expect(inside.text).toContain('9,5 on forest is a wall')
          // An oak stood there before.
          const outside = await call(mason(9, 8))
          expect(outside.isRefused ? outside.text : '').toBe('')
          expect(outside.pictures?.length).toBe(1)
        },
        PATIENT,
      )

      await it(
        'keeps to the marks with a ground that is brushed two by two',
        async () => {
          const folder = harvestCopy()
          const path = `${folder}/spritesets/garden.json`
          const sheet = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
          // Without a picture for one tile alone it takes two by two.
          delete sheet.terrains.find(({ name }: { name: string }) => name === 'Path').tiles['0']
          GLib.file_set_contents(path, JSON.stringify(sheet))
          const bench = await benchAt(folder)
          const pathOn = (shape: string) =>
            paint(bench, { paint: 'village', shapes: { Path: shape } }, { only_try: true })
          expect((await pathOn('row 20-22 column 4-6')).text).toContain('Path on 9 tiles, row 20-22 column 4-6 ')
          expect((await pathOn('row 20 column 4')).text).toContain('Path on 4 tiles, row 20-21 column 4-5 ')
        },
        PATIENT,
      )
    })
  })
}
