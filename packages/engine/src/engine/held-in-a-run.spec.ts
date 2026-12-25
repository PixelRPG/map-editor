/** An enemy that stands right on the hero, in a place with one way out. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import { PlacementIdComponent, TouchInputComponent } from '../components/index.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const TILE = 16

/** The hero on (0, 1): the edge at their left, chests above and at their right, a beet on the way out below. */
async function play() {
  Logger.getInstance().clearAppenders()
  const game = await open()
  const add = (definition: unknown) => applyEntityUpsert(game.data, definition as EntityDefinition)
  add({ id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] })
  add({
    id: 'h1',
    name: 'hero',
    components: [
      { type: 'visual', spriteSetId: 'none', spriteId: 0 },
      { type: 'movement', tilesPerSec: 6 },
      { type: 'stats', maxHp: 6 },
      { type: 'hurtbox' },
      { type: 'invulnerable', afterHitMs: 800 },
    ],
  })
  add({ id: 'chest', name: 'chest', components: [{ type: 'collision' }] })
  add({
    id: 'beet',
    name: 'beet',
    components: [
      { type: 'stats', maxHp: 3 },
      { type: 'hostile', behaviour: 'stationary', aggroTiles: 4, contactDamage: 1, respawn: false },
      { type: 'hurtbox' },
      { type: 'collision' },
    ],
  })
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
  game.maps.room.objectPlacements = [
    { ...place('spawn', 0), tileY: 1 },
    place('above', 0, 'chest'),
    { ...place('beside', 1, 'chest'), tileY: 1 },
    { ...place('beet', 0), tileY: 2 },
  ]
  await game.engine.loadMap('room')
  game.engine.setRuntimeMode(true)
  game.frame(2)
  const hero = game.heroes()[0] as Actor
  const beet = game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'beet') as Actor
  return {
    ...game,
    row: () => actorFoot(hero).y / TILE,
    jumpOnHero() {
      const { x, y } = actorFoot(hero)
      beet.pos.x = x
      beet.pos.y = y
      game.frame()
    },
    walk(moveY: number, frames: number) {
      const touch = SessionState.get(game.scene(), TouchInputComponent) as TouchInputComponent
      for (let i = 0; i < frames; i++) {
        Object.assign(touch, { moveX: 0, moveY })
        game.frame()
      }
      Object.assign(touch, { moveX: 0, moveY: 0 })
    },
  }
}

export default async () => {
  await describe('an enemy on top of the hero', async () => {
    if (!DOM_AVAILABLE) return

    await it('blocks the way while it stands beside them', async () => {
      const game = await play()
      game.walk(1, 40)
      expect(game.row()).toBeLessThan(2)
    })

    await it('lets them walk away, and is in the way again once they are off it', async () => {
      const game = await play()
      game.jumpOnHero()
      game.walk(1, 40)
      const away = game.row()
      expect(away).toBeGreaterThan(3)
      game.walk(-1, 40)
      expect(game.row()).toBeGreaterThan(2)
    })
  })
}
