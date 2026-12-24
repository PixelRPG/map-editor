/** Restart: the run begins again where it began, wherever it has gone since. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, vec } from 'excalibur'
import { memorySaves } from '../services/memory-save-store.ts'
import type { SaveFile } from '../format/save-file.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, hero, open, place } from './played-project.ts'

const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }
/** The opening scene: it counts how often it was played. */
const opening = {
  id: 'opening',
  name: 'opening',
  components: [
    { type: 'trigger', on: 'auto' },
    { type: 'actions', actions: [{ id: '0', type: 'change-counter', flag: 'opened', amount: 1 }] },
  ],
}

/** A game that begins in the room, with a run on that began in the cave. */
async function playInCave(withSpawnPoint = true) {
  const game = await open()
  const { engine } = game
  applyEntityUpsert(game.data, spawnPoint as unknown as EntityDefinition)
  applyEntityUpsert(game.data, opening as unknown as EntityDefinition)
  applyEntityUpsert(game.data, hero('h1', 2))
  game.maps.room.objectPlacements = [place('spawn', 1)]
  game.maps.cave.objectPlacements = [place('opening', 0), ...(withSpawnPoint ? [place('spawn', 2)] : [])]
  await engine.loadMap('cave')
  engine.setSaveStore(memorySaves())
  const stands = () => {
    const { mapId, tileX, tileY } = engine.getRuntimeSnapshot()?.players.local ?? {}
    return [mapId, tileX, tileY]
  }
  return {
    ...game,
    stands,
    opened: () => engine.getRuntimeSnapshot()?.flags.opened,
    door: (mapId: string) =>
      engine.loadMap(mapId, { keepRuntimeMode: true, spawnOverride: { tileX: 4, tileY: 3, facing: 'left' } }),
  }
}

export default async () => {
  await describe('Restart', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes back through a door to the spawn point of the first map, and plays its opening scene', async () => {
      const game = await playInCave()
      const { engine } = game
      engine.setRuntimeMode(true)
      game.frame(8)
      expect([game.stands(), game.opened()]).toStrictEqual([['cave', 2, 0], 1])
      // Twice: the second one is a restart of a restarted run.
      for (let i = 0; i < 2; i++) {
        await game.door('room')
        game.frame(8)
        engine.setFlag('seen', true)
        expect(await engine.restart()).toBe(true)
        game.frame(8)
        expect([engine.currentMapId, engine.isRuntimeMode()]).toStrictEqual(['cave', true])
        expect([game.stands(), game.opened()]).toStrictEqual([['cave', 2, 0], 1])
        expect(engine.getRuntimeSnapshot()?.flags.seen).toBeUndefined()
        expect(game.heroes()).toHaveLength(1)
      }
    })

    await it('is what "Try again" does, and two at once end up there too', async () => {
      const game = await playInCave()
      game.engine.setRuntimeMode(true)
      game.frame(3)
      await game.door('room')
      game.engine.events.emit(EngineEvent.NEW_GAME_REQUESTED, { here: true })
      expect(await game.engine.restart()).toBe(true)
      game.frame(3)
      expect(game.stands()).toStrictEqual(['cave', 2, 0])
    })

    await it('keeps the beginning when a save from another map was loaded', async () => {
      const game = await playInCave()
      const { engine } = game
      engine.setRuntimeMode(true)
      game.frame(3)
      await game.door('room')
      game.frame(3)
      const written = new Promise<void>((resolve) => engine.events.once(EngineEvent.SAVE_WRITTEN, () => resolve()))
      engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await written
      const content = await engine.saveStore?.read('1')
      const file = (content as { file: SaveFile }).file
      expect(await engine.loadSave(file, '1')).toBe(null)
      game.frame(3)
      expect(game.stands()).toStrictEqual(['room', 4, 3])
      await engine.restart()
      game.frame(3)
      expect(game.stands()).toStrictEqual(['cave', 2, 0])
    })

    await it('finds the first tile again on a map without a spawn point, after a walk and after a door', async () => {
      const game = await playInCave(false)
      const { engine } = game
      // The author was looking at this tile when they pressed Play.
      game.scene().camera.pos = vec(3 * 16 + 8, 2 * 16 + 8)
      engine.setRuntimeMode(true)
      game.frame(3)
      const first = game.stands()
      expect(first[0]).toBe('cave')
      const walker = game.heroes()[0] as Actor
      walker.pos.x += 32
      game.scene().camera.pos = vec(8, 8)
      game.frame(3)
      expect(game.stands()).not.toStrictEqual(first)
      await engine.restart()
      game.frame(3)
      expect(game.stands()).toStrictEqual(first)
      await game.door('room')
      game.frame(3)
      await engine.restart()
      game.frame(3)
      expect(game.stands()).toStrictEqual(first)
    })

    await it('forgets the beginning with Stop: the next run is the open map’s own', async () => {
      const game = await playInCave()
      const { engine } = game
      engine.setRuntimeMode(true)
      game.frame(3)
      await game.door('room')
      engine.setRuntimeMode(false)
      expect(await engine.restart()).toBe(true)
      game.frame(3)
      expect(game.stands()).toStrictEqual(['room', 1, 0])
      // A map opened from the editor is no door either.
      await engine.loadMap('cave')
      await engine.restart()
      game.frame(3)
      expect(game.stands()).toStrictEqual(['cave', 2, 0])
    })
  })
}
