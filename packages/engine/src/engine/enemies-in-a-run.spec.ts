/**
 * What stays of a fight in a played project: an enemy beaten for good is gone
 * after a door, a save and a load; one that comes back does; the thing it
 * leaves lies where it fell.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import {
  ItemComponent,
  PlacementIdComponent,
  StatsRuntimeComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }

/** A hero at (0, 0) and a slime at (5, 0) that walks up to them; the cave next door is empty. */
async function play(hostile: Record<string, unknown>) {
  Logger.getInstance().clearAppenders()
  const game = await open()
  const { engine } = game
  applyEntityUpsert(game.data, spawnPoint as unknown as EntityDefinition)
  applyEntityUpsert(game.data, {
    id: 'slime',
    name: 'Slime',
    components: [
      { type: 'movement', tilesPerSec: 2 },
      { type: 'stats', maxHp: 1 },
      { type: 'hostile', behaviour: 'chase', aggroTiles: 9, contactDamage: 0, ...hostile },
      { type: 'hurtbox' },
      { type: 'collision' },
    ],
  } as unknown as EntityDefinition)
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
  game.maps.room.objectPlacements = [place('spawn', 0), place('slime', 5)]
  game.maps.cave.objectPlacements = [place('spawn', 0)]
  await engine.loadMap('room')
  engine.setSaveStore(memorySaves())
  engine.setRuntimeMode(true)
  game.frame(2)
  const slime = () => game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'slime') as Actor | undefined
  return {
    ...game,
    slime,
    beat() {
      const target = slime()
      if (!target) throw new Error('no slime to beat')
      engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount: 9 })
      game.frame(2)
    },
    async throughTheDoorAndBack() {
      for (const map of ['cave', 'room']) {
        await engine.loadMap(map, { keepRuntimeMode: true, spawnOverride: { tileX: 0, tileY: 3, facing: 'left' } })
        game.frame(2)
      }
    },
    removed: () => engine.getRuntimeSnapshot()?.removedThings,
  }
}

export default async () => {
  await describe('an enemy beaten in a run', async () => {
    if (!DOM_AVAILABLE) return

    await it('for good is gone after a door, a save and a load, and there again in a new game', async () => {
      const game = await play({ respawn: false })
      game.beat()
      expect([game.slime(), game.removed()]).toStrictEqual([undefined, ['slime']])
      await game.throughTheDoorAndBack()
      expect(game.slime()).toBeUndefined()

      game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await game.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      expect(await game.engine.newGame()).toBe(true)
      game.frame(2)
      expect(game.slime()?.get(StatsRuntimeComponent)?.hp).toBe(1)
      expect(await game.engine.loadSave(content.file)).toBe(null)
      game.frame(2)
      expect(game.slime()).toBeUndefined()
    })

    await it('comes back when the author said so, and is not written down', async () => {
      const game = await play({ respawn: true })
      game.beat()
      expect([game.slime(), game.removed()]).toStrictEqual([undefined, []])
      game.frame(330)
      expect(game.slime()?.get(StatsRuntimeComponent)?.hp).toBe(1)
      game.beat()
      await game.throughTheDoorAndBack()
      expect(game.slime()?.get(StatsRuntimeComponent)?.hp).toBe(1)
    })

    await it('comes back only once the hero is off its tile', async () => {
      const game = await play({ respawn: true, behaviour: 'stationary' })
      game.beat()
      const hero = game.heroes()[0] as Actor
      const { x } = hero.pos
      hero.pos.x += 5 * 16
      game.frame(400)
      expect(game.slime()).toBeUndefined()
      hero.pos.x = x
      game.frame(3)
      expect(game.slime()?.get(TileTransformComponent)?.tileX).toBe(5)
    })

    await it('leaves its thing on the tile it last stood on', async () => {
      const game = await play({ respawn: false, dropItemId: 'apple', dropChance: 1 })
      game.frame(60)
      const at = game.slime()?.get(TileTransformComponent)
      const fell = [at?.tileX, at?.tileY]
      expect((fell[0] ?? 5) < 5).toBe(true)
      game.beat()
      const left = game
        .entities()
        .find((e) => e.has(ItemComponent))
        ?.get(TileTransformComponent)
      expect([left?.tileX, left?.tileY]).toStrictEqual(fell)
    })

    await it('leaves a hero alone for a moment who goes on from a save right beside it', async () => {
      const game = await play({ respawn: false, contactDamage: 1, attackEveryMs: 100 })
      const hero = game.data.entityLibrary?.find(({ id }) => id === 'h1') as EntityDefinition
      applyEntityUpsert(game.data, {
        ...hero,
        components: [...hero.components, { type: 'stats', maxHp: 3 }, { type: 'hurtbox' }],
      } as unknown as EntityDefinition)
      await game.engine.loadMap('room', { keepRuntimeMode: true })
      const hp = () => game.heroes()[0]?.get(StatsRuntimeComponent)?.hp
      game.frame(2)
      game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await game.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      // Where the slime comes from is where the hero stood.
      Object.assign(content.file.record.players.local, { tileX: 4, tileY: 0 })
      expect(await game.engine.loadSave(content.file)).toBe(null)
      game.frame(110)
      expect(hp()).toBe(3)
      game.frame(60)
      expect((hp() ?? 3) < 3).toBe(true)
    })
  })
}
