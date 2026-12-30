/**
 * Arriving in water in a played project: at the start, through a door, from a
 * save, after a restart. No tile step happens there.
 */

import { describe, expect, it } from '@gjsify/unit'
import type { Actor } from 'excalibur'
import { GroundEffectComponent, SpawnOverrideComponent } from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const spawnPoint = { id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] }

/** Both maps: water everywhere but column 4, the spawn point in the water. */
async function play({ swimming = true } = {}) {
  const game = await open((maps) => {
    for (const map of Object.values(maps)) {
      const sprites = []
      for (let y = 0; y < 6; y++) {
        for (let x = 0; x < 6; x++) sprites.push({ x, y, spriteSetId: 'tiles', spriteId: x === 4 ? 0 : 1 })
      }
      map.layers[0].sprites = sprites
    }
  })
  const { engine } = game
  const spriteSet = {
    data: {
      id: 'tiles',
      sprites: [
        { id: 0, tileProperties: { walkable: true, surface: 'grass' } },
        { id: 1, tileProperties: { walkable: true, surface: 'water' } },
      ],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource
  const project = (engine as unknown as { loader: { resource: { spriteSetResources: Map<string, unknown> } } }).loader
    .resource
  project.spriteSetResources.set('tiles', spriteSet)
  applyEntityUpsert(game.data, spawnPoint as unknown as EntityDefinition)
  for (const map of Object.values(game.maps)) {
    map.objectPlacements = [place('spawn', 2)]
  }
  if (swimming) applyGameSystemsSet(game.data, { swimming: { enabled: true } })
  await engine.loadMap('room')
  engine.setSaveStore(memorySaves())
  engine.setRuntimeMode(true)
  game.frame()
  return {
    ...game,
    swims: () => game.heroes().map((hero) => hero.has(GroundEffectComponent)),
    door: async (tileX: number) => {
      await engine.loadMap('cave', { keepRuntimeMode: true, spawnOverride: { tileX, tileY: 0, facing: 'left' } })
      game.frame()
    },
  }
}

export default async () => {
  await describe('arriving in water', async () => {
    if (!DOM_AVAILABLE) return

    await it('swims as a run begins there, and again after a restart', async () => {
      const game = await play()
      expect(game.swims()).toStrictEqual([true])
      game.engine.setRuntimeMode(false)
      expect(game.swims()).toStrictEqual([false])
      game.engine.setRuntimeMode(true)
      game.frame()
      expect(game.swims()).toStrictEqual([true])
      expect(await game.engine.newGame()).toBe(true)
      game.frame()
      expect(game.swims()).toStrictEqual([true])
    })

    await it('swims through a door into water, and walks through one onto land', async () => {
      const game = await play()
      await game.door(4)
      expect(game.swims()).toStrictEqual([false])
      await game.engine.loadMap('room', { keepRuntimeMode: true, spawnOverride: { tileX: 1, tileY: 0 } })
      game.frame()
      expect(game.swims()).toStrictEqual([true])
    })

    await it('swims where "Play here" puts the hero', async () => {
      const game = await play()
      game.engine.setRuntimeMode(false)
      SessionState.set(game.scene(), new SpawnOverrideComponent(4, 0))
      game.engine.setRuntimeMode(true)
      game.frame()
      expect(game.swims()).toStrictEqual([false])
    })

    await it('saves in the water and swims after loading there', async () => {
      const game = await play()
      await game.door(1)
      game.engine.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await game.engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      const file: SaveFile = content.file
      await game.engine.loadMap('room', { keepRuntimeMode: true, spawnOverride: { tileX: 4, tileY: 0 } })
      game.frame()
      expect(game.swims()).toStrictEqual([false])
      expect(await game.engine.loadSave(file)).toBe(null)
      game.frame()
      expect(game.swims()).toStrictEqual([true])
      expect(game.engine.getRuntimeSnapshot()?.players.local?.tileX).toBe(1)
    })

    await it('keeps its picture when the hero is changed during the run, and cuts the new one in the next', async () => {
      const game = await play()
      const hero = game.heroes()[0] as Actor
      expect(hero.graphics.current?.height).toBe(12)
      const shown = hero.graphics.current
      game.editAll()
      // That switched to combat alone.
      applyGameSystemsSet(game.data, { swimming: { enabled: true } })
      game.engine.projectChanged()
      game.frame()
      expect(game.heroes()[0] === hero && hero.graphics.current === shown).toBe(true)
      game.engine.setRuntimeMode(false)
      game.engine.setRuntimeMode(true)
      game.frame()
      const next = game.heroes()[0] as Actor
      expect(next === hero).toBe(false)
      expect(next.graphics.current === shown).toBe(false)
      expect(next.graphics.current?.height).toBe(12)
    })

    await it('does nothing in a project that has not switched swimming on', async () => {
      const game = await play({ swimming: false })
      await game.door(1)
      expect(game.swims()).toStrictEqual([false])
    })
  })
}
