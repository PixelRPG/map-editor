/**
 * Whole fights against an enemy that stands, the way somebody plays them:
 * walk up to it, swing, and step after it when a swing goes through.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import { PlacementIdComponent, StatsRuntimeComponent, TouchInputComponent } from '../components/index.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition, Facing } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const MIDDLE = 5
const HP = 8
const WAY: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
const TILE = 16

/** A guard in the middle of an open map and a hero one tile before it, `aside` px off its line, looking `facing`. */
async function play(facing: Facing, aside: number, edge = false) {
  Logger.getInstance().clearAppenders()
  const [dx, dy] = WAY[facing]
  const game = await open((maps) => {
    maps.room.columns = maps.room.rows = 2 * MIDDLE + 1
  })
  const add = (definition: unknown) => applyEntityUpsert(game.data, definition as EntityDefinition)
  add({ id: 'spawn', name: 'spawn', components: [{ type: 'spawn-point', spawnId: 'player' }] })
  add({
    id: 'h1',
    name: 'hero',
    components: [
      { type: 'visual', spriteSetId: 'none', spriteId: 0 },
      { type: 'movement', tilesPerSec: 6 },
      { type: 'weapon', damage: 1, reachTiles: 1, swingMs: 250, knockbackTiles: 0.5 },
    ],
  })
  add({
    id: 'guard',
    name: 'guard',
    components: [
      { type: 'stats', maxHp: HP },
      { type: 'hostile', behaviour: 'stationary', aggroTiles: 4, contactDamage: 0, respawn: false },
      { type: 'hurtbox' },
      { type: 'collision' },
    ],
  })
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
  // With its back to the edge of the map the guard cannot be pushed any further.
  const [x, y] = edge ? [MIDDLE + dx * MIDDLE, MIDDLE + dy * MIDDLE] : [MIDDLE, MIDDLE]
  game.maps.room.objectPlacements = [
    { ...place('spawn', x - dx), tileY: y - dy },
    { ...place('guard', x), tileY: y },
  ]
  await game.engine.loadMap('room')
  game.engine.setRuntimeMode(true)
  game.frame(2)
  const hero = game.heroes()[0] as Actor
  hero.pos.x += dx === 0 ? aside : 0
  hero.pos.y += dy === 0 ? aside : 0
  const guard = () => game.entities().find((e) => e.get(PlacementIdComponent)?.id === 'guard')
  const press = (what: Partial<TouchInputComponent>, frames: number) => {
    const touch = SessionState.get(game.scene(), TouchInputComponent)
    if (!touch) throw new Error('nothing to touch')
    for (let i = 0; i < frames; i++) {
      Object.assign(touch, what)
      game.frame()
    }
    Object.assign(touch, { moveX: 0, moveY: 0, attackHeld: false })
  }
  return {
    guard,
    hp: () => guard()?.get(StatsRuntimeComponent)?.hp ?? 0,
    walk: (frames: number) => press({ moveX: dx, moveY: dy }, frames),
    swing() {
      press({ attackHeld: true }, 1)
      game.frame(24)
    },
  }
}

/** `H` a swing that hit, `-` one that did not, after which the hero steps closer. */
async function fight(facing: Facing, aside: number, edge = false): Promise<string> {
  const game = await play(facing, aside, edge)
  game.walk(20)
  let swings = ''
  while (game.guard() && swings.length < 3 * HP) {
    const before = game.hp()
    game.swing()
    const hit = game.hp() < before
    swings += hit ? 'H' : '-'
    if (!hit) game.walk(8)
  }
  return swings
}

export default async () => {
  await describe('a fight with an enemy that stands', async () => {
    if (!DOM_AVAILABLE) return

    // The hero's feet are stopped by the tile of the guard up to 14 px off its line, 12 from the side.
    for (const facing of ['right', 'left', 'down', 'up'] as const) {
      await it(`is won ${facing}ward, however far off its line the hero stands`, async () => {
        for (const aside of [-10, -7, -4, 0, 4, 7, 10]) {
          const swings = await fight(facing, aside)
          expect([aside, swings.replaceAll('-', '').length]).toStrictEqual([aside, HP])
          // What went through is hit after one step.
          expect([aside, swings.startsWith('H'), swings.includes('--')]).toStrictEqual([aside, true, false])
        }
      })
    }

    await it('is won against one that has nowhere to go', async () => {
      for (const facing of ['right', 'left', 'down', 'up'] as const) {
        for (const aside of [-7, 0, 7]) expect(await fight(facing, aside, true)).toBe('H'.repeat(HP))
      }
    })

    await it('throws the guard straight, so it stays on its line', async () => {
      const game = await play('right', 6)
      game.walk(20)
      game.swing()
      const { pos } = game.guard() as Actor
      expect([pos.y, pos.x > (MIDDLE + 0.9) * TILE]).toStrictEqual([(MIDDLE + 0.5) * TILE, true])
    })
  })
}
