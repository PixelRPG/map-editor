/** The music and the light of maps, and what new things on them are called in the files. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { GameProjectData, MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 120_000 }

const textIn = (path: string) => new TextDecoder().decode(GLib.file_get_contents(path)[1])
const mapIn = (folder: string, id: string): MapData => JSON.parse(textIn(`${folder}/maps/${id}.json`))
const projectIn = (folder: string): GameProjectData => JSON.parse(textIn(`${folder}/game-project.json`))
const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'a cellar', changes })
/** The answer, which has to be none of a refusal. */
async function built(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? text : '').toBe('')
  return text
}

const CELLAR = { map: { en: 'Old cellar', de: 'Alter Keller' }, size: '10x8', ground: 'garden:Grass' }

export default async () => {
  await on('Gjs', async () => {
    await describe('build: music, light and ids', async () => {
      await it(
        'gives a new map its music and its light, and says so in every answer about it',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const text = await built(bench, { ...CELLAR, music: { 'Forest ambience': 0.1 }, mood: 'cave' })
          expect(text).toContain(
            'the map Old cellar (old-cellar), 10 columns, 8 rows, music "Forest ambience" at 0.1, mood cave',
          )
          const { music, mood } = mapIn(folder, 'old-cellar')
          expect([music, mood]).toStrictEqual([{ soundId: 'forest-ambience', volume: 0.1 }, 'cave'])
          expect(projectIn(folder).maps.at(-1)?.names).toStrictEqual({ de: 'Alter Keller' })
          expect((await callTool(bench, 'look_at_game', {})).text).toContain(
            'leads to no other map; music "Forest ambience" at 0.1; mood cave; ',
          )
        },
        PATIENT,
      )

      await it(
        'changes both on a map that is there, and gives back what was',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const file = `${folder}/maps/village.json`
          const before = textIn(file)
          const text = await built(bench, { change: 'village', music: { Waldgeräusche: 0.2 }, mood: 'fog' })
          expect(text).toContain(
            'Changed: the map village: music "Forest ambience" at 0.2 · the map village: mood fog.',
          )
          expect(mapIn(folder, 'village').mood).toBe('fog')
          expect((await callTool(bench, 'build', { undo: 'b1' })).text).toContain('mood clear')
          expect(textIn(file)).toBe(before)

          await built(bench, { change: 'village', music: false })
          expect(mapIn(folder, 'village').music).toBe(undefined)
          await built(bench, { change: 'village', music: 'Forest ambience' })
          const { text: late, isRefused } = await callTool(bench, 'build', { undo: 'b3' })
          expect(isRefused).toBe(true)
          expect(late).toContain('changed again since "b3": the music of village')
        },
        PATIENT,
      )

      await it(
        'refuses a noise as music, a light there is not and a wrong loudness, all at once',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { text } = await build(
            bench,
            { change: 'village', music: 'Footstep', mood: 'dark' },
            { change: 'garden', music: { 'Forest ambience': 30 } },
          )
          expect(text).toContain('changes[0].music: there is no music "Footstep". Music: ')
          expect(text).toContain('changes[0].mood has to be one of clear, evening, night, cave, fog, not "dark"')
          expect(text).toContain('changes[1].music: expected one sound with a number from 0 to 1')
        },
        PATIENT,
      )

      await it(
        'gives the room behind a door its light in the same call',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const room = { door: ['blank-scene', 10, 6], room: 'Hut' }
          const text = await built(bench, room, { change: 'Hut', mood: 'evening' })
          expect(text).toContain('Switched on for it: atmosphere.')
          const { mood, objectPlacements } = mapIn(folder, 'hut')
          expect(mood).toBe('evening')
          expect(objectPlacements?.map(({ id }) => id)).toStrictEqual(['p-door-to-blank-scene'])
        },
        PATIENT,
      )

      await it(
        'makes the ids on a map of names, each only once in the game',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const sack = { thing: { en: 'Blue sack', de: 'Blauer Sack' }, looks: 'garden#188' }
          await built(bench, CELLAR, {
            ...sack,
            at: [
              ['Old cellar', 2, 2],
              ['Old cellar', 3, 2],
              ['garden', 10, 10],
            ],
          })
          await built(bench, { door: ['garden', 12, 10], to: ['Alter Keller', 5, 5] })
          const idsOn = (map: string) => (mapIn(folder, map).objectPlacements ?? []).map(({ id }) => id)
          expect(idsOn('old-cellar')).toStrictEqual(['p-blue-sack', 'p-blue-sack-2', 'p-door-to-garden'])
          expect(idsOn('garden').slice(-2)).toStrictEqual(['p-blue-sack-3', 'p-door-to-old-cellar'])
          expect(projectIn(folder).entityLibrary?.at(-1)?.names).toStrictEqual({ de: 'Blauer Sack' })
          // One that a deleted map still has comes back with it.
          await built(bench, { remove: 'Old cellar', with_all: true })
          await built(bench, { ...CELLAR, map: 'New cellar' }, { door: ['garden', 16, 10], to: ['New cellar', 5, 5] })
          expect(idsOn('new-cellar')).toStrictEqual(['p-door-to-garden-2'])
        },
        PATIENT,
      )
    })
  })
}
