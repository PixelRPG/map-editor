/** Maps a model paints, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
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
    'Red house': 'dots row 2 column 8',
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
        'tells a ground without a name by its number, so that a bed taken away is told',
        async () => {
          const folder = harvestCopy()
          const path = `${folder}/spritesets/kitchen.json`
          const sheet = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
          sheet.sprites = sheet.sprites.map(({ name: _, ...sprite }: { name?: string }) => sprite)
          GLib.file_set_contents(path, JSON.stringify(sheet))
          const bench = await benchAt(folder)
          const onInn = async (what: string) => {
            const { text } = await paint(bench, { paint: 'inn', shapes: { [what]: 'dots row 5 column 5' } })
            return text.split('\n').find((line) => line.startsWith('Painted'))
          }
          await onInn('kitchen#40')
          expect(await onInn('kitchen#41')).toBe(
            'Painted on inn: kitchen#41 on 1 tile, row 5 column 5 (5,5), instead of kitchen#40.',
          )
          expect(await onInn('hall#86')).toContain('new there: hall#86 5,5')
          expect(await onInn('nothing')).toBe('Painted on inn: gone: hall#86 5,5.')
        },
        PATIENT,
      )

      await it(
        'says where land lies on water and stops everybody, makes a bridge of it when asked, and takes that back',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const sea = { map: 'Sea', size: '12x10', ground: 'Water' }
          const isle = { paint: 'Sea', shapes: { Sand: 'box row 3-6 column 3-8' } }
          const { text } = await callTool(bench, 'build', { why: 'an isle', changes: [sea, isle] })
          expect(text).toContain(
            'Water under Sand stops everybody on 24 tiles. Should it be a bridge? {"paint":"sea","bridge":"Sand"}',
          )
          const sheetNow = () => String(GLib.file_get_contents(`${folder}/spritesets/roguelike.json`)[1])
          const sheet = sheetNow()
          const tried = await callTool(bench, 'build', {
            why: 'try',
            only_try: true,
            changes: [{ paint: 'sea', bridge: 'Sand' }],
          })
          expect(tried.text).toContain('Sand is a bridge now, on every map')
          expect(sheetNow()).toBe(sheet)
          // Whoever comes in the same call stands on it, and walks a round over it.
          const crab = {
            person: 'Crab',
            looks: 'beetle',
            at: ['sea', 4, 4],
            round: [
              [4, 4],
              [7, 4],
            ],
          }
          const bridged = await callTool(bench, 'build', {
            why: 'land',
            changes: [{ paint: 'sea', bridge: 'Sand' }, crab],
          })
          expect(bridged.isRefused ? bridged.text : '').toBe('')
          expect(bridged.text).not.toContain('stops everybody')
          // Where nothing but the ground of the map lies, nothing is taken, and no shore comes round it.
          const again = await paint(bench, { paint: 'sea', shapes: { nothing: 'box row 0-1 column 5-6' } })
          expect(again.text).toContain('It is like that already.')
          expect(await look(bench, 'sea')).toContain('ss')
          expect((await paint(bench, { paint: 'sea', bridge: 'Sand' })).text).toContain('It is like that already.')
          expect((await paint(bench, { paint: 'sea', bridge: 'Apple tree' })).text).toContain('"Apple tree" is none')
          await callTool(bench, 'build', { undo: 'b2' })
          expect(JSON.parse(sheetNow())).toStrictEqual(JSON.parse(sheet))
        },
        PATIENT,
      )

      await it(
        'gives land back where water is taken away',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = mapIn(folder, 'blank-scene')
          await paint(bench, { paint: 'blank-scene', shapes: { Water: 'box row 2-6 column 2-6' } })
          const gone = await paint(bench, { paint: 'blank-scene', shapes: { nothing: 'box row 2-6 column 2-6' } })
          expect(gone.text).not.toContain('is still under')
          const layers = ({ layers: all }: MapData) =>
            all[0].sprites?.map(({ x, y, spriteId }) => [y, x, spriteId].join())
          expect(layers(mapIn(folder, 'blank-scene'))?.sort()).toStrictEqual(layers(before)?.sort())
        },
        PATIENT,
      )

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
          expect(text).toContain('Built on forest: Red house row 2-7 column 8-13 (8,2 to 13,7).')
          expect(text).toContain('One walks behind the upper row of Red house')
          expect(text).toContain('"Mushroom ring" at forest 12,5 is in a wall now.')
          const after = mapIn(folder, 'forest')
          const on = (x: number, y: number) =>
            after.layers.flatMap(({ plane, sprites = [] }) =>
              sprites.flatMap((one) =>
                one.x === x && one.y === y ? [`${plane} ${one.spriteSetId}#${one.spriteId}`] : [],
              ),
            )
          // The ridge is above the hero, all below it on the ground, and of the lamp not even the foot is left.
          expect(on(8, 2)).toContain('overlay garden#240')
          expect(on(8, 3)).toContain('ground garden#264')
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
        'puts the tree that stands lower in front, whatever the order, and cuts one at the upper edge',
        async () => {
          const wood = { map: 'Wood', size: '12x10', ground: 'garden:Grass' }
          const trees = [
            { 'garden:Fir': 'dots row -1 column 8 row 2 column 4' },
            { 'garden:Tree': 'dots row 3 column 3' },
            { 'garden:Fir': 'dots row 4 column 4' },
          ]
          const woodOf = async (...shapes: readonly object[]) => {
            const folder = harvestCopy()
            const changes = [wood, ...shapes.map((some) => ({ paint: 'Wood', shapes: some }))]
            const built = await callTool(await benchAt(folder), 'build', { why: 'a wood', changes })
            expect(built.isRefused ? built.text : '').toBe('')
            return { text: built.text, map: mapIn(folder, 'wood') }
          }
          const inOrder = (await woodOf(...trees)).map
          const { map, text } = await woodOf({
            'garden:Tree': 'dots row 3 column 3',
            'garden:Fir': 'dots row 4 column 4 row 2 column 4 row -1 column 8',
          })
          expect(tilesOf(map)).toStrictEqual(tilesOf(inOrder))
          const seen = (x: number, y: number) =>
            map.layers.flatMap(({ sprites = [] }) => sprites.filter((one) => one.x === x && one.y === y)).at(-1)
              ?.spriteId
          // The tree is before one fir and behind the other.
          expect([seen(4, 3), seen(4, 4)]).toStrictEqual([169, 172])
          // Its top row is beyond the map.
          expect([seen(8, 0), seen(8, 1)]).toStrictEqual([196, 220])
          expect(text).toContain('reaches over the edge at 8,-1')
        },
        PATIENT,
      )

      await it(
        'keeps the nearest of three trees in front where a map has two layers for their crowns',
        async () => {
          const folder = harvestCopy()
          const clearing = 'box row 2-12 column 8-16'
          const { isRefused } = await paint(await benchAt(folder), {
            paint: 'forest',
            shapes: {
              nothing: clearing,
              'Forest grass': clearing,
              'garden:Light tree': 'dots row 4 column 11',
              'garden:Fir': 'dots row 5 column 11',
              'garden:Tree': 'dots row 3 column 11',
            },
          })
          expect(isRefused).toBe(false)
          const { layers } = mapIn(folder, 'forest')
          expect(layers.filter(({ plane }) => plane === 'overlay').length).toBe(2)
          const above = (x: number, y: number) =>
            layers
              .filter(({ plane }) => plane === 'overlay')
              .flatMap(({ sprites = [] }) => sprites.filter((one) => one.x === x && one.y === y))
              .map(({ spriteId }) => spriteId)
          // Of each crown all is there, from the back to the front: nothing is cut out of the second one.
          expect([3, 4, 5, 6].map((y) => above(11, y))).toStrictEqual([[168], [192, 170], [194, 172], [196]])
          expect([3, 4, 5, 6].map((y) => above(12, y))).toStrictEqual([[169], [193, 171], [195, 173], [197]])
          // One that comes later and stands farther back goes behind them.
          const { text } = await paint(await benchAt(folder), {
            paint: 'forest',
            shapes: { 'garden:Apple tree': 'dots row 2 column 11' },
          })
          expect(text).toContain('new there: Apple tree 11,2..12,4')
          const later = mapIn(folder, 'forest').layers.flatMap(({ sprites = [], plane }) =>
            sprites.filter((one) => plane === 'overlay' && one.x === 11 && one.y === 3).map(({ spriteId }) => spriteId),
          )
          expect(later).toStrictEqual([198, 168])
        },
        PATIENT,
      )

      await it(
        'says which tree made room where two trunks would stand on one tile',
        async () => {
          const { text } = await paint(await benchAt(harvestCopy()), {
            paint: 'forest',
            shapes: { 'garden:Fir': 'dots row 5 column 11', 'garden:Tree': 'dots row 5 column 12' },
          })
          expect(text).toContain('Fir at 11,5 made room for what this change put there after it.')
        },
        PATIENT,
      )

      await it(
        'names the tree first that goes because something small is painted on its trunk',
        async () => {
          const bench = await benchAt(harvestCopy())
          const tree = {
            paint: 'garden',
            shapes: { nothing: 'box row 13-17 column 17-22', Tree: 'dots row 13 column 19' },
          }
          const planted = await paint(bench, tree)
          expect(planted.isRefused ? planted.text : '').toBe('')
          const bush = (row: number, column: number, more?: object) =>
            paint(bench, { paint: 'garden', shapes: { Bush: `dots row ${row} column ${column}` } }, more)
          const { text } = await bush(15, 19, { only_try: true })
          expect(text.split('\n')[1]).toBe(
            'Tree 19,13..20,15 is gone as a whole, for Bush 19,15 stands on a part of it. Beside it both stay.',
          )
          expect((await bush(15, 18)).text).not.toContain('is gone as a whole')
          // A tree in the place of a tree is what was asked for.
          const other = await paint(bench, { paint: 'garden', shapes: { Fir: 'dots row 13 column 19' } })
          expect(other.text).toContain('gone: Tree 19,13..20,15')
          expect(other.text).not.toContain('is gone as a whole')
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
