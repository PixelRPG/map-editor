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
      expect([...takeRecordEdits(run, editsForRun(run, now))]).toStrictEqual([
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

    await it('has of a hero the look and the name at once, and what they can do in the next run', async () => {
      const now = project()
      const run = projectOfRun(now)
      const components = [
        { type: 'visual', spriteSetId: 'coat' },
        { type: 'movement', tilesPerSec: 1 },
      ]
      now.entityLibrary = [entity('hero', { name: 'Ida', components }), entity('ann')]
      takeRecordEdits(run, editsForRun(run, now))
      const hero = { name: 'Ida', components: [components[0], { type: 'movement', tilesPerSec: 6 }] }
      // The hero of a further player was deleted, and somebody plays them.
      expect(run.entityLibrary).toStrictEqual([entity('hero', hero), entity('bo'), entity('ann')])
      expect(editsForRun(run, now)).toStrictEqual([])
    })

    await it('leaves an item, a flag and a list that was there as it is, and takes a new one', async () => {
      const now = project()
      const run = projectOfRun(now)
      now.items = [
        { ...PEAR, name: 'Big pear' },
        { ...PEAR, id: 'plum' },
      ] as GameProjectData['items']
      takeRecordEdits(run, editsForRun(run, now))
      expect(run.items?.map(({ id, name }) => `${id} ${name}`)).toStrictEqual(['pear Pear', 'plum Pear'])
      now.items = []
      expect(editsForRun(run, now)).toStrictEqual([])
    })
  })
}
