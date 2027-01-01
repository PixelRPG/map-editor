import { readFileSync } from 'node:fs'
import { describe, expect, it } from '@gjsify/unit'
import type { EntityDefinition, SpriteSetData } from '@pixelrpg/engine'

import type { NewThingStore } from './new-thing.ts'
import { noFiles } from './no-files.test-data.ts'
import type { LoadedProject } from './project-loader.ts'
import { ProjectStore } from './project-store.ts'
import { doorForHouse, doorPicture, READY_MADE, readyMadeStamp, SHELF } from './ready-made.ts'

const STARTER = JSON.parse(
  new TextDecoder().decode(readFileSync('../../games/blank-starter/spritesets/roguelike.json')),
) as SpriteSetData
const byId = new Map(STARTER.sprites.map((sprite) => [sprite.id, sprite]))
const [cave] = READY_MADE

/** Of every cell whether the hero is stopped there, row by row. */
function walls(made: (typeof READY_MADE)[number]): boolean[][] {
  const stamp = readyMadeStamp(made, STARTER)
  if (!stamp) throw new Error(`no ${made.id}`)
  const [ground] = stamp.piece.layers
  const solid = ground.cells.map((stack) => stack.some(({ spriteId }) => byId.get(spriteId)?.solid === true))
  return Array.from({ length: stamp.rows }, (_, y) => solid.slice(y * stamp.columns, (y + 1) * stamp.columns))
}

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
  doorForHouse({ data: { entityLibrary } } as unknown as NewThingStore, STARTER, (word) => word)

export default async () => {
  await describe('the ready-made cave', async () => {
    await it('is not there where a sheet has lost one of its tiles', async () => {
      const [tile] = readyMadeStamp(cave, STARTER)?.piece.layers[0].cells.flat() ?? []
      const cut = { ...STARTER, sprites: STARTER.sprites.filter(({ id }) => id !== tile.spriteId) }
      expect(readyMadeStamp(cave, cut)).toBeNull()
    })

    await it('has rocks around it, one way in and room inside', async () => {
      const rows = walls(cave)
      const ways = rows.flatMap((row, y) =>
        row.flatMap((stops, x) =>
          !stops && (x === 0 || y === 0 || x === row.length - 1 || y === rows.length - 1) ? [[x, y]] : [],
        ),
      )
      expect(ways).toStrictEqual([[3, 4]])
      expect(rows.flat().filter((stops) => !stops).length).toBeGreaterThan(8)
    })
  })

  await describe('a room somebody looks for', async () => {
    await it('is found by what is in it, and has the door of the game in its doorway', async () => {
      const found = (word: string) => SHELF.filter(({ words }) => words.split(' ').includes(word)).map(({ id }) => id)
      expect(found('Room')).toStrictEqual(['room-house', 'room-cave'])
      expect(found('furniture')).toStrictEqual(['room-house'])
      for (const room of SHELF.filter(({ id }) => id.startsWith('room-'))) {
        const [thing] = readyMadeStamp(room, STARTER, 'my-door')?.piece.things ?? []
        expect([thing.x, thing.y]).toStrictEqual([4, 7])
      }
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
      const made = doorForHouse(store, STARTER, (word) => word)
      const thing = store.findEntity(made ?? '')
      const part = (type: string) => thing?.components.find((component) => component.type === type)
      expect([part('visual')?.spriteSetId, part('visual')?.spriteId]).toStrictEqual(['roguelike', 152])
      expect(part('teleport')?.targetMapId).toBe('')
      expect(doorForHouse(store, STARTER, (word) => word)).toBe(made)
    })

    await it('looks like the door of the starter, shut and open', async () => {
      expect(doorPicture(STARTER)).toStrictEqual({ spriteSetId: 'roguelike', ids: [152, 94] })
    })
  })
}
