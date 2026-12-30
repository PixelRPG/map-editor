/**
 * The streak of a swing and the blink of a hit: where they are, how long they
 * last, what reduced motion leaves of them, and that a figure keeps its picture.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor, EventEmitter, Graphic, Scene } from 'excalibur'
import { CombatSessionComponent } from '../components/combat-session.component.ts'
import { HitBlinkComponent } from '../components/hit-blink.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { InvulnerableUntilComponent } from '../components/invulnerable-until.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { SwingArcComponent } from '../components/swing-arc.component.ts'
import type { WeaponComponent } from '../components/weapon.component.ts'
import { weaponSpec } from '../entity/specs/weapon.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorSpawnPosition, footOffsetY } from '../services/actor-tile.ts'
import { drawnBackMs } from '../services/hit-step.ts'
import { arcExtent, arcPixels, STILL_STEP, SWING_STEPS } from '../services/swing-arc.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { ARC_MS, BLINK_HALF_MS, HERO_BLINK_HALF_MS, HitEffectSystem } from './hit-effect.system.ts'

/** A picture that needs no canvas, which Node has not. */
class Picture extends Graphic {
  protected _drawImage(): void {}
  clone(): Picture {
    return this
  }
}

const TILE = 16
const SWING_MS = 250
const FACINGS: readonly Facing[] = ['up', 'down', 'left', 'right']

function rig({ facing = 'right' as Facing, height = 16, reduced = false } = {}) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  SessionState.set(scene, new RuntimeModeComponent())
  const session = new CombatSessionComponent()
  SessionState.set(scene, session)
  const foot = footOffsetY(height)
  const at = actorSpawnPosition(4, 4, foot, TILE, TILE)
  const hero = new Actor({ x: at.x, y: at.y, width: TILE, height, z: 50 })
  hero.addComponent(new PlayerComponent())
  hero.addComponent(new PlayerActorComponent({}, facing, 64, `idle-${facing}`, foot))
  hero.addComponent(
    weaponSpec.build({ type: 'weapon', damage: 1, reachTiles: 1, swingMs: SWING_MS }, {} as never) as WeaponComponent,
  )
  scene.add(hero)
  const enemy = new Actor({ x: 110, y: 100, width: TILE, height: TILE })
  enemy.addComponent(new HostileComponent('stationary', 1, 0, 1000, 0, false, 0))
  scene.add(enemy)
  const mapResource = { mapData: { tileWidth: TILE, tileHeight: TILE } } as unknown as MapResource
  const system = new HitEffectSystem(mapResource, events, () => reduced)
  system.onInitialize(scene.world, scene)
  const step = (ms: number) => {
    session.nowMs += ms
    system.onUpdate(ms)
  }
  return {
    scene,
    hero,
    enemy,
    system,
    step,
    swing: () => events.emit(EngineEvent.ATTACK_SWUNG, { playerId: 'local' }),
    hit: (target: Actor = enemy, source: Actor = hero) =>
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount: 1, source: named(source) }),
    arcs: () => scene.entities.filter((e) => e.has(SwingArcComponent)) as Actor[],
  }
}

