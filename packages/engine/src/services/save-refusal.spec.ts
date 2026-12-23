/** When a save may not be taken, and which reason is given. */

import { describe, expect, it } from '@gjsify/unit'
import { Entity, Scene } from 'excalibur'
import { ActionRunComponent } from '../components/action-run.component.ts'
import { InventoryComponent } from '../components/inventory.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { SaveRefusal, saveRefusal } from './save-refusal.ts'

const me = { isGuest: false, localPlayerId: 'me' }

function sceneWith(hp: number | null, blocking: boolean | null, owner = 'me'): Scene {
  const scene = new Scene()
  const hero = new Entity([new PlayerComponent(), new InventoryComponent(owner)])
  if (hp !== null) hero.addComponent(new StatsRuntimeComponent(hp, 5, 1, 0, 10))
  scene.world.add(hero)
  if (blocking !== null) scene.world.add(new Entity([new ActionRunComponent([], blocking, 'auto', 'me')]))
  return scene
}

export default async () => {
  await describe('save refusal', async () => {
    await it('lets a save be taken at rest, with or without hit points in the game', async () => {
      expect(saveRefusal(sceneWith(1, null), me)).toBe(null)
      expect(saveRefusal(sceneWith(null, null), me)).toBe(null)
      expect(saveRefusal(new Scene(), me)).toBe(null)
      expect(saveRefusal(sceneWith(1, false), me)).toBe(null)
    })

    await it('names the reason, the lasting one first', async () => {
      expect(saveRefusal(sceneWith(1, true), me)).toBe(SaveRefusal.Busy)
      expect(saveRefusal(sceneWith(0, null), me)).toBe(SaveRefusal.Defeated)
      expect(saveRefusal(sceneWith(0, true), me)).toBe(SaveRefusal.Defeated)
      expect(saveRefusal(sceneWith(0, true), { ...me, isGuest: true })).toBe(SaveRefusal.Guest)
    })

    await it('does not mind the hit points of another player', async () => {
      expect(saveRefusal(sceneWith(0, null, 'ana'), me)).toBe(null)
    })
  })
}
