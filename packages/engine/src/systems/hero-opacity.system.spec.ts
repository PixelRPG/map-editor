/** The hero is see-through in front of what they use, in a played project. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Rectangle } from 'excalibur'
import { DialogueStateComponent, PlacementIdComponent } from '../components/index.ts'
import { DOM_AVAILABLE, open, place } from '../engine/played-project.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { EntityDefinition, Facing } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SEE_THROUGH_OPACITY } from './hero-opacity.system.ts'

/** A hero below a chest at (3, 2) that can be opened once, with pictures as high as `heights`. */
async function play(facing: Facing, heights = { hero: 56, chest: 16 }) {
  const game = await open()
  const { engine, data, maps } = game
  const define = (id: string, components: unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components } as unknown as EntityDefinition)
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  define('chest', [
    { type: 'collision' },
    { type: 'trigger', on: 'action-button', once: true },
    { type: 'actions', actions: [] },
  ])
  maps.room.objectPlacements = [place('spawn', 0), { ...place('chest', 3), tileY: 2 }]
  engine.projectChanged()
  await engine.loadMap('room', { keepRuntimeMode: false, spawnOverride: { tileX: 3, tileY: 3, facing } })
  engine.setRuntimeMode(true)
  game.frame(3)
  const chest = game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'chest') as Actor
  const hero = game.heroes()[0] as Actor
  const show = (actor: Actor, height: number) => actor.graphics.use(new Rectangle({ width: 16, height }))
  show(chest, heights.chest)
  show(hero, heights.hero)
  game.frame(1)
  return { ...game, chest, hero: () => game.heroes()[0] as Actor }
}

export default async () => {
  await describe('the hero in front of what they use', async () => {
    if (!DOM_AVAILABLE) return

    await it('is see-through below a chest, also once it is open', async () => {
      const game = await play('up')
      expect(game.hero().graphics.opacity).toBe(SEE_THROUGH_OPACITY)
    })

    await it('is not while a text is up, and is again after it', async () => {
      const game = await play('up')
      game.engine.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello!' } as never)
      game.frame(2)
      expect(game.hero().graphics.opacity).toBe(1)
      SessionState.unset(game.scene(), DialogueStateComponent)
      game.frame(2)
      expect(game.hero().graphics.opacity).toBe(SEE_THROUGH_OPACITY)
    })

    await it('is not below a counter that is drawn in front of them', async () => {
      const game = await play('up')
      game.chest.z = game.hero().z + 1
      game.frame(1)
      expect(game.hero().graphics.opacity).toBe(1)
    })

    await it('is not when looking away, nor in front of somebody as tall', async () => {
      expect((await play('down')).hero().graphics.opacity).toBe(1)
      expect((await play('up', { hero: 56, chest: 64 })).hero().graphics.opacity).toBe(1)
    })
  })
}
