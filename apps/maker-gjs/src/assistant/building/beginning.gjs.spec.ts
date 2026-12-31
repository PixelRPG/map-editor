/** Where a game begins, what the hero has then and how it ends, on copies of the templates. GJS only: the node target stubs `gi`. */
import GLib from '@girs/glib-2.0'
import type { GameProjectData, MapData } from '@pixelrpg/engine'
import { describe, expect, it, on } from '@gjsify/unit'

import { benchAt, harvestCopy, templateCopy } from '../bench.fixture.ts'
import { callTool } from '../tool-list.ts'
import type { Workbench } from '../workbench.ts'

const PATIENT = { timeout: 120_000 }

const readJson = (path: string) => JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1]))
const mapIn = (folder: string, id: string): MapData => readJson(`${folder}/maps/${id}.json`)
const projectIn = (folder: string): GameProjectData => readJson(`${folder}/game-project.json`)
const thingIn = (folder: string, map: string, id: string) =>
  mapIn(folder, map).objectPlacements?.find((one) => one.id === id || one.inline?.id === id)
const build = (bench: Workbench, ...changes: object[]) => callTool(bench, 'build', { why: 'a beginning', changes })
/** The answer, which has to be none of a refusal. */
async function built(bench: Workbench, ...changes: object[]): Promise<string> {
  const { text, isRefused } = await build(bench, ...changes)
  expect(isRefused ? text : '').toBe('')
  return text
}
const played = async (bench: Workbench, input: object) => (await callTool(bench, 'play', input)).text

const ISLE = { map: 'Isle', size: '10x8', ground: 'roguelike:Grass' }

