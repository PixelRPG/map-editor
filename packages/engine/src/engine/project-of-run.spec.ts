/** What counts at once of a changed project in the run that goes on, and what waits for the next. */

import { describe, expect, it } from '@gjsify/unit'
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

    await it('has an item as it is now, and leaves a flag and a list that was there as it is', async () => {
      const now = project()
      const flag = { id: 'open', name: 'open', kind: 'yes-no', initial: false, scope: 'game' }
      Object.assign(now, { flags: [flag] })
      const run = projectOfRun(now)
      now.items = [
        { ...PEAR, name: 'Big pear' },
        { ...PEAR, id: 'plum' },
      ] as GameProjectData['items']
      Object.assign(now, { flags: [{ ...flag, name: 'shut' }] })
      const { items } = takeRecordEdits(run, editsForRun(run, now))
      expect([...items]).toStrictEqual(['pear', 'plum'])
      expect(run.items?.map(({ id, name }) => `${id} ${name}`)).toStrictEqual(['pear Big pear', 'plum Pear'])
      expect(run.flags?.map(({ name }) => name)).toStrictEqual(['open'])
      expect(editsForRun(run, now)).toStrictEqual([])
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
  })
}
