/**
 * Whole fights against an enemy that stands, the way somebody plays them:
 * walk up to it, swing, and step after it when a swing goes through.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import {
  PlacementIdComponent,
  PlayerActorComponent,
  StatsRuntimeComponent,
  TouchInputComponent,
} from '../components/index.ts'
import { withAbility } from '../entity/abilities.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { ComponentData, EntityDefinition, Facing } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const MIDDLE = 5
const HP = 4
const WAY: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
const TILE = 16
const GUARD: readonly ComponentData[] = [
  { type: 'stats', maxHp: HP },
  { type: 'hostile', behaviour: 'stationary', aggroTiles: 4, contactDamage: 0, respawn: false },
  { type: 'hurtbox' },
  { type: 'collision' },
]

/** A guard in the middle of an open map and a hero one tile before it, `aside` px off its line, looking `facing`. */
async function play(facing: Facing, aside: number, edge = false, components: readonly ComponentData[] = GUARD) {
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
    components,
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
    facing: () => hero.get(PlayerActorComponent)?.facing,
    look(facing: Facing) {
      const player = hero.get(PlayerActorComponent)
      if (player) player.facing = facing
    },
    farther(tiles: number) {
      hero.pos.x -= dx * tiles * TILE
      hero.pos.y -= dy * tiles * TILE
      game.frame(2)
    },
    swingWalking(moveX: number, moveY: number) {
      press({ moveX, moveY, attackHeld: true }, 1)
      game.frame(5)
    },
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
    // Each a test of its own: a whole fight is many frames, and a slow machine has five seconds for a test.
    for (const facing of ['right', 'left', 'down', 'up'] as const) {
      for (const aside of [-10, -6, 0, 6, 10]) {
        await it(`is won ${facing}ward, ${aside} px off its line`, async () => {
          const swings = await fight(facing, aside)
          expect(swings.replaceAll('-', '').length).toBe(HP)
          // What went through is hit after one step.
          expect([swings.startsWith('H'), swings.includes('--')]).toStrictEqual([true, false])
        })
      }
      await it(`is won ${facing}ward against one that has nowhere to go`, async () => {
        for (const aside of [-7, 7]) expect(await fight(facing, aside, true)).toBe('H'.repeat(HP))
      })
    }

    await it('is won against a person who was given nothing but “Enemy”', async () => {
      const person = [{ type: 'npc-route', behavior: 'route' }, { type: 'collision' }]
      const { hostile } = BUILT_IN_COMPONENT_SPECS
      const game = await play('right', 0, false, withAbility(person, hostile, BUILT_IN_COMPONENT_SPECS))
      game.walk(20)
      let swings = 0
      for (; game.guard() && swings < 9; swings++) {
        game.swing()
        game.walk(8)
      }
      expect([game.guard(), swings < 9]).toStrictEqual([undefined, true])
    })

    for (const looks of ['up', 'down', 'left'] as const) {
      await it(`hits the guard on the right by the button, though the hero looks ${looks}`, async () => {
        const game = await play('right', 0)
        game.walk(20)
        game.look(looks)
        game.swing()
        expect([game.hp(), game.facing()]).toStrictEqual([HP - 1, 'right'])
      })
    }

    await it('does not turn a hero who walks away', async () => {
      const game = await play('right', 0)
      game.walk(20)
      game.swingWalking(-1, 0)
      expect([game.hp(), game.facing()]).toStrictEqual([HP, 'left'])
    })

    await it('leaves a hero as they look who has nobody in reach', async () => {
      const game = await play('right', 0)
      game.look('up')
      game.farther(3)
      game.swing()
      expect([game.hp(), game.facing()]).toStrictEqual([HP, 'up'])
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
