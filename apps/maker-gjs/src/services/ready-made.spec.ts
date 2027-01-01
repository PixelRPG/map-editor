import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, SpriteSetData } from '@pixelrpg/engine'

import type { NewThingStore } from './new-thing.ts'
import { noFiles } from './no-files.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import { doorForHouse, doorOfBuilding, doorPicture, ROOMS, readyMadeStamp, starterDoor } from './ready-made.ts'

const STARTER = JSON.parse(
  new TextDecoder().decode(readFileSync('../../games/blank-starter/spritesets/roguelike.json')),
) as SpriteSetData

const door = (id: string, extra: Partial<EntityDefinition> = {}, targetMapId = ''): EntityDefinition =>
  ({
    id,
    name: 'Door',
    editorData: { template: 'door' },
    components: [
      { type: 'visual', spriteSetId: 'roguelike', spriteId: 152 },
      { type: 'actions', actions: [{ id: 'a', type: 'set-flag', flag: 'door-open', value: true }] },
      { type: 'teleport', targetMapId, targetTileX: 0, targetTileY: 0 },
    ],
    ...extra,
  }) as EntityDefinition

const doorIn = (entityLibrary: EntityDefinition[]) =>
  doorForHouse({ data: { entityLibrary } } as unknown as NewThingStore, starterDoor(STARTER), (word) => word)

export default async () => {
  await describe('a room somebody looks for', async () => {
    await it('is found by what is in it, and has the door of the game in its doorway', async () => {
      const found = (word: string) => ROOMS.filter(({ words }) => words.split(' ').includes(word)).map(({ id }) => id)
      expect(found('Room')).toStrictEqual(['room-house', 'room-cave'])
      expect(found('furniture')).toStrictEqual(['room-house'])
      for (const room of ROOMS) {
        const [thing] = readyMadeStamp(room, STARTER, 'my-door')?.piece.things ?? []
        expect([thing.x, thing.y]).toStrictEqual([4, 7])
      }
    })

    await it('is not there where a sheet has lost one of its tiles', async () => {
      const [room] = ROOMS
      const [tile] = readyMadeStamp(room, STARTER)?.piece.layers[0].cells.flat() ?? []
      const cut = { ...STARTER, sprites: STARTER.sprites.filter(({ id }) => id !== tile.spriteId) }
      expect(readyMadeStamp(room, cut)).toBeNull()
    })
  })

  await describe('the door of a ready-made house', async () => {
    await it('is the one the game has that leads nowhere yet', async () => {
      expect(doorIn([door('to-the-room', {}, 'room'), door('plain')])).toBe('plain')
    })

    await it('is none that a key opens or that is no door', async () => {
      const locked = door('locked')
      const list = locked.components.find(({ type }) => type === 'actions')
      if (list) list.actions = [{ id: 'k', type: 'check-item', itemId: 'key' }]
      expect(doorIn([locked, door('sign', { editorData: { template: 'sign' } }), door('plain')])).toBe('plain')
    })

    await it('is a new one where there is none, and it asks for a way', async () => {
      const store = new ProjectStore(noFiles())
      const data = { id: 'p', name: 'P', maps: [], spriteSets: [], gameSystems: {}, entityLibrary: [] }
      store.setProject({
        resource: { path: '/tmp/ready-made-spec/game-project.json', data, spriteSets: new Map(), maps: new Map() },
      } as unknown as LoadedProject)
      const made = doorForHouse(store, starterDoor(STARTER), (word) => word)
      const thing = store.findEntity(made ?? '')
      const part = (type: string) => thing?.components.find((component) => component.type === type)
      expect([part('visual')?.spriteSetId, part('visual')?.spriteId]).toStrictEqual(['roguelike', 152])
      expect(part('teleport')?.targetMapId).toBe('')
      expect(doorForHouse(store, starterDoor(STARTER), (word) => word)).toBe(made)
    })

    await it('is the drawn one in a building of another sheet, one for all that look so', async () => {
      const plan = {
        id: 'hut',
        tiles: [
          [
            [0, 1],
            [8, 9],
          ],
        ],
        door: { x: 1, y: 1 },
      }
      const look = doorOfBuilding({ plan, spriteSetId: 'own-pieces' }, null)
      expect(look).toStrictEqual({ picture: { spriteSetId: 'own-pieces', ids: [9] }, isDrawn: true })
      const store = new ProjectStore(noFiles())
      const entityLibrary = [door('plain')]
      const data = { id: 'p', name: 'P', maps: [], spriteSets: [], gameSystems: {}, entityLibrary }
      store.setProject({
        resource: { path: '/tmp/ready-made-spec/game-project.json', data, spriteSets: new Map(), maps: new Map() },
      } as unknown as LoadedProject)
      const made = doorForHouse(store, look, (word) => word)
      expect(made === 'plain').toBe(false)
      expect(doorForHouse(store, look, (word) => word)).toBe(made)
      // Of the starter's sheet it is the door of the starter, and any the game has will do.
      expect(doorOfBuilding({ plan, spriteSetId: 'roguelike' }, STARTER)).toStrictEqual(starterDoor(STARTER))
      expect(doorForHouse(store, starterDoor(STARTER), (word) => word)).toBe('plain')
    })

    await it('looks like the door of the starter, shut and open', async () => {
      expect(doorPicture(STARTER)).toStrictEqual({ spriteSetId: 'roguelike', ids: [152, 94] })
    })
  })
}
