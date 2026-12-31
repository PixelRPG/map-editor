/** The step of whoever hits, and the hero who falls: only the picture moves. */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor, EventEmitter, type ExcaliburGraphicsContext, Graphic, Scene } from 'excalibur'
import { CombatSessionComponent } from '../components/combat-session.component.ts'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { LungeComponent } from '../components/lunge.component.ts'
import { OutfitComponent } from '../components/outfit.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { WeaponComponent } from '../components/weapon.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { Facing } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { drawnSprite } from '../services/drawn-sprite.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { FigureLayersSystem } from './figure-layers.system.ts'
import { LUNGE_MS, LungeSystem } from './lunge.system.ts'

const TILE = 16
const SWING_MS = 400
/** When whoever hits has drawn back, and when they are out there. */
const BACK_MS = 40
const OUT_MS = 90

/** It points up to the left. */
const SPOON = ['##....', '###...', '.##...', '...#..', '....#.', '.....#']

/** Counts how often it is drawn. */
class Can extends Graphic {
  public drawn = 0
  public draw(): void {
    this.drawn++
  }
  protected _drawImage(): void {}
  clone(): Can {
    return this
  }
}

function rig({ reduced = false, facing = 'left' as Facing } = {}) {
  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  SessionState.set(scene, new RuntimeModeComponent())
  const session = new CombatSessionComponent()
  SessionState.set(scene, session)
  const hero = new Actor({ x: 40, y: 40, width: TILE, height: 32 })
  hero.addComponent(new PlayerComponent())
  hero.addComponent(new PlayerActorComponent({}, facing, 64, `idle-${facing}`, 0))
  hero.addComponent(new WeaponComponent(1, 1, SWING_MS, 0))
  const enemy = new Actor({ x: 40, y: 70, width: TILE, height: TILE })
  scene.add(hero)
  scene.add(enemy)
  const mapResource = { mapData: { tileWidth: TILE, tileHeight: TILE } } as unknown as MapResource
  const can = new Can({ width: TILE, height: TILE })
  const system = new LungeSystem(
    mapResource,
    events,
    () => reduced,
    'local',
    (id) => (id === 'can' ? can : id === 'spoon' ? Object.assign(drawnSprite(SPOON), { draw: nothing }) : undefined),
  )
  new FigureLayersSystem().onInitialize(scene.world, scene)
  system.onInitialize(scene.world, scene)
  return {
    hero,
    enemy,
    can,
    hold: (id: string) => hero.addComponent(new EquippedHandComponent(id, 1, SWING_MS, 0)),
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

const nothing = () => {}
const CONTEXT = {
  save: nothing,
  restore: nothing,
  translate: nothing,
  rotate: nothing,
  scale: nothing,
} as unknown as ExcaliburGraphicsContext

/** How the picture of `actor` is moved before it is drawn. */
function drawn(actor: Actor): { x: number; y: number; turned: boolean } {
  const at = { x: 0, y: 0, turned: false }
  let depth = 0
  const ctx = {
    save: () => void depth++,
    restore: () => void depth--,
    scale: nothing,
    // Not what is moved for the thing in the hand alone.
    translate: (x: number, y: number) => {
      if (depth > 0) return
      at.x += x
      at.y += y
    },
    rotate: () => {
      if (depth === 0) at.turned = true
    },
  }
  actor.graphics.onPreDraw?.(ctx as unknown as ExcaliburGraphicsContext, 16)
  // -0 is a way to the left or up that has none.
  return { x: at.x + 0, y: at.y + 0, turned: at.turned }
}

/** What is drawn after the picture of `actor`. */
function after(actor: Actor): void {
  actor.graphics.onPostDraw?.(CONTEXT, 16)
}

export default async () => {
  await describe('whoever hits', async () => {
    await it('draws back, pushes ahead and comes back; the feet do not move', async () => {
      const game = rig()
      game.hit(game.enemy, game.hero)
      const seen = [drawn(game.enemy).y]
      for (const ms of [BACK_MS, OUT_MS - BACK_MS, 65, LUNGE_MS]) {
        game.step(ms)
        seen.push(drawn(game.enemy).y)
      }
      // The hero stands above the enemy.
      expect(seen).toStrictEqual([0, 2, -5, -2, 0])
      expect([game.enemy.pos.x, game.enemy.pos.y, game.enemy.has(LungeComponent)]).toStrictEqual([40, 70, false])
    })

    await it('is the hero with each swing, the way they look, also when it meets nobody', async () => {
      const game = rig()
      game.swing()
      game.step(OUT_MS)
      expect(drawn(game.hero)).toStrictEqual({ x: -5, y: 0, turned: false })
      game.hit(game.hero, game.enemy)
      // Still the way they look, and not toward the enemy below.
      expect([drawn(game.hero).x, drawn(game.enemy).y]).toStrictEqual([-5, 0])
    })

    await it('takes as long as the swing of the hero', async () => {
      const game = rig()
      game.swing()
      game.step(SWING_MS - 60)
      expect(drawn(game.hero).x < 0).toBe(true)
      game.step(60)
      expect([drawn(game.hero).x, game.hero.has(LungeComponent)]).toStrictEqual([0, false])
    })

    await it('has in the hand what the hero holds, before them or behind, and only meanwhile', async () => {
      for (const facing of ['up', 'down', 'left', 'right'] as const) {
        const game = rig({ facing })
        game.hold('can')
        game.swing()
        game.step(OUT_MS)
        drawn(game.hero)
        const isBehind = game.can.drawn
        after(game.hero)
        expect([facing, isBehind, game.can.drawn]).toStrictEqual([facing, facing === 'up' ? 1 : 0, 1])
        game.step(SWING_MS)
        expect([game.hero.graphics.onPreDraw ?? null, game.hero.graphics.onPostDraw]).toStrictEqual([null, null])
      }
    })

    await it('has in the hand of an enemy what their author gave them, on the side they hit to', async () => {
      const game = rig()
      game.enemy.addComponent(new OutfitComponent({ hand: 'can' }))
      game.hit(game.enemy, game.hero)
      game.step(OUT_MS)
      // The hero is above the enemy, so it is behind them.
      drawn(game.enemy)
      expect([game.can.drawn, game.enemy.get(LungeComponent)?.facing]).toStrictEqual([1, 'up'])
      game.step(LUNGE_MS)
      expect(game.enemy.graphics.onPreDraw ?? null).toBeNull()
    })

    await it('turns a long thing with its far end away from them', async () => {
      if (typeof document === 'undefined') return
      const turns: number[] = []
      const ctx = { ...CONTEXT, rotate: (turn: number) => turns.push(Math.round((turn * 180) / Math.PI)) }
      for (const facing of ['right', 'left'] as const) {
        const game = rig({ facing })
        game.hold('spoon')
        game.swing()
        game.step(OUT_MS)
        game.hero.graphics.onPostDraw?.(ctx as unknown as ExcaliburGraphicsContext, 16)
      }
      // From up to the left to 35 degrees past the front, and the same in a mirror.
      expect(turns).toStrictEqual([170, -170])
    })

    await it('has nothing in an empty hand, nor for a thing without a picture', async () => {
      const things = (itemId?: string) => {
        const game = rig()
        if (itemId) game.hold(itemId)
        game.swing()
        let drawn = 0
        const ctx = { ...CONTEXT, save: () => void drawn++ } as unknown as ExcaliburGraphicsContext
        game.hero.graphics.onPreDraw?.(ctx, 16)
        game.hero.graphics.onPostDraw?.(ctx, 16)
        return drawn
      }
      expect([things(), things('stick'), things('can')]).toStrictEqual([0, 0, 1])
    })

    await it('begins anew with the next hit', async () => {
      const game = rig()
      game.hit(game.enemy, game.hero)
      game.step(LUNGE_MS - 10)
      game.hit(game.enemy, game.hero)
      game.step(BACK_MS)
      expect(drawn(game.enemy).y).toBe(2)
    })

    await it('stands still with reduced motion', async () => {
      const game = rig({ reduced: true })
      game.hit(game.enemy, game.hero)
      game.hold('can')
      game.swing()
      game.step(OUT_MS)
      expect([drawn(game.enemy).y, drawn(game.hero).x, game.hero.graphics.onPostDraw]).toStrictEqual([0, 0, null])
    })

    await it('is back when the run ends in the middle', async () => {
      const game = rig()
      game.hit(game.enemy, game.hero)
      game.step(OUT_MS)
      game.end()
      expect([drawn(game.enemy).y, game.enemy.has(LungeComponent)]).toStrictEqual([0, false])
    })
  })

  await describe('a hero whose hearts are gone', async () => {
    await it('lies down until the run ends, and whoever did it is a step ahead at once and stays there', async () => {
      const game = rig()
      game.swing()
      game.hit(game.enemy, game.hero)
      game.lose()
      // One more update of the frame it happened in; then the world stands still.
      game.step(0)
      expect([drawn(game.hero).turned, drawn(game.hero).x, drawn(game.enemy).y]).toStrictEqual([true, 0, -5])
      game.end()
      expect(drawn(game.hero).turned).toBe(false)
    })
  })
}
