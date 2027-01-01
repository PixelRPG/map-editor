/** Doors that are locked, on a copy of the harvest. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'
import { lockOf } from '@pixelrpg/gjs/door-lock'

import { benchAt, harvestCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 120_000 }

const village = (folder: string): MapData =>
  JSON.parse(new TextDecoder().decode(GLib.file_get_contents(`${folder}/maps/village.json`)[1]))
const doorAt = (folder: string, x: number, y: number) =>
  village(folder).objectPlacements?.find(({ tileX, tileY }) => tileX === x && tileY === y)?.inline ?? { components: [] }

const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'a lock', changes })
async function built(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? text : '').toBe('')
  return text
}

const MAPS = ['Mill', 'Yard'].map((map) => ({ map, size: '10x8', ground: 'garden:Grass' }))
const KEY = { item: { en: 'Mill key', de: 'Mühlenschlüssel' }, looks: 'garden#188' }
/** One sees the door of the mill; into the one of the yard one walks. */
const MILL = { door: ['village', 31, 23], to: ['Mill', 5, 5], looks: 'garden#188', locked: 'Mill key' }
const SHUT = { en: 'Shut. Ask the miller.', de: 'Zu. Frag den Müller.' }
const YARD = { door: ['village', 28, 23], to: ['Yard', 5, 5], locked: 'the yard is open', say: SHUT }
const MILLER = {
  ...{ person: { en: 'Miller', de: 'Müller' }, looks: 'people-merchant', at: ['village', 29, 24] },
  talk: { say: { en: 'Here.', de: 'Hier.' }, give: 'Mill key', set: 'the yard is open' },
}

export default async () => {
  await on('Gjs', async () => {
    await describe('build: doors that are locked', async () => {
      await it(
        'locks a door as the maker does, with words to read there, and leaves the way back open',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          // The key is made further down in the call than the door that takes it.
          const text = await built(bench, ...MAPS, MILL, YARD, MILLER, KEY)
          expect(text).toContain('the door "Mill" to mill 5,5, which is locked and takes "Mill key" at village 31,23')
          expect(text).toContain('which is locked until "the yard is open"')
          const [mill, yard] = [doorAt(folder, 31, 23), doorAt(folder, 28, 23)].map(lockOf)
          expect([mill?.itemId?.startsWith('mill-key'), mill?.flag]).toStrictEqual([true, 'door-open'])
          expect([yard?.switchFlag?.startsWith('the-yard-is-open'), yard?.itemId]).toStrictEqual([true, null])
          const seen = await callTool(bench, 'look_at_place', { map: 'village', near: [30, 23] })
          expect(seen.text).toContain('Mill [p-door-to-mill] is locked and takes "Mill key".')

          const at = { map: 'village', at: [30, 22] }
          const shut = await callTool(bench, 'play', { ...at, do: ['go mill'] })
          expect(shut.text).toContain('It is locked. You need “Mill key”.')
          const unseen = await callTool(bench, 'play', { ...at, do: ['go yard'] })
          expect(unseen.text).toContain(SHUT.en)
          expect(unseen.text).not.toContain('now on yard')
          // The key is used up, and the door stays open all the same.
          const ways = ['use Miller', 'go mill', 'go village', 'go mill', 'go village', 'go yard']
          const went = await callTool(bench, 'play', { ...at, do: ways })
          expect(went.text).toContain('- Mill key')
          expect(went.text).not.toContain('STUCK')
          expect(went.text).toContain('now on yard 5,5')
        },
        PATIENT,
      )

      await it(
        'changes only the lock of a door that is there, and opens it for everybody',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          await built(bench, ...MAPS, KEY, MILLER, MILL, { ...YARD, locked: undefined, say: undefined })
          const [leads, open] = [doorAt(folder, 31, 23), doorAt(folder, 28, 23)]
          const locked = await built(bench, { door: YARD.door, locked: 'the yard is open' })
          expect(locked).toContain('Yard at village 28,23: is locked until "the yard is open".')
          // The words stay with another lock, and the lock with other words.
          await built(bench, { door: MILL.door, say: SHUT })
          await built(bench, { door: MILL.door, locked: { memory: 'the yard is open' } })
          expect(JSON.stringify(doorAt(folder, 31, 23))).toContain(SHUT.de)
          const teleport = ({ components }: Pick<typeof leads, 'components'>) =>
            components.find(({ type }) => type === 'teleport')
          expect(teleport(doorAt(folder, 31, 23))).toStrictEqual(teleport(leads))
          const all = await built(bench, { door: YARD.door, locked: false })
          expect(all).toContain('Yard at village 28,23: is open for everybody.')
          expect(lockOf(doorAt(folder, 28, 23))).toBe(null)
          for (const undo of ['b5', 'b4', 'b3', 'b2']) {
            const { text, isRefused } = await callTool(bench, 'build', { undo })
            expect(isRefused ? text : '').toBe('')
          }
          expect(doorAt(folder, 28, 23)).toStrictEqual(open)
        },
        PATIENT,
      )

      await it(
        'says what does not fit',
        async () => {
          const bench = await benchAt(harvestCopy())
          await built(bench, ...MAPS, KEY, MILLER, { ...MILL, locked: undefined })
          const refused = async (change: object, words: string) => {
            const { text, isRefused } = await build(bench, { door: MILL.door, ...change })
            expect(isRefused).toBe(true)
            expect(text).toContain(words)
          }
          await refused({ locked: 'Mil key' }, 'there is no item "Mil key", but "Mill key"')
          await refused({ locked: { has: 'Mill key', amount: 2 } }, 'takes one item or one thing the game remembers')
          await refused({ say: SHUT }, 'is for a door that is locked')
          await refused({ door: ['village', 20, 22], locked: 'Mill key' }, 'no door is at village 20,22 yet')
          const wide = [YARD.door, ['village', 27, 23]]
          await refused({ door: wide, to: YARD.to, locked: 'Mill key' }, 'an item opens one door')
        },
        PATIENT,
      )
    })
  })
}
