/** Another ground for a map that is there, on copies of shipped games. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 60_000 }

const mapIn = (folder: string, id: string): MapData =>
  JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/maps/${id}.json`)[1]))
const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'ground', changes })
/** How often each picture of a sheet lies on a map. */
const countOf = ({ layers }: MapData, { spriteSetId, spriteId }: { spriteSetId: string; spriteId: number }) =>
  layers
    .flatMap(({ sprites = [] }) => sprites)
    .filter((one) => one.spriteSetId === spriteSetId && one.spriteId === spriteId).length

/** Lets all pictures of these names on a sheet move, with one more picture as their second step. */
function letMove(path: string, names: readonly string[], step: number): void {
  const sheet = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
  for (const sprite of sheet.sprites) {
    if (!names.includes(sprite.name)) continue
    const frames = [sprite.id, step].map((spriteId) => ({ spriteId, duration: 500 }))
    sprite.moves = { frames, neighbours: 'wind' }
  }
  GLib.file_set_contents(path, JSON.stringify(sheet))
}

export default async () => {
  await on('Gjs', async () => {
    await describe('build: another ground', async () => {
      await it(
        'lies under all there is, a path and a tree stay, and it is one thing to take back',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const before = mapIn(folder, 'village')
          const { text, isRefused } = await build(bench, { change: 'village', ground: 'Cobbles' })
          expect(isRefused ? text : '').toBe('')
          expect(text).toContain('the map village: its ground')
          expect(text).toContain('instead of Grass')
          expect(text).not.toContain('still standing on it')

          const now = mapIn(folder, 'village')
          expect(now.floor?.spriteSetId).toBe('village')
          const [old] = before.layers[0].sprites ?? []
          expect(countOf(before, old) > 0).toBe(true)
          expect(countOf(now, old)).toBe(0)
          const above = ({ layers }: MapData) => layers.filter(({ plane = 'ground' }) => plane !== 'ground')
          expect(above(now)).toStrictEqual(above(before))

          await callTool(bench, 'build', { undo: 'b1' })
          expect(mapIn(folder, 'village')).toStrictEqual(before)
        },
        PATIENT,
      )

      await it(
        'comes with more room and what is painted on it in one call, and new room is of it from then on',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = mapIn(folder, 'blank-scene')
          const first = await build(
            bench,
            { change: 'blank-scene', ground: 'Sand', size: '24x14' },
            { paint: 'blank-scene', shapes: { Water: 'box row 9-11 column 3-6' } },
          )
          expect(first.text).toContain('Water has an edge drawn with a ground of its own')
          const path = await build(bench, {
            ...{ paint: 'blank-scene', shapes: { Path: 'line row 2 column 2 to row 2 column 9' } },
            only_try: true,
          })
          expect(path.text).not.toContain('has an edge drawn')
          const { floor } = mapIn(folder, 'blank-scene')
          expect(floor?.spriteId === before.floor?.spriteId).toBe(false)
          const { text } = await build(bench, { change: 'blank-scene', size: { bottom: 1 } })
          expect(text).toContain('15 rows')
          const wider = mapIn(folder, 'blank-scene')
          const row = wider.layers.flatMap(({ sprites = [] }) => sprites).filter(({ y }) => y === 14)
          expect(row.length).toBe(24)
          expect(row.every(({ spriteId }) => spriteId === floor?.spriteId)).toBe(true)
          const again = await build(bench, { change: 'blank-scene', ground: 'Grass' })
          expect(again.text).toContain('Water on blank-scene has edges drawn with a ground of their own')

          for (const undo of ['b3', 'b2', 'b1']) await callTool(bench, 'build', { undo })
          expect(mapIn(folder, 'blank-scene')).toStrictEqual(before)
        },
        PATIENT,
      )

      await it(
        'takes pictures that move as the old ground and as the new one, and never lays one of their steps',
        async () => {
          const folder = templateCopy('blank-starter')
          const step = { spriteSetId: 'roguelike', spriteId: 9 }
          letMove(`${folder}/spritesets/roguelike.json`, ['Grass', 'Sand'], step.spriteId)
          const bench = await benchAt(folder)
          const before = mapIn(folder, 'blank-scene')
          const grass = { spriteSetId: 'roguelike', spriteId: before.floor?.spriteId ?? -1 }
          for (const [ground, old] of [
            ['Sand', 'Grass'],
            ['Grass', 'Sand'],
          ]) {
            const { text } = await build(bench, { change: 'blank-scene', ground })
            expect(text).toContain(`instead of ${old}`)
            const now = mapIn(folder, 'blank-scene')
            expect(countOf(now, grass) > 0).toBe(ground === 'Grass')
            expect(countOf(now, step)).toBe(countOf(before, step))
          }
          expect(mapIn(folder, 'blank-scene').floor?.spriteId).toBe(grass.spriteId)
        },
        PATIENT,
      )

      await it(
        'refuses what it has already and what cannot lie everywhere, and changes nothing',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const before = mapIn(folder, 'blank-scene')
          const why = async (ground: unknown) => (await build(bench, { change: 'blank-scene', ground })).text
          expect(await why('Grass')).toContain('It is like that already.')
          expect(await why('Appel tree')).toContain('nothing to paint with is called "Appel tree"')
          expect(await why('Apple tree')).toContain('is nothing that can lie everywhere')
          expect((await build(bench, { change: 'game', ground: 'Sand' })).isRefused).toBe(true)
          expect(mapIn(folder, 'blank-scene')).toStrictEqual(before)
        },
        PATIENT,
      )
    })
  })
}
