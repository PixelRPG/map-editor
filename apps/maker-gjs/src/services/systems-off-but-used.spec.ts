import { effectiveGameSystems, type EntityDefinition, type GameProjectData, type MapData } from '@pixelrpg/engine'
import { describe, expect, it } from '@gjsify/unit'

import { systemsOffButUsed } from './systems-off-but-used.ts'

const saying = (id: string, name: string, action: object): EntityDefinition =>
  ({ id, name, components: [{ type: 'actions', actions: [action] }] }) as EntityDefinition

const LIBRARY = [
  saying('house', 'House', { id: 'l', type: 'friend-leave' }),
  saying('anna', 'Anna', { id: 'j', type: 'friend-join' }),
]

const MAP = {
  id: 'home',
  name: 'Home',
  objectPlacements: [
    { id: 'p1', defId: 'anna', tileX: 1, tileY: 1 },
    { id: 'p2', defId: 'anna', tileX: 2, tileY: 1 },
  ],
} as unknown as MapData

const off = (project: Partial<GameProjectData>, maps: MapData[] = [MAP]) =>
  systemsOffButUsed({ project: { entityLibrary: LIBRARY, ...project }, maps, characterIds: ['anna'] })

export default async () => {
  await describe('systemsOffButUsed', async () => {
    await it('names a user on a map, the way to it, and how many more there are', async () => {
      expect(off({})).toStrictEqual([
        {
          systemId: 'companion',
          label: 'Friends',
          firstUser: 'Anna',
          link: { action: 'win.focus-placement', target: ['home', 'p1'] },
          others: 1,
          users: [
            {
              ownerKind: 'thing',
              ownerName: 'Anna',
              mapName: 'Home',
              link: { action: 'win.focus-placement', target: ['home', 'p1'] },
            },
            {
              ownerKind: 'thing',
              ownerName: 'House',
              mapName: null,
              link: { action: 'win.open-object', target: 'house' },
            },
          ],
        },
      ])
    })

    await it('opens the page of a user that stands nowhere', async () => {
      expect(off({ entityLibrary: [LIBRARY[1]] }, [])[0].link).toStrictEqual({
        action: 'win.open-character',
        target: 'anna',
      })
    })

    await it('says nothing once the system is on', async () => {
      const gameSystems = { companion: { enabled: true } }
      expect(effectiveGameSystems({ gameSystems }).some(({ id }) => id === 'companion')).toBe(true)
      expect(off({ gameSystems })).toStrictEqual([])
    })

    await it('finds the mood of a map', async () => {
      const found = off({ entityLibrary: [] }, [{ ...MAP, objectPlacements: [], mood: 'night' } as unknown as MapData])
      expect(found.map(({ label, firstUser }) => [label, firstUser])).toStrictEqual([['Mood', 'Home']])
      expect(found[0].link).toStrictEqual({ action: 'win.open-scene-by-id', target: 'home' })
    })
  })
}