export default async () => {
  await describe('the streak of a swing', async () => {
    await it('lies in front of the feet in all four directions', async () => {
      const middle: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
      for (const facing of FACINGS) {
        const extent = arcExtent(20)
        for (let step = 0; step <= STILL_STEP; step++) {
          const pixels = arcPixels(facing, 20, step)
          expect(pixels.length > 10).toBe(true)
          const [dx, dy] = middle[facing]
          // All of it on the side the hero looks to, inside the picture.
          expect(pixels.every(({ x, y }) => (x + 0.5 - extent) * dx + (y + 0.5 - extent) * dy > 0)).toBe(true)
          expect(pixels.every(({ x, y }) => x >= 0 && y >= 0 && x < extent * 2 && y < extent * 2)).toBe(true)
        }
        const still = arcPixels(facing, 20, STILL_STEP).filter(({ edge }) => !edge)
        const tip = Math.max(
          ...still.map(({ x, y }) => (x + 0.5 - extent) * dxOf(facing) + (y + 0.5 - extent) * dyOf(facing)),
        )
        // As far as an enemy can be hit: a tile and a half from the feet.
        expect(tip > 20 && tip <= 24).toBe(true)
      }
    })

    await it('is to the left what it is to the right in a mirror', async () => {
      const width = arcExtent(20) * 2
      const at = (facing: Facing, step: number, isMirrored: boolean) =>
        arcPixels(facing, 20, step)
          .map(({ x, y, edge }) => `${isMirrored ? width - 1 - x : x},${y},${edge}`)
          .sort()
      for (let step = 0; step <= STILL_STEP; step++)
        expect(at('left', step, true)).toStrictEqual(at('right', step, false))
    })

    await it('is at the feet of the picture the hero has, and goes with them', async () => {
      for (const height of [16, 24]) {
        const game = rig({ height })
        game.swing()
        const [arc] = game.arcs()
        expect([arc.pos.x, arc.pos.y]).toStrictEqual([4.5 * TILE, 4.5 * TILE])
        game.hero.pos.x += 3
        game.step(16)
        expect(arc.pos.x).toBe(4.5 * TILE + 3)
      }
    })

    await it('goes over everybody, but behind a hero who looks away', async () => {
      for (const facing of FACINGS) {
        const game = rig({ facing })
        game.swing()
        expect(game.arcs()[0].z > game.hero.z).toBe(facing !== 'up')
      }
    })

    await it('sweeps once the hero has drawn back, is gone after a moment, and a new swing begins a new one', async () => {
      const game = rig()
      game.swing()
      const now = () => game.arcs().map((arc) => arc.get(SwingArcComponent).step)
      const back = drawnBackMs(SWING_MS)
      const steps = [...now()]
      for (const ms of [back + 1, (ARC_MS - back) / SWING_STEPS, (ARC_MS - back) / SWING_STEPS]) {
        game.step(ms)
        steps.push(...now())
      }
      // Nothing of it while the hero draws back.
      expect(steps).toStrictEqual([-1, 0, 1, 2])
      game.swing()
      expect(now()).toStrictEqual([-1])
      game.step(ARC_MS)
      expect(game.arcs()).toHaveLength(0)
    })

    await it('is one still picture with reduced motion', async () => {
      const game = rig({ reduced: true })
      game.swing()
      const seen = new Set<number>()
      for (let ms = 0; ms < ARC_MS - 16; ms += 16) {
        seen.add(game.arcs()[0].get(SwingArcComponent).step)
        game.step(16)
      }
      expect([...seen]).toStrictEqual([STILL_STEP])
      game.step(ARC_MS)
      expect(game.arcs()).toHaveLength(0)
    })
  })

  await describe('an enemy that is hit', async () => {
    /** What its opacity does in the time of two blinks and a bit. */
    const watch = (game: ReturnType<typeof rig>) => {
      const seen: number[] = []
      for (let ms = 0; ms < BLINK_HALF_MS * 5; ms += 10) {
        game.step(10)
        if (seen.at(-1) !== game.enemy.graphics.opacity) seen.push(game.enemy.graphics.opacity)
      }
      return seen
    }

    await it('blinks twice, and keeps the picture its walk gave it', async () => {
      const game = rig()
      const walking = new Picture({ width: 16, height: 16 })
      game.enemy.graphics.use(walking)
      game.hit()
      const [away, there, ...rest] = watch(game)
      expect(away < 0.5 && there === 1).toBe(true)
      expect(rest).toStrictEqual([away, 1])
      expect(game.enemy.graphics.current === walking).toBe(true)
      expect(game.enemy.has(HitBlinkComponent)).toBe(false)
    })

    await it('is one still picture with reduced motion', async () => {
      const game = rig({ reduced: true })
      game.hit()
      const seen = watch(game)
      expect(seen).toHaveLength(2)
      expect(seen[0] < 1 && seen[1] === 1).toBe(true)
    })

    await it('is all there again when the run ends in the middle, also a hero without a moment of grace', async () => {
      const game = rig()
      game.hit()
      game.hit(game.hero)
      game.swing()
      game.step(10)
      expect([game.enemy.graphics.opacity < 1, game.hero.graphics.opacity]).toStrictEqual([
        true,
        game.enemy.graphics.opacity,
      ])
      SessionState.unset(game.scene, RuntimeModeComponent)
      expect([game.enemy.graphics.opacity, game.hero.graphics.opacity, game.arcs().length]).toStrictEqual([1, 1, 0])
    })
  })

  await describe('a friend or an enemy that hits', async () => {
    await it('has a still streak of its own with reduced motion, and none otherwise', async () => {
      const count = (reduced: boolean) => {
        const game = rig({ reduced })
        game.swing()
        game.hit(game.hero, game.enemy)
        const arcs = game.arcs().map((arc) => arc.get(SwingArcComponent))
        return arcs.map(({ hitter, facing }) => `${hitter === game.hero ? 'hero' : 'enemy'} ${facing}`)
      }
      expect(count(false)).toStrictEqual(['hero right'])
      // The enemy stands right of and below the hero.
      expect(count(true)).toStrictEqual(['hero right', 'enemy left'])
    })
  })

  await describe('the hero whom nothing hurts for a moment', async () => {
    const factors = (reduced: boolean) => {
      const game = rig({ reduced })
      game.hero.addComponent(new InvulnerableUntilComponent(6 * HERO_BLINK_HALF_MS))
      const seen: number[] = []
      for (let i = 0; i < 7; i++) {
        game.step(i === 0 ? 1 : HERO_BLINK_HALF_MS)
        seen.push(game.hero.graphics.opacity)
      }
      return { ...game, seen }
    }

    await it('blinks until it is over, and is there then', async () => {
      const { seen } = factors(false)
      expect(seen.map((factor) => factor < 1)).toStrictEqual([true, false, true, false, true, false, false])
      expect(Math.min(...seen) > 0.2).toBe(true)
    })

    await it('is one still picture with reduced motion', async () => {
      const { seen } = factors(true)
      expect(new Set(seen.slice(0, 6)).size).toBe(1)
      expect([seen[0] < 1, seen[6]]).toStrictEqual([true, 1])
    })

    await it('does not blink when no hit came before it', async () => {
      const game = rig()
      game.hero.addComponent(new InvulnerableUntilComponent(6 * HERO_BLINK_HALF_MS, false))
      const seen = new Set<number>()
      for (let i = 0; i < 14; i++) {
        game.step(HERO_BLINK_HALF_MS / 2)
        seen.add(game.hero.graphics.opacity)
      }
      expect([...seen]).toStrictEqual([1])
    })

    await it('is there again when it ends before its time', async () => {
      const { hero, step } = factors(true)
      hero.addComponent(new InvulnerableUntilComponent(1e6), true)
      step(1)
      expect(hero.graphics.opacity < 1).toBe(true)
      hero.removeComponent(InvulnerableUntilComponent, true)
      expect(hero.graphics.opacity).toBe(1)
    })
  })
}

function dxOf(facing: Facing): number {
  return facing === 'left' ? -1 : facing === 'right' ? 1 : 0
}
function dyOf(facing: Facing): number {
  return facing === 'up' ? -1 : facing === 'down' ? 1 : 0
}
