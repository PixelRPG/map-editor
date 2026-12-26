/**
 * What touching an enemy that stands still costs in a played project: it is a
 * wall, so the hero never gets as near to it as to one that walks up to them.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import { TouchInputComponent } from '../components/index.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition, Facing } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const WAY: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
const EVERY_MS = 320
const FRAME_MS = 16

/** An enemy that stands on (3, 3), and a hero on `at`. */
async function play(at: readonly [number, number], others: { dragons?: number[]; hostile?: object } = {}) {
  Logger.getInstance().clearAppenders()
  const game = await open()
  const add = (id: string, components: unknown[]) =>
    applyEntityUpsert(game.data, { id, name: id, components } as EntityDefinition)
  add('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  add('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 6 },
    { type: 'stats', maxHp: 99 },
    { type: 'hurtbox' },
  ])
  add('dragon', [
    { type: 'hostile', behaviour: 'stationary', contactDamage: 1, attackEveryMs: EVERY_MS, ...others.hostile },
    { type: 'collision' },
  ])
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
  game.maps.room.objectPlacements = [
    { ...place('spawn', at[0]), tileY: at[1] },
    ...(others.dragons ?? [3]).map((x) => ({ ...place('dragon', x), id: `dragon-${x}`, tileY: 3 })),
  ]
  await game.engine.loadMap('room')
  game.engine.setRuntimeMode(true)
  game.frame(2)
  const hits: number[] = []
  let frame = 0
  game.engine.events.on(EngineEvent.DAMAGE_DEALT, () => void hits.push(frame))
  return {
    hits,
    hero: game.heroes()[0] as Actor,
    push(facing: Facing, frames: number, still = false) {
      const touch = SessionState.get(game.scene(), TouchInputComponent)
      if (!touch) throw new Error('nothing to steer with')
      const [moveX, moveY] = still ? [0, 0] : WAY[facing]
      for (const end = frame + frames; frame < end; frame++) {
        Object.assign(touch, { moveX, moveY })
        game.frame()
      }
      Object.assign(touch, { moveX: 0, moveY: 0 })
    },
  }
}

export default async () => {
  await describe('a hero who does nothing beside an enemy', async () => {
    if (!DOM_AVAILABLE) return

    await it('has five seconds from three hearts to none, also between two of them', async () => {
      for (const dragons of [[3], [1, 3]]) {
        const { hits, push } = await play([2, 3], {
          dragons,
          hostile: { behaviour: 'chase', attackEveryMs: undefined },
        })
        push('up', 500, true)
        const seconds = ((hits[2] - hits[0]) * FRAME_MS) / 1000
        expect([dragons.length, Math.round(seconds)]).toStrictEqual([dragons.length, 5])
        // Time to see it and to walk away.
        expect((hits[1] - hits[0]) * FRAME_MS >= 2000).toBe(true)
      }
    })
  })

  await describe('an enemy that stands still', async () => {
    if (!DOM_AVAILABLE) return

    await it('hurts whoever pushes against it, from every side and at its own pace', async () => {
      const sides = [
        ['right', [1, 3]],
        ['left', [5, 3]],
        ['down', [3, 1]],
        ['up', [3, 5]],
      ] as const
      for (const [facing, at] of sides) {
        const { hits, push } = await play(at)
        push(facing, 100)
        expect([facing, hits.length >= 3]).toStrictEqual([facing, true])
        expect((hits[1] - hits[0]) * FRAME_MS >= EVERY_MS).toBe(true)
      }
    })

    await it('hurts nobody who walks by one tile away', async () => {
      const { hits, hero, push } = await play([1, 2])
      push('right', 40)
      expect(hero.pos.x > 4 * 16).toBe(true)
      expect(hits).toStrictEqual([])
    })
  })
}
