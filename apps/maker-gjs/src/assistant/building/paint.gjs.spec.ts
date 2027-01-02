/** Maps a model paints, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import { CLEARING, look, mapIn, PATIENT, paint, shownIn, tilesOf } from './paint.fixture.ts'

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
    })
  })
}
