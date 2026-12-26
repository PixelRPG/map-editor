/** Where a run begins on a map without a start: at the door one would come in by, in a project that is really played. */

import { describe, expect, it } from '@gjsify/unit'
import { PlayerSessionComponent } from '../components/index.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition, MapData } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

type Played = Awaited<ReturnType<typeof open>>

const at = (defId: string, tileX: number, tileY = 1) => ({ ...place(defId, tileX), tileY })
const doorTo = (id: string, targetMapId: string, targetTileX: number, targetTileY: number) =>
  ({
    id,
    name: id,
    components: [
      { type: 'trigger', on: 'walk-onto' },
      { type: 'teleport', targetMapId, targetTileX, targetTileY },
    ],
  }) as unknown as EntityDefinition
const eagle = {
  id: 'eagle',
  name: 'eagle',
  components: [{ type: 'stats' }, { type: 'movement' }, { type: 'hostile', behaviour: 'chase', aggroTiles: 3 }],
} as unknown as EntityDefinition

/** The room with those things on it, opened to be played. */
async function room(prepare: (maps: Record<string, MapData>) => void, ...library: EntityDefinition[]): Promise<Played> {
  const game = await open((maps) => {
    Object.assign(maps.room, { columns: 9, rows: 9, objectPlacements: [] })
    maps.cave.objectPlacements = []
    prepare(maps)
  })
  for (const entity of library) applyEntityUpsert(game.data, entity)
  applyGameSystemsSet(game.data, { 'combat-stats': { enabled: true }, 'combat-action': { enabled: true } })
  return game
}

const stands = (game: Played) => {
  game.tick()
  const session = SessionState.get(game.scene(), PlayerSessionComponent)
  return [session?.lastTileX, session?.lastTileY]
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('where a run begins on a map without a start', async () => {
    await it('is where the first door leads, for a test run, a new game and one more try', async () => {
      const game = await room(
        (maps) => {
          maps.cave.objectPlacements = [at('elsewhere', 0), at('door', 1), at('other', 2)]
        },
        doorTo('elsewhere', 'cave', 0, 0),
        doorTo('door', 'room', 7, 6),
        doorTo('other', 'room', 1, 1),
      )
      game.engine.setRuntimeMode(true)
      expect(stands(game)).toStrictEqual([7, 6])
      expect(await game.engine.restart()).toBe(true)
      expect(stands(game)).toStrictEqual([7, 6])
      game.engine.setRuntimeMode(false)
      expect(await game.engine.newGame()).toBe(true)
      expect(stands(game)).toStrictEqual([7, 6])
    })

    await it('is the start all the same where there is one', async () => {
      const game = await room(
        (maps) => {
          maps.cave.objectPlacements = [at('door', 1)]
          maps.room.objectPlacements = [at('flag', 3, 3)]
        },
        doorTo('door', 'room', 7, 6),
        {
          id: 'flag',
          name: 'flag',
          components: [{ type: 'spawn-point', spawnId: 'player' }],
        } as unknown as EntityDefinition,
      )
      game.engine.setRuntimeMode(true)
      expect(stands(game)).toStrictEqual([3, 3])
    })

    await it('leaves out a door that leads off the map and one of the map itself', async () => {
      const game = await room(
        (maps) => {
          maps.room.objectPlacements = [at('round', 0, 0)]
          maps.cave.objectPlacements = [at('off', 1)]
        },
        doorTo('round', 'room', 1, 1),
        doorTo('off', 'room', 40, 1),
      )
      game.engine.setRuntimeMode(true)
      expect(stands(game)).toStrictEqual([4, 4])
    })

    await it('is not where a door leads back to the first map', async () => {
      const game = await room(
        (maps) => {
          maps.room.objectPlacements = [at('on', 8, 8)]
          maps.cave.objectPlacements = [at('back', 1)]
        },
        doorTo('on', 'cave', 0, 0),
        doorTo('back', 'room', 7, 6),
      )
      game.engine.setRuntimeMode(true)
      expect(stands(game)).toStrictEqual([4, 4])
    })

    await it('is out of sight of an enemy in the middle', async () => {
      const game = await room((maps) => {
        maps.room.objectPlacements = [at('eagle', 4, 4)]
      }, eagle)
      game.engine.setRuntimeMode(true)
      const [x, y] = stands(game)
      expect(Math.hypot((x ?? 4) - 4, (y ?? 4) - 4) > 3).toBe(true)
    })
  })
}
