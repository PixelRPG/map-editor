/** What the answer says of a map that is new, on copies of the harvest. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'

const PATIENT = { timeout: 120_000 }
const meadow = (name: string) => ({ map: name, size: '12x10', ground: 'garden:Grass' })

/** The answer to a call that is only tried, and whether it was refused. */
async function tried(...changes: object[]) {
  return callTool(await benchAt(harvestCopy()), 'build', { why: 'a map', only_try: true, changes })
}
const linesWith = (text: string, start: string) => text.split('\n').filter((line) => line.startsWith(start))

export default async () => {
  await on('Gjs', async () => {
    await describe('build: what is told of a new map', async () => {
      await it(
        'names what one can paint on maps left empty, once for all that have the same',
        async () => {
          const { text, isRefused } = await tried(meadow('Mill'), meadow('Moor'))
          expect(isRefused ? text : '').toBe('')
          const lines = linesWith(text, 'To paint ')
          expect(lines.length).toBe(1)
          expect(lines[0]).toContain(
            'To paint mill and moor with: garden has buildings as big as their box: Red house; grounds whose edges join: Path, ',
          )
          expect(lines[0]).toContain('pictures of several tiles: Tree, ')
        },
        PATIENT,
      )

      await it(
        'names only the first of a sheet with very many, and paints one tile by its name',
        async () => {
          const bench = await benchAt(templateCopy('blank-starter'))
          const moor = { map: 'Moor', size: '12x10', ground: 'Grass' }
          const { text } = await callTool(bench, 'build', { why: 'a map', only_try: true, changes: [moor] })
          const [line] = linesWith(text, 'To paint ')
          expect(line).toContain('pictures of several tiles: Tree, ')
          expect(line).toContain(' more; tiles: ')
          expect(line).toContain('All of them: {"paint":"moor"}.')
          expect(line.length).toBeLessThan(1800)
          const torch = { paint: 'Moor', shapes: { Torch: 'dots row 3 column 4' } }
          const lit = await callTool(bench, 'build', { why: 'light', only_try: true, changes: [moor, torch] })
          expect(linesWith(lit.text, 'Painted there: ')[0]).toContain('Torch 4,3')
        },
        PATIENT,
      )

      await it(
        'names what is painted there instead when the call painted it',
        async () => {
          const { text, isRefused } = await tried(meadow('Mill'), {
            paint: 'Mill',
            shapes: { 'garden:Red house': 'dots row 2 column 3', 'garden:Bush': 'dots row 8 column 1' },
          })
          expect(isRefused ? text : '').toBe('')
          expect(linesWith(text, 'To paint ')).toStrictEqual([])
          const [painted] = linesWith(text, 'Painted there: ')
          expect(painted).toContain('Red house 3,2..')
          expect(painted).toContain('Bush 1,8')
        },
        PATIENT,
      )

      await it(
        'shows how a talk is written that came as a list for each language',
        async () => {
          const say = { en: ['Hi!', 'You?'], de: ['Hallo!', 'Du?'] }
          const miller = { person: 'Miller', looks: 'people-merchant', at: ['village', 12, 16] }
          const { text, isRefused } = await tried({ ...miller, talk: { say } })
          expect(isRefused).toBe(true)
          const boxes = [
            { en: 'Hi!', de: 'Hallo!' },
            { en: 'You?', de: 'Du?' },
          ]
          expect(text).toContain(JSON.stringify(boxes))
          // What it shows is taken as it stands.
          const again = await tried({ ...miller, talk: { say: boxes } })
          expect(again.isRefused ? again.text : '').toBe('')
        },
        PATIENT,
      )
    })
  })
}
