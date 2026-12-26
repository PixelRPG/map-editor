import { describe, expect, it } from '@gjsify/unit'
import type { GameProjectData, MapData } from '@pixelrpg/engine'

import { thingsCalled } from './things-called.ts'

export default async () => {
  await describe('what goes by a name', async () => {
    const maps = [
      {
        id: 'room',
        name: 'Ida',
        layers: [{ id: 'l', name: 'Ida' }],
        zones: [{ id: 'Ida' }],
        objectPlacements: [{ id: 'p', overrides: { name: 'Ida' } }, { id: 'q' }],
      },
      { id: 'empty', name: 'Hut', layers: [] },
    ] as unknown as MapData[]
    const project = {
      entityLibrary: [{ id: 'a', name: 'Eda', names: { de: 'Ida' } }],
      items: [{ id: 'b', name: { en: 'Ida' } }],
      routines: [{ id: 'c', name: 'Ida' }],
      tasks: [{ id: 'd', title: 'Ida' }],
    } as unknown as GameProjectData

    await it('is counted wherever a page can be open on it, in every language, and by its id where it has no name', async () => {
      expect(thingsCalled('Ida', project, maps)).toBe(8)
      expect(thingsCalled('Id', project, maps)).toBe(0)
      expect(thingsCalled('Ida', {} as GameProjectData, [])).toBe(0)
      expect(thingsCalled('Ida', null, maps)).toBe(0)
    })
  })
}
