/** The step of whoever hits, and the hero who falls: only the picture moves. */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor, EventEmitter, type ExcaliburGraphicsContext, Scene } from 'excalibur'
import { CombatSessionComponent } from '../components/combat-session.component.ts'
import { LungeComponent } from '../components/lunge.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { LUNGE_HOLD_MS, LUNGE_MS, LungeSystem } from './lunge.system.ts'

const TILE = 16

function rig({ reduced = false } = {}) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  SessionState.set(scene, new RuntimeModeComponent())
  const session = new CombatSessionComponent()
  SessionState.set(scene, session)
  const hero = new Actor({ x: 40, y: 40, width: TILE, height: 32 })
  hero.addComponent(new PlayerComponent())
  hero.addComponent(new PlayerActorComponent({}, 'left', 64, 'idle-left', 0))
  const enemy = new Actor({ x: 40, y: 70, width: TILE, height: TILE })
  scene.add(hero)
  scene.add(enemy)
  const mapResource = { mapData: { tileWidth: TILE, tileHeight: TILE } } as unknown as MapResource
  const system = new LungeSystem(mapResource, events, () => reduced)
  system.onInitialize(scene.world, scene)
  return {
    hero,
    enemy,
    system,
    end: () => SessionState.unset(scene, RuntimeModeComponent),
    step: (ms: number) => {
      session.nowMs += ms
      system.onUpdate(ms)
    },
    swing: () => events.emit(EngineEvent.ATTACK_SWUNG, { playerId: 'local' }),
    hit: (source: Actor, target: Actor) =>
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(target), amount: 1, source: named(source) }),
    lose: () => events.emit(EngineEvent.GAME_OVER, {}),
  }
}

/** How the picture of `actor` is moved before it is drawn. */
function drawn(actor: Actor): { x: number; y: number; turned: boolean } {
  const at = { x: 0, y: 0, turned: false }
  const ctx = {
    translate: (x: number, y: number) => {
      at.x += x
      at.y += y
    },
    rotate: () => {
      at.turned = true
    },
  }
  actor.graphics.onPreDraw?.(ctx as unknown as ExcaliburGraphicsContext, 16)
  // -0 is a way to the left or up that has none.
  return { x: at.x + 0, y: at.y + 0, turned: at.turned }
}

export default async () => {
  await describe('whoever hits', async () => {
    await it('is a short step ahead at once, stays there a moment and comes back; the feet do not move', async () => {
      const game = rig()
      game.hit(game.enemy, game.hero)
      const seen = [drawn(game.enemy).y]
      game.step(LUNGE_HOLD_MS)
      seen.push(drawn(game.enemy).y)
      game.step((LUNGE_MS - LUNGE_HOLD_MS) / 2)
      seen.push(drawn(game.enemy).y)
      game.step(LUNGE_MS)
      seen.push(drawn(game.enemy).y)
      // The hero stands above the enemy.
      expect(seen).toStrictEqual([-5, -5, -2, 0])
      expect([game.enemy.pos.x, game.enemy.pos.y, game.enemy.has(LungeComponent)]).toStrictEqual([40, 70, false])
    })

    await it('is the hero with each swing, the way they look, also when it meets nobody', async () => {
      const game = rig()
      game.swing()
      expect(drawn(game.hero)).toStrictEqual({ x: -5, y: 0, turned: false })
      game.hit(game.hero, game.enemy)
      // Still the way they look, and not toward the enemy below.
      expect([drawn(game.hero).x, drawn(game.enemy).y]).toStrictEqual([-5, 0])
    })

    await it('begins anew with the next hit', async () => {
      const game = rig()
      game.hit(game.enemy, game.hero)
      game.step(LUNGE_MS - 10)
      game.hit(game.enemy, game.hero)
      game.step(LUNGE_HOLD_MS)
      expect(drawn(game.enemy).y).toBe(-5)
    })

    await it('stands still with reduced motion', async () => {
      const game = rig({ reduced: true })
      game.hit(game.enemy, game.hero)
      game.swing()
      expect([drawn(game.enemy).y, drawn(game.hero).x]).toStrictEqual([0, 0])
    })

    await it('is back when the run ends in the middle', async () => {
      const game = rig()
      game.hit(game.enemy, game.hero)
      game.end()
      expect([drawn(game.enemy).y, game.enemy.has(LungeComponent)]).toStrictEqual([0, false])
    })
  })

  await describe('a hero whose hearts are gone', async () => {
    await it('lies down until the run ends, and whoever did it stays a step ahead', async () => {
      const game = rig()
      game.swing()
      game.hit(game.enemy, game.hero)
      game.lose()
      // The world stands still: nobody updates any more.
      expect([drawn(game.hero).turned, drawn(game.hero).x, drawn(game.enemy).y]).toStrictEqual([true, 0, -5])
      game.end()
      expect(drawn(game.hero).turned).toBe(false)
    })
  })
}
