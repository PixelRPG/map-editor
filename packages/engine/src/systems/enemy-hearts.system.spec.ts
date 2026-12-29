/** The hearts over an enemy that was hit: drawn over it, for a moment, and gone with it. */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor, Color, type Engine, EventEmitter, Scene, type ScreenElement, type Vector } from 'excalibur'
import { CombatSessionComponent } from '../components/combat-session.component.ts'
import { HostileComponent } from '../components/hostile.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EnemyHeartsSystem, HEARTS_SHOWN_MS } from './enemy-hearts.system.ts'

/** Drawing needs a canvas; the Node leg has none, so it skips. */
const DOM_AVAILABLE = typeof document !== 'undefined'

function rig(hp = 3) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  const screen = {
    resolution: { width: 360, height: 640 },
    pixelRatio: 1,
    contentAreaOffset: { x: 0, y: 0 },
    worldToScreenCoordinates: (at: Vector) => at,
  }
  scene.engine = { screen, stats: { currFrame: { actors: { killed: 0 } } } } as unknown as Engine
  applyRuntimeMode(scene, true)
  const session = new CombatSessionComponent()
  SessionState.set(scene, session)
  const system = new EnemyHeartsSystem(events)
  system.onInitialize(scene.world, scene)
  const enemy = new Actor({ x: 180, y: 200, width: 32, height: 32, color: Color.Red })
  enemy.addComponent(new HostileComponent('stationary', 1, 0, 1000, 0, false, 0))
  enemy.addComponent(new StatsRuntimeComponent(hp, hp, 1, 0, 10))
  scene.add(enemy)
  return {
    scene,
    enemy,
    hit: () => {
      enemy.get(StatsRuntimeComponent).hp -= 1
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(enemy), amount: 1 })
    },
    step: (ms: number) => {
      session.nowMs += ms
      system.onUpdate(ms)
    },
    hearts: () =>
      scene.world.entityManager.entities.find((e) => e.name === 'enemy-hearts' && e.isActive) as
        | ScreenElement
        | undefined,
  }
}

export default async () => {
  await describe('the hearts over an enemy that was hit', async () => {
    await it('stand over it, go with it, and are gone after a moment', async () => {
      if (!DOM_AVAILABLE) return
      const game = rig()
      game.step(16)
      expect(game.hearts()).toBeUndefined()
      game.hit()
      game.step(16)
      const { pos, graphics } = game.hearts() as ScreenElement
      const { width, height } = graphics.localBounds
      expect([pos.x + width / 2, pos.y + height]).toStrictEqual([180, 184])
      game.enemy.pos.x += 10
      game.step(16)
      expect(pos.x + width / 2).toBe(190)
      game.step(HEARTS_SHOWN_MS)
      expect(game.hearts()).toBeUndefined()
    })

    await it('stay up with the next hit, and only a hit draws them anew', async () => {
      if (!DOM_AVAILABLE) return
      const game = rig()
      game.hit()
      game.step(16)
      const first = game.hearts()?.graphics.current
      game.step(HEARTS_SHOWN_MS - 100)
      expect(game.hearts()?.graphics.current).toBe(first)
      game.hit()
      game.step(200)
      expect(game.hearts() !== undefined && game.hearts()?.graphics.current !== first).toBe(true)
    })

    await it('are not there for one heart, and are gone with the enemy and with the run', async () => {
      if (!DOM_AVAILABLE) return
      const weak = rig(1)
      weak.hit()
      weak.step(16)
      expect(weak.hearts()).toBeUndefined()
      const beaten = rig()
      beaten.hit()
      beaten.step(16)
      beaten.scene.world.remove(beaten.enemy, false)
      expect(beaten.hearts()).toBeUndefined()
      const stopped = rig()
      stopped.hit()
      stopped.step(16)
      applyRuntimeMode(stopped.scene, false)
      expect(stopped.hearts()).toBeUndefined()
    })
  })
}
