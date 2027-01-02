/** What counts at once of a changed project in the run that goes on, and what waits for the next. */

import { describe, expect, it } from '@gjsify/unit'
import { playersOf } from '../game-systems/how-many-players.ts'
import type { EntityDefinition, GameProjectData } from '../types/data/index.ts'
import { editsForRun, projectOfRun, takeRecordEdits } from './project-of-run.ts'

const entity = (id: string, over: object = {}) =>
  ({
    id,
    name: id,
    components: [
      { type: 'visual', spriteSetId: 'people' },
      { type: 'movement', tilesPerSec: 6 },
    ],
    ...over,
  }) as unknown as EntityDefinition
const PEAR = { id: 'pear', name: 'Pear', kind: 'key' }

const project = () =>
  ({
    version: '1',
    id: 'p',
    name: 'P',
    startup: { initialMapId: 'a' },
    maps: [],
    spriteSets: [],
    entityLibrary: [entity('hero'), entity('bo'), entity('ann')],
    playerActorId: 'hero',
    moreHeroes: ['bo'],
    items: [PEAR],
  }) as unknown as GameProjectData

export default async () => {
  await describe('the project of a run', async () => {
    await it('is as the host has it after the edits that are made out, and there are none left', async () => {
      const now = project()
      const run = projectOfRun(now)
      now.entityLibrary = [
        entity('hero', { name: 'Ida' }),
        entity('bo'),
        entity('ann', { components: [] }),
        entity('new'),
      ]
      expect([...takeRecordEdits(run, editsForRun(run, now)).entries]).toStrictEqual([
        ['hero', 'changed'],
        ['ann', 'changed'],
        ['new', 'new'],
      ])
      expect(run.entityLibrary).toStrictEqual(now.entityLibrary)
      expect(editsForRun(run, now)).toStrictEqual([])
    })

    await it('keeps its lists, which the systems hold, and shares no record with the host', async () => {
      const now = project()
      const run = projectOfRun(now)
      const { entityLibrary, items, flags, routines } = run
      now.entityLibrary = [entity('hero'), entity('ann', { name: 'Ann' })]
      now.items = [PEAR, { ...PEAR, id: 'plum' }] as GameProjectData['items']
      takeRecordEdits(run, editsForRun(run, now))
      expect([run.entityLibrary === entityLibrary, run.items === items]).toStrictEqual([true, true])
      expect([run.flags === flags, run.routines === routines]).toStrictEqual([true, true])
      Object.assign(now.entityLibrary[1], { name: 'Later' })
      expect(run.entityLibrary?.find(({ id }) => id === 'ann')?.name).toBe('Ann')
    })

    await it('keeps a hero who was deleted, whom somebody plays', async () => {
      const now = project()
      const run = projectOfRun(now)
      now.entityLibrary = [entity('hero', { name: 'Ida', components: [] }), entity('ann')]
      takeRecordEdits(run, editsForRun(run, now))
      expect(run.entityLibrary).toStrictEqual([
        entity('hero', { name: 'Ida', components: [] }),
        entity('bo'),
        entity('ann'),
      ])
      expect(editsForRun(run, now)).toStrictEqual([])
    })

    await it('has an item, a flag and a list as they are now, and keeps a flag and a list that were deleted', async () => {
      const now = project()
      const flag = { id: 'open', name: 'open', kind: 'yes-no', initial: false, scope: 'game' }
      const list = { id: 'talk', name: 'talk', actions: [] }
      Object.assign(now, { flags: [flag, { ...flag, id: 'old' }], routines: [list, { ...list, id: 'old' }] })
      const run = projectOfRun(now)
      now.items = [
        { ...PEAR, name: 'Big pear' },
        { ...PEAR, id: 'plum' },
      ] as GameProjectData['items']
      Object.assign(now, { flags: [{ ...flag, name: 'shut' }], routines: [{ ...list, name: 'chat' }] })
      const { items } = takeRecordEdits(run, editsForRun(run, now))
      expect([...items]).toStrictEqual(['pear', 'plum'])
      expect(run.items?.map(({ id, name }) => `${id} ${name}`)).toStrictEqual(['pear Big pear', 'plum Pear'])
      expect(run.flags?.map(({ id, name }) => `${id} ${name}`)).toStrictEqual(['open shut', 'old open'])
      expect(run.routines?.map(({ id, name }) => `${id} ${name}`)).toStrictEqual(['talk chat', 'old talk'])
      expect(editsForRun(run, now)).toStrictEqual([])
    })

    await it('has the tasks in the order of the game, and the languages in what the systems hold', async () => {
      const now = project()
      const task = (id: string, title = id) => ({ id, title, doneWhen: { type: 'flag-is', flag: 'open' } })
      Object.assign(now, { tasks: [task('a'), task('b'), task('c')] })
      const run = projectOfRun(now)
      const { tasks, languages } = run
      Object.assign(now, {
        tasks: [task('c'), task('d'), task('a', 'new')],
        languages: { default: 'de', others: ['en'] },
        plainTextLanguage: 'en',
      })
      const { hasOtherLanguages } = takeRecordEdits(run, editsForRun(run, now))
      expect([run.tasks === tasks, run.languages === languages, hasOtherLanguages]).toStrictEqual([true, true, true])
      expect([tasks, languages, run.plainTextLanguage]).toStrictEqual([now.tasks, now.languages, 'en'])
      expect(editsForRun(run, now)).toStrictEqual([])
      expect(takeRecordEdits(run, []).hasOtherLanguages).toBe(false)
    })

    await it('remembers a deleted item and what it looks like, for whoever has one, until it is there again', async () => {
      const now = project()
      const lying = [
        { type: 'visual', spriteSetId: 'fruit', spriteId: 3 },
        { type: 'item', itemId: 'pear' },
      ]
      now.entityLibrary?.push(entity('lying', { components: lying }))
      const run = projectOfRun(now)
      const { items, entityLibrary } = structuredClone(now)
      now.items = []
      now.entityLibrary = now.entityLibrary?.filter(({ id }) => id !== 'lying')
      takeRecordEdits(run, editsForRun(run, now))
      expect(run.items).toStrictEqual([
        { ...PEAR, icon: { spriteSetId: 'fruit', spriteId: 3 }, isGone: true },
      ] as unknown as GameProjectData['items'])
      expect(editsForRun(run, now)).toStrictEqual([])
      Object.assign(now, { items, entityLibrary })
      takeRecordEdits(run, editsForRun(run, now))
      expect(run.items).toStrictEqual([PEAR] as GameProjectData['items'])
    })

    await it('has the rules as they are set at once, those that go on and off when they may, and as many players as before', async () => {
      const now = project()
      now.gameSystems = { audio: { enabled: true }, 'game-ui': { enabled: true, config: { players: 2 } } }
      const run = projectOfRun(now)
      now.gameSystems = {
        audio: { enabled: false, config: { door: 'creak' } },
        tasks: { enabled: true },
        'game-ui': { enabled: true, config: { players: 4, later: 1 } },
      }
      const ui = { enabled: true, config: { players: 2, later: 1 } }
      expect(takeRecordEdits(run, editsForRun(run, now, false)).hasOtherSystems).toBe(true)
      const waiting = { audio: { enabled: true, config: { door: 'creak' } }, 'game-ui': ui }
      expect(run.gameSystems).toStrictEqual(waiting)
      expect(editsForRun(run, now, false)).toStrictEqual([])
      takeRecordEdits(run, editsForRun(run, now))
      expect(run.gameSystems).toStrictEqual({ ...now.gameSystems, 'game-ui': ui })
      expect(editsForRun(run, now)).toStrictEqual([])
      expect(takeRecordEdits(run, []).hasOtherSystems).toBe(false)
    })

    await it('is for one as it began, also when the game is for several by now', async () => {
      const now = project()
      const run = projectOfRun(now)
      now.gameSystems = { 'game-ui': { enabled: true, config: { players: 3 } } }
      takeRecordEdits(run, editsForRun(run, now))
      expect(playersOf(run)).toBe(1)
      expect(editsForRun(run, now)).toStrictEqual([])
    })
  })
}
