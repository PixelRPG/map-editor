/** Looking at a map of a real game in letters, as an assistant does. GJS only: the node target stubs `gi`. */
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy } from './bench.fixture.ts'
import { callTool } from './tool-list.ts'

const PATIENT = { timeout: 30_000 }

export default async () => {
  await on('Gjs', async () => {
    await describe('look_at_place', async () => {
      const folder = harvestCopy()
      const bench = await benchAt(folder)
      const look = (input: unknown) => callTool(bench, 'look_at_place', input)

      await it(
        'tells the same with a picture and without',
        async () => {
          const seeing = await benchAt(folder, 'full')
          for (const input of [{ map: 'village' }, { map: 'village', near: [20, 9] }]) {
            const [words, both] = [await look(input), await callTool(seeing, 'look_at_place', input)]
            expect(words.isRefused).toBe(false)
            expect(words.text).toBe(both.text)
            expect(words.pictures).toBe(undefined)
            expect(both.pictures?.length).toBe(1)
          }
        },
        PATIENT,
      )

      await it(
        'tells of ground nobody gets to only for the part asked for',
        async () => {
          const lost = async (input: object) =>
            (await look({ map: 'village', ...input })).text.split('\n').find((line) => line.startsWith('Ground nobody'))
          expect(await lost({})).toContain('28,6..31,11')
          expect(await lost({ area: 'column 27-32 row 6-11' })).toContain('28,6..31,11')
          expect(await lost({ area: 'column 27-32 row 6-11' })).not.toContain('2,7..2,9')
          expect(await lost({ near: [12, 16] })).toBe(undefined)
        },
        PATIENT,
      )

      await it(
        'numbers the tiles of a part as those of the whole map',
        async () => {
          const { text } = await look({ map: 'Village square', area: 'column 19-24 row 8-9' })
          const [title, heads, ...rows] = text.split('\n')
          expect(title).toBe('Village square (village), columns 19 to 24, rows 8 to 9. Places are column,row.')
          expect(heads).toBe('   19')
          expect(rows.slice(0, 2)).toStrictEqual(['8| ######', '9| ####D#'])
          expect(text.includes('D Bakery door, door to bakery 5,6: 23,9 [p-bakery-door]')).toBe(true)
          // The letters have only walls there, so the door of the house is told by its own name.
          expect(text.includes('Painted there: Bakery 19,4..24,9 (Bakery door 23,9).')).toBe(true)
        },
        PATIENT,
      )

      await it(
        'shows who is there at a later moment, and who is not',
        async () => {
          const [early, late] = [
            await look({ map: 'village' }),
            await look({ map: 'village', flags: { 'feast-on': true } }),
          ]
          const away = (text: string) => text.split('\n').find((line) => line.startsWith('Not there at this moment: '))
          expect(early.text.includes('M Mayor, talks: ')).toBe(true)
          expect(away(early.text)?.includes('Mayor at the feast 21,13')).toBe(true)
          expect(late.text.includes('Mayor at the feast, talks: 21,13')).toBe(true)
          // More people than letters: each is told all the same, with what they do.
          expect(late.text.includes('\n- Baker at the feast, talks: 22,18 [')).toBe(true)
          expect(away(late.text)?.includes(': Mayor ')).toBe(true)
        },
        PATIENT,
      )

      await it(
        'says who else is on a tile at another time, and when',
        async () => {
          const own = await benchAt(harvestCopy())
          const at = ['garden', 12, 14]
          const changes = [
            { person: 'Ada', looks: 'people-merchant', at, talk: 'Early.', only_while: { not: 'it is late' } },
            { person: 'Bo', looks: 'people-merchant', at, talk: 'Late.', only_while: 'it is late' },
          ]
          const made = await callTool(own, 'build', { why: 'two on a tile', changes })
          expect(made.isRefused ? made.text : '').toBe('')
          const { text } = await callTool(own, 'look_at_place', { map: 'garden', near: [12, 14] })
          const line = text.split('\n').find((one) => one.startsWith('12,14: '))
          expect(line).toContain('Ada [p-ada], there now, only while not ')
          expect(line).toContain(' | Bo [p-bo], only while ')
          const elsewhere = await callTool(own, 'look_at_place', { map: 'garden', area: 'row 1-4 column 1-4' })
          expect(elsewhere.text).not.toContain('More than one')
        },
        PATIENT,
      )

      await it(
        'refuses what the game does not have, and says what it has',
        async () => {
          const refused = async (input: unknown) => {
            const { text, isRefused } = await look(input)
            expect(isRefused).toBe(true)
            return text
          }
          expect(await refused({ map: 'vilage' })).toContain('The game has no map "vilage". It has: ')
          expect(await refused({ map: 'inn', flags: { feast: true } })).toContain('The game has no flag "feast".')
          expect(await refused({ map: 'inn', has: { bred: 1 } })).toContain('The game has no item "bred".')
          expect(await refused({ map: 'inn', area: 'columns 90-99 rows 2-3' })).toContain(
            'area is not on this map: columns 0 to ',
          )
          expect(await refused({ map: 'inn', area: '2-3' })).toContain(
            'area has to be written as "row 2-12 column 4-19".',
          )
          expect(await refused({ map: 'inn', near: [1, 1], area: 'column 1-2 row 1-2' })).toContain('near and "area"')
          expect(await refused({ map: 'village', at: [17, 14] })).toContain('The hero cannot stand on 17,14')
          expect(await refused({ mapp: 'inn' })).toContain('mapp')
        },
        PATIENT,
      )
    })
  })
}