export default async () => {
  await on('Gjs', async () => {
    await describe('build: how a game begins and ends', async () => {
      await it(
        'lets it begin on a new map, with things, gold and words, as one thing that is taken back as one',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          const [project, scene] = [projectIn(folder), mapIn(folder, 'blank-scene')]
          const text = await built(
            bench,
            { begin: ['Isle', 3, 4, 'up'], has: { Shell: 2 }, gold: 5, talk: 'Where am I?' },
            ISLE,
            { item: 'Shell' },
          )
          expect(text).toContain('The game begins on isle 3,4 now, not on blank-scene.')
          expect(text).toContain('Next: play {"do":["look"]}')
          expect(projectIn(folder).startup.initialMapId).toBe('isle')

          const went = await played(bench, { do: ['look'] })
          expect(went).toContain('Where am I?')
          expect(went).toContain('isle 3,4')
          expect(went).toContain('looks up')
          expect(went).toContain('Shell')
          expect((await callTool(bench, 'look_at_game', {})).text).toContain('begins on isle at 3,4.')

          await callTool(bench, 'build', { undo: 'b1' })
          // A list that was missing is empty now.
          expect(projectIn(folder)).toStrictEqual({ ...project, items: [] })
          expect(mapIn(folder, 'blank-scene')).toStrictEqual(scene)
          const { text: again } = await callTool(bench, 'build', { undo: 'b2' })
          expect(again).toContain('The game begins on isle 3,4 now, not on blank-scene.')
          expect(projectIn(folder).startup.initialMapId).toBe('isle')
        },
        PATIENT,
      )

      await it(
        'keeps where a game begins unless a call names it, and then moves the one start of the map',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const isle = { ...ISLE, ground: 'garden:Grass' }
          await built(bench, isle, { door: ['garden', 12, 13], to: ['Isle', 3, 4] }, { begin: true, gold: 3 })
          expect(projectIn(folder).startup.initialMapId).toBe('garden')
          expect(thingIn(folder, 'garden', 'p-start')).toMatchObject({ tileX: 11, tileY: 11 })

          await built(bench, { begin: ['garden', 12, 12, 'left'] })
          const flag = thingIn(folder, 'garden', 'p-start')
          expect(flag).toMatchObject({ tileX: 12, tileY: 12 })
          expect(flag?.inline?.components).toStrictEqual([{ type: 'spawn-point', spawnId: 'player', facing: 'left' }])
          expect(
            mapIn(folder, 'garden').objectPlacements?.filter(({ inline }) => inline?.name === 'Start'),
          ).toHaveLength(1)
        },
        PATIENT,
      )

      await it(
        'has one beginning that says something: it is changed by its name, and goes along to another map',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          await built(bench, { begin: true, talk: 'Once upon a time …' })
          const again = await build(bench, { begin: true, gold: 5 })
          expect(again.isRefused).toBe(true)
          expect(again.text).toContain('{"change": "The game begins", "talk": …} changes it')
          await built(bench, { change: 'The game begins', talk: 'Long ago …' })
          await built(bench, ISLE, { begin: ['Isle', 3, 4] })
          expect(thingIn(folder, 'blank-scene', 'game-begins')).toBe(undefined)
          expect(await played(bench, { do: ['look'] })).toContain('Long ago …')
        },
        PATIENT,
      )

      await it(
        'refuses a beginning in a wall, beside the map or with what is not there, all at once',
        async () => {
          const bench = await benchAt(harvestCopy())
          const { text, isRefused } = await build(
            bench,
            { begin: ['garden', 99, 2], has: 'Moon', gold: 0 },
            { begin: ['garden', 12, 12, 'north'] },
          )
          expect(isRefused).toBe(true)
          expect(text).toContain('99,2 is not on garden')
          expect(text).toContain('Moon')
          expect(text).toContain('gold has to be from 1 to 9999')
          expect(text).toContain('expected up, down, left or right, not "north"')
        },
        PATIENT,
      )

      await it(
        'says what is in the way of an undo: the map it began on is needed again',
        async () => {
          const folder = templateCopy('blank-starter')
          const bench = await benchAt(folder)
          await built(bench, ISLE)
          const changes = [{ begin: ['Isle', 3, 4], gold: 2 }]
          const tried = await callTool(bench, 'build', { why: 'a try', only_try: true, changes })
          expect(tried.text).toContain('The game begins on isle 3,4 now')
          expect(projectIn(folder).startup.initialMapId).toBe('blank-scene')
          await built(bench, { begin: ['Isle', 3, 4] })
          const gone = await callTool(bench, 'build', { undo: 'b1' })
          expect(gone.isRefused).toBe(true)
          expect(gone.text).toContain('The game begins on the map Isle')
          const { text } = await callTool(bench, 'build', { undo: 'b2' })
          expect(text).toContain('The game begins on blank-scene 10,7 now, not on isle.')
          await callTool(bench, 'build', { undo: 'b1' })
          expect(projectIn(folder).maps.map(({ id }) => id)).toStrictEqual(['blank-scene'])
        },
        PATIENT,
      )

      await it(
        'lets something start by itself: once in the game, or each time one comes',
        async () => {
          const folder = harvestCopy()
          const bench = await benchAt(folder)
          const at = (x: number) => ['kitchen', x, 6]
          await built(
            bench,
            { thing: 'First', at: at(4), starts: 'on_arrival', talk: 'What a smell!' },
            // Nobody walks there, so it may be a wall.
            { thing: 'Smoke', at: ['kitchen', 0, 0], starts: 'on_arrival', talk: 'Smoke rises.' },
            { thing: 'Always', at: at(5), starts: 'each_arrival', talk: 'The fire crackles.' },
          )
          const triggerOf = (name: string) =>
            projectIn(folder)
              .entityLibrary?.find((one) => one.name === name)
              ?.components.find(({ type }) => type === 'trigger')
          expect(triggerOf('First')).toStrictEqual({ type: 'trigger', on: 'auto', once: true })
          expect(triggerOf('Always')).toStrictEqual({ type: 'trigger', on: 'auto' })
          expect(await played(bench, { map: 'kitchen', do: ['look'] })).toContain('What a smell!')
          await built(bench, { change: 'First', starts: 'press' })
          expect(triggerOf('First')).toStrictEqual({ type: 'trigger', on: 'action-button' })
        },
        PATIENT,
      )

      await it(
        'tells who ends a game, and in the Checkup that a beginning is shut in',
        async () => {
          const bench = await benchAt(templateCopy('blank-starter'))
          const look = async () => (await callTool(bench, 'look_at_game', {})).text
          expect(await look()).toContain('Nobody ends it yet.')
          const at = ['blank-scene', 10, 9]
          const text = await built(bench, {
            person: 'Queen',
            looks: 'people-merchant',
            at,
            talk: { say: 'Well done!', end: 'The end.' },
          })
          expect(text).not.toContain('Nobody can finish the game')
          expect(await look()).toContain('It ends with Queen at blank-scene 10,9.')
          expect(await played(bench, { do: ['talk Queen'] })).toContain('The end.')
        },
        PATIENT,
      )
    })
  })
}
