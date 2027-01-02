/**
 * `combat-action` end to end: swing, damage, hearts, defeat, drop,
 * respawn — the loop a player actually experiences, driven through the
 * same event bus the shipped systems use.
 *
 * The rig deliberately assembles the ECS systems in the order the
 * game system registers them, because that order is load-bearing:
 * `FightClockSystem` advances the clock the rest read, and
 * `KnockbackSystem` re-asserts velocity after the movement writers.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { Actor, EventEmitter, Scene } from 'excalibur'
import { EquippedHandComponent } from '../components/equipped-hand.component.ts'
import { CombatSessionComponent } from '../components/combat-session.component.ts'
import { HostileRuntimeComponent } from '../components/hostile-runtime.component.ts'
import { HudStateComponent } from '../components/hud-state.component.ts'
import { HeroFightComponent } from '../components/hero-fight.component.ts'
import { InputSourceComponent } from '../components/input-source.component.ts'
import { InvulnerableUntilComponent } from '../components/invulnerable-until.component.ts'
import { ItemComponent } from '../components/item.component.ts'
import { KnockbackComponent } from '../components/knockback.component.ts'
import { NpcRouteComponent } from '../components/npc-route.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { SitsOutComponent } from '../components/sits-out.component.ts'
import { SpriteRefComponent } from '../components/sprite-ref.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { PlayerActorComponent, PlayerComponent } from '../components/player-actor.component.ts'
import { RuntimeModeComponent } from '../components/runtime-mode.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { buildHostileComponent } from '../entity/specs/hostile.ts'
import { buildInvulnerableComponent } from '../entity/specs/invulnerable.ts'
import { buildStatsComponent } from '../entity/specs/stats.ts'
import { buildWeaponComponent } from '../entity/specs/weapon.ts'
import { HurtboxComponent } from '../components/hurtbox.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actorSpawnPosition, footOffsetY } from '../services/actor-tile.ts'
import type { EntityDefinition, Facing, ObjectPlacement } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SWING_PRESETS, type SwingId } from '../types/data/items.ts'
import { weaponSpec } from '../entity/specs/weapon.ts'
import { isInSwing } from '../utils/combat.ts'
import { handTo } from '../utils/heroes.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { DefeatSystem } from './defeat.system.ts'
import { HostileAiSystem } from './hostile-ai.system.ts'
import { FightClockSystem } from './fight-clock.system.ts'
import { KnockbackSystem } from './knockback.system.ts'
import { MeleeAttackSystem } from './melee-attack.system.ts'
import { HEALTH_SLOT, StatsSystem } from './stats.system.ts'

const TILE = 16

/**
 * Rasterising a graphic needs a canvas. GJS — the production runtime —
 * has one; the Node leg of the suite does not, so the systems and
 * assertions that draw are skipped there rather than faked. Same guard
 * `spawn-placement.spec.ts` and `placement-graphic.spec.ts` use.
 */
const DOM_AVAILABLE = typeof document !== 'undefined'

interface RigOptions {
  heroGetsUp?: boolean
  /** Where the slime stands, in tiles, relative to a hero at (2,2). */
  hostileTile?: { x: number; y: number }
  hostileHp?: number
  behaviour?: 'stationary' | 'patrol' | 'chase'
  dropItemId?: string
  dropChance?: number
  respawn?: boolean
  heroFacing?: Facing
  heroMaxHp?: number
  contactDamage?: number
  hostileAttack?: number
  weaponDamage?: number
  reachTiles?: number
  /** What the hero holds, as the equipment system would hand it over. */
  held?: SwingId
  noWeapon?: boolean
  /** The hero's picture height; one tile unless a test says otherwise. */
  heroHeight?: number
  aggroTiles?: number
  /** The hostile's patrol. */
  waypoints?: { tileX: number; tileY: number }[]
}

/**
 * A hero at tile (2,2) facing right, a slime one tile to its right, and
 * the whole `combat-action` stack initialised over a two-layer map with
 * the slime registered as a real placement (so respawn has something to
 * rebuild from).
 */
function rig(options: RigOptions = {}) {
  const hostileTile = options.hostileTile ?? { x: 3, y: 2 }
  const placement: ObjectPlacement = {
    id: 'slime-1',
    layerId: 'objects',
    tileX: hostileTile.x,
    tileY: hostileTile.y,
    defId: 'slime',
  }
  const mapResource = {
    mapData: {
      tileWidth: TILE,
      tileHeight: TILE,
      columns: 16,
      rows: 16,
      layers: [{ id: 'objects', tier: 'hero', visible: true }],
      objectPlacements: [placement],
    },
    getSpriteSetResource: () => undefined,
    // No tiles: open everywhere. Walls are `walkers.spec.ts`.
    getTileMapForPlane: () => undefined,
    isSwimming: false,
  } as unknown as MapResource

  const entityLibrary = [
    {
      id: 'heart',
      name: 'Heart',
      // An ordinary library entity, not an `item-def`: what a drop's looks
      // come from until `item-def` ships.
      components: [{ type: 'visual', spriteSetId: 'ui', spriteId: 3 }],
    },
    {
      id: 'slime',
      name: 'Slime',
      components: [
        { type: 'movement', tilesPerSec: 2 },
        { type: 'stats', maxHp: options.hostileHp ?? 2 },
        { type: 'hostile', behaviour: options.behaviour ?? 'chase' },
        { type: 'hurtbox' },
      ],
    },
  ]

  const events = new EventEmitter<EngineEventMap>()
  const scene = new Scene()
  SessionState.set(scene, new RuntimeModeComponent())

  // Placed as `PlayerSystem` does it: the feet on the middle of the tile, the centre above them.
  const heroHeight = options.heroHeight ?? TILE
  const foot = footOffsetY(heroHeight)
  const at = actorSpawnPosition(2, 2, foot, TILE, TILE)
  const hero = new Actor({ name: 'player', x: at.x, y: at.y, width: TILE, height: heroHeight })
  hero.addComponent(new PlayerComponent())
  const input = new InputSourceComponent()
  hero.addComponent(input)
  hero.addComponent(new PlayerActorComponent({}, options.heroFacing ?? 'right', 6 * TILE, 'idle-right', foot))
  hero.addComponent(buildStatsComponent({ type: 'stats', maxHp: options.heroMaxHp ?? 3, attack: 0 }))
  if (options.held) {
    const p = SWING_PRESETS[options.held]
    hero.addComponent(new EquippedHandComponent('spear', p.reachTiles, p.swingMs, p.knockbackTiles))
  }
  if (!options.noWeapon)
    hero.addComponent(
      buildWeaponComponent({
        type: 'weapon',
        damage: options.weaponDamage ?? 1,
        reachTiles: options.reachTiles ?? 1,
        swingMs: 250,
      }),
    )
  hero.addComponent(new HurtboxComponent())
  hero.addComponent(buildInvulnerableComponent({ type: 'invulnerable', afterHitMs: 800 }))
  scene.add(hero)

  const slime = makeSlime(scene, placement, options)

  const systems = [
    new StatsSystem(events),
    new FightClockSystem(),
    new MeleeAttackSystem(mapResource, events),
    new HostileAiSystem(mapResource, events),
    new KnockbackSystem(mapResource, events),
    new DefeatSystem(
      mapResource,
      events,
      entityLibrary as unknown as EntityDefinition[],
      undefined,
      () => options.heroGetsUp === true,
    ),
  ]
  for (const system of systems) system.onInitialize(scene.world, scene)

  const seen: string[] = []
  events.on(EngineEvent.DAMAGE_DEALT, (p) =>
    seen.push(`dmg:${'playerId' in p.target ? 'hero' : p.target.placementId}:${p.amount}`),
  )
  events.on(EngineEvent.ENTITY_DEFEATED, (p) => seen.push(`defeat:${'playerId' in p.who ? 'hero' : p.who.placementId}`))
  events.on(EngineEvent.LEVEL_UP, (p) => seen.push(`level:${p.level}`))

  /**
   * Advance every system one frame, in registration order, then drain the
   * deferred entity removals the way `Scene.update` does — removal is
   * deferred on purpose (a damage source is iterating a query when it
   * emits, and pulling an entity out from under that loop is how you get
   * a skipped enemy), so a rig that never drains would see defeated
   * hostiles linger for ever.
   */
  const tick = (ms = 16) => {
    for (const system of systems) system.onUpdate(ms)
    scene.world.entityManager.processEntityRemovals()
  }
  /** Press and release the attack button across two frames. */
  const swing = () => {
    input.attackHeld = true
    tick()
    input.attackHeld = false
    tick()
  }
  const session = () => ({
    nowMs: SessionState.get(scene, CombatSessionComponent)?.nowMs,
    attackWasHeld: hero.get(HeroFightComponent)?.attackWasHeld,
  })
  const hearts = () => SessionState.get(scene, HudStateComponent)?.values.get(HEALTH_SLOT)
  const drops = () => [...scene.entities].filter((e) => e.get(ItemComponent))
  const hostiles = () => [...scene.entities].filter((e) => e.get(PlacementIdComponent)?.id === 'slime-1')

  return { events, scene, hero, slime, input, seen, tick, swing, session, hearts, drops, hostiles, systems }
}

/** Build the slime actor from the same data the library carries. */
function makeSlime(scene: Scene, placement: ObjectPlacement, options: RigOptions): Actor {
  const slime = new Actor({
    name: 'slime',
    x: placement.tileX * TILE + TILE / 2,
    y: placement.tileY * TILE + TILE / 2,
    width: TILE,
    height: TILE,
  })
  slime.addComponent(new TileTransformComponent(placement.tileX, placement.tileY, placement.layerId))
  slime.addComponent(new PlacementIdComponent(placement.id))
  slime.addComponent(new MovementComponent(2))
  slime.addComponent(
    buildStatsComponent({ type: 'stats', maxHp: options.hostileHp ?? 2, attack: options.hostileAttack }),
  )
  slime.addComponent(
    buildHostileComponent({
      type: 'hostile',
      behaviour: options.behaviour ?? 'chase',
      contactDamage: options.contactDamage ?? 1,
      aggroTiles: options.aggroTiles,
      dropItemId: options.dropItemId,
      dropChance: options.dropChance,
      respawn: options.respawn,
      attackEveryMs: 1000,
    }),
  )
  slime.addComponent(new HurtboxComponent())
  if (options.waypoints) slime.addComponent(new NpcRouteComponent(options.waypoints))
  scene.add(slime)
  return slime
}

export default async () => {
  await describe('combat-action — the hero swings', async () => {
    await it('hits what is in front and takes its hit points', async () => {
      const { swing, slime, tick } = rig({ hostileHp: 3 })
      tick()
      expect(slime.get(StatsRuntimeComponent)?.hp).toBe(3)
      swing()
      expect(slime.get(StatsRuntimeComponent)?.hp).toBe(2)
    })

    await it('turns round to what is behind it', async () => {
      // Who walks away from it still misses: `engine/fight-in-a-run.spec.ts`.
      const { swing, slime, tick } = rig({ heroFacing: 'left', hostileHp: 3 })
      tick()
      swing()
      expect(slime.get(StatsRuntimeComponent)?.hp).toBe(2)
    })

    await it('misses what is out of reach, and reaches it with a longer weapon', async () => {
      const short = rig({ hostileTile: { x: 4, y: 2 }, hostileHp: 3, reachTiles: 1 })
      short.tick()
      short.swing()
      expect(short.slime.get(StatsRuntimeComponent)?.hp).toBe(3)

      const long = rig({ hostileTile: { x: 4, y: 2 }, hostileHp: 3, reachTiles: 3 })
      long.tick()
      long.swing()
      expect(long.slime.get(StatsRuntimeComponent)?.hp).toBe(2)
    })

    await it('needs a fresh press, not a held button', async () => {
      // Holding X must not machine-gun: the edge is what fires, and the
      // cooldown is what spaces the swings out.
      const { input, tick, slime } = rig({ hostileHp: 9 })
      tick()
      input.attackHeld = true
      tick()
      tick()
      tick()
      expect(slime.get(StatsRuntimeComponent)?.hp).toBe(8)
    })

    await it('respects the swing cooldown between presses', async () => {
      const { swing, tick, slime } = rig({ hostileHp: 9 })
      tick()
      swing()
      swing() // still inside the 250 ms cooldown
      expect(slime.get(StatsRuntimeComponent)?.hp).toBe(8)
      for (let frame = 0; frame < 20; frame += 1) tick()
      swing()
      expect(slime.get(StatsRuntimeComponent)?.hp).toBe(7)
    })

    await it('never hits the hero holding the weapon', async () => {
      const { swing, hero, tick } = rig()
      tick()
      swing()
      expect(hero.get(StatsRuntimeComponent)?.hp).toBe(3)
    })

    await it('does nothing at all outside runtime mode', async () => {
      const { scene, swing, slime, tick } = rig({ hostileHp: 3 })
      tick()
      SessionState.unset(scene, RuntimeModeComponent)
      swing()
      expect(slime.get(StatsRuntimeComponent)?.hp).toBe(3)
    })
  })

  await describe('combat-action — what the hand holds', async () => {
    await it('the swing box uses the held reach: long hits two tiles away, quick and empty do not', async () => {
      for (const held of ['long', 'quick', undefined] as const) {
        const r = rig({ hostileTile: { x: 4, y: 2 }, hostileHp: 3, held })
        r.tick()
        r.swing()
        expect(`${held}:${r.slime.get(StatsRuntimeComponent)?.hp}`).toBe(`${held}:${held === 'long' ? 2 : 3}`)
      }
    })

    await it('the cooldown is the held swing time', async () => {
      const count = (held?: SwingId) => {
        const r = rig({ hostileHp: 99, held })
        r.tick()
        r.swing()
        for (let f = 0; f < 11; f += 1) r.tick() // ~180 ms later
        r.swing()
        return 99 - (r.slime.get(StatsRuntimeComponent)?.hp ?? 0)
      }
      expect(count('quick')).toBe(2)
      expect(count('long')).toBe(1)
      expect(count()).toBe(1)
    })

    await it('knockback takes the held value, an empty hand the own weapon', async () => {
      const push = (held?: SwingId) => {
        const r = rig({ hostileHp: 9, behaviour: 'stationary', held })
        r.tick()
        r.swing()
        return Math.round(r.slime.get(KnockbackComponent)?.velX ?? 0)
      }
      const speed = (tiles: number) => Math.round((tiles * TILE) / 0.14)
      expect(push('quick')).toBe(speed(0.3))
      expect(push('long')).toBe(speed(0.6))
      expect(push()).toBe(speed(0.5))
    })

    await it('a hero with no weapon cannot swing a spear', async () => {
      const r = rig({ hostileHp: 3, held: 'long', noWeapon: true })
      r.tick()
      r.swing()
      expect(r.slime.get(StatsRuntimeComponent)?.hp).toBe(3)
    })

    await it('every swing preset sits inside the ranges the weapon component declares', async () => {
      const field = (key: string) => weaponSpec.fields.find((f) => f.key === key)!
      for (const [id, p] of Object.entries(SWING_PRESETS)) {
        for (const key of ['reachTiles', 'swingMs', 'knockbackTiles'] as const) {
          const f = field(key)
          const ok = p[key] >= (f.min ?? -Infinity) && p[key] <= (f.max ?? Infinity)
          expect(`${id}.${key}:${ok}`).toBe(`${id}.${key}:true`)
        }
      }
    })
  })

  await describe('combat-action — the hostile fights back', async () => {
    await it('does not steer while a move route walks it, but still hurts to touch', async () => {
      const { slime, tick, seen } = rig({ hostileTile: { x: 2, y: 2 }, behaviour: 'chase' })
      slime.pos.x += 2
      slime.addComponent(new MoveRouteComponent([], false, 2, 2))
      slime.vel.x = 7
      tick()
      expect(slime.vel.x).toBe(7)
      expect(seen.some((entry) => entry.startsWith('dmg:'))).toBe(true)
      slime.removeComponent(MoveRouteComponent, true)
      slime.pos.x += TILE
      for (let frame = 0; frame < 20; frame += 1) tick()
      expect(slime.vel.x < 0).toBe(true)
    })

    await it('chases the player and stops when it is out of aggro range', async () => {
      const near = rig({ hostileTile: { x: 5, y: 2 }, behaviour: 'chase' })
      near.tick()
      expect(near.slime.vel.x < 0).toBe(true) // walking left, toward the hero

      const far = rig({ hostileTile: { x: 12, y: 2 }, behaviour: 'chase' })
      far.tick()
      expect(far.slime.vel.x).toBe(0)
      expect(far.slime.vel.y).toBe(0)
    })

    await it('stands still when it is stationary, however close the hero is', async () => {
      const { slime, tick } = rig({ behaviour: 'stationary' })
      tick()
      expect(slime.vel.x).toBe(0)
      expect(slime.vel.y).toBe(0)
    })

    await it('resolves its speed from `movement` rather than a field of its own', async () => {
      const { slime, tick } = rig({ hostileTile: { x: 5, y: 2 } })
      tick()
      expect(slime.get(HostileRuntimeComponent)?.speedPxPerSec).toBe(2 * TILE)
      expect(Math.round(Math.hypot(slime.vel.x, slime.vel.y))).toBe(2 * TILE)
    })

    await it('hurts the hero on contact, then honours the grace period', async () => {
      const { hero, tick, seen } = rig({ hostileTile: { x: 2, y: 2 }, behaviour: 'stationary' })
      tick()
      expect(hero.get(StatsRuntimeComponent)?.hp).toBe(2)
      // Standing on the hero must not drain the row: i-frames gate it.
      for (let frame = 0; frame < 10; frame += 1) tick()
      expect(hero.get(StatsRuntimeComponent)?.hp).toBe(2)
      expect(seen.filter((entry) => entry.startsWith('dmg:')).length).toBe(1)
    })

    await it('takes what its page says as "Touch damage", whatever "Attack" its stats have', async () => {
      const { hero, tick } = rig({ hostileTile: { x: 2, y: 2 }, behaviour: 'stationary', hostileAttack: 5 })
      tick()
      expect(hero.get(StatsRuntimeComponent)?.hp).toBe(2)
    })

    await it('leaves a hero with no hurtbox alone', async () => {
      const { hero, tick } = rig({ hostileTile: { x: 2, y: 2 }, behaviour: 'stationary' })
      hero.removeComponent(HurtboxComponent, true)
      tick()
      expect(hero.get(StatsRuntimeComponent)?.hp).toBe(3)
    })
  })

  for (const heroHeight of [TILE, 2 * TILE]) {
    await describe(`combat-action — measured from the feet of a ${heroHeight} px hero on tile (2,2)`, async () => {
      const hpAfterSwing = (heroFacing: Facing, x: number, y: number) => {
        const r = rig({ heroHeight, heroFacing, hostileTile: { x, y }, hostileHp: 3, behaviour: 'stationary' })
        r.tick()
        r.swing()
        return r.slime.get(StatsRuntimeComponent)?.hp
      }
      /** Let the hostile walk: the rig has no `MotionSystem`, so its velocity is applied here. */
      const walk = (r: ReturnType<typeof rig>, frames: number) => {
        for (let frame = 0; frame < frames; frame += 1) {
          r.tick()
          r.slime.pos.x += r.slime.vel.x * 0.016
          r.slime.pos.y += r.slime.vel.y * 0.016
        }
      }

      await it('hits a hostile on the next tile in all four directions', async () => {
        expect(hpAfterSwing('right', 3, 2)).toBe(2)
        expect(hpAfterSwing('left', 1, 2)).toBe(2)
        expect(hpAfterSwing('up', 2, 1)).toBe(2)
        expect(hpAfterSwing('down', 2, 3)).toBe(2)
      })

      await it('misses a hostile a row above or below when swinging sideways', async () => {
        for (const y of [1, 3]) {
          expect(hpAfterSwing('right', 3, y)).toBe(3)
          expect(hpAfterSwing('left', 1, y)).toBe(3)
        }
      })

      await it('knocks a hostile beside the hero straight sideways', async () => {
        const r = rig({ heroHeight, hostileHp: 3, behaviour: 'stationary' })
        r.tick()
        r.swing()
        expect((r.slime.get(KnockbackComponent)?.velX ?? 0) > 0).toBe(true)
        expect(r.slime.get(KnockbackComponent)?.velY).toBe(0)
      })

      await it('is touched on its own tile, not from a tile next to it', async () => {
        const touched = (x: number, y: number) => {
          const r = rig({ heroHeight, hostileTile: { x, y }, behaviour: 'stationary' })
          r.tick()
          return r.hero.get(StatsRuntimeComponent)?.hp === 2
        }
        expect(touched(2, 2)).toBe(true)
        for (const [x, y] of [
          [2, 1],
          [2, 3],
          [1, 2],
          [3, 2],
        ])
          expect(`${x},${y}:${touched(x, y)}`).toBe(`${x},${y}:false`)
      })

      await it('is noticed at the same distance from above and from below', async () => {
        const notices = (y: number) => {
          const r = rig({ heroHeight, hostileTile: { x: 2, y }, behaviour: 'chase', aggroTiles: 2 })
          r.tick()
          return r.slime.vel.y !== 0
        }
        expect([0, 4].map(notices)).toStrictEqual([true, true])
        expect(notices(5)).toBe(false)
      })

      await it('is chased up to arm’s length, where it is seen, touched and hit', async () => {
        const r = rig({ heroHeight, hostileTile: { x: 5, y: 2 }, behaviour: 'chase' })
        walk(r, 150)
        expect(Math.abs(r.slime.pos.x - 3.15 * TILE) < 1).toBe(true)
        expect(Math.abs(r.slime.pos.y - 2.5 * TILE) < 1).toBe(true)
        expect(r.seen).toContain('dmg:hero:1')
        r.swing()
        expect(r.slime.get(StatsRuntimeComponent)?.hp).toBe(1)
      })

      await it('hits a hostile it has run into, whichever way it looks', async () => {
        for (const facing of ['up', 'down', 'left', 'right'] as const) expect(hpAfterSwing(facing, 2, 2)).toBe(2)
      })

      await it('does not bend a patrol: the hostile reaches the middle of its tile', async () => {
        const r = rig({
          heroHeight,
          hostileTile: { x: 5, y: 5 },
          behaviour: 'patrol',
          waypoints: [{ tileX: 5, tileY: 7 }],
        })
        walk(r, 120)
        expect(r.slime.pos.x).toBe(5.5 * TILE)
        expect(Math.abs(r.slime.pos.y - 7.5 * TILE) < 1).toBe(true)
      })
    })
  }

  await describe('combat-action — the hit reaction', async () => {
    await it('pushes the target away from whatever hit it', async () => {
      const { swing, slime, tick } = rig({ hostileHp: 3 })
      tick()
      swing()
      expect(slime.get(KnockbackComponent)).toBeDefined()
      // The hero faces right, so the slime is thrown further right.
      expect((slime.get(KnockbackComponent)?.velX ?? 0) > 0).toBe(true)
    })

    await it('grants and then expires the grace period', async () => {
      const { hero, tick } = rig({ hostileTile: { x: 2, y: 2 }, behaviour: 'stationary' })
      tick()
      expect(hero.get(InvulnerableUntilComponent)).toBeDefined()
      // 800 ms of i-frames at 16 ms a frame.
      for (let frame = 0; frame < 60; frame += 1) tick()
      expect(hero.get(InvulnerableUntilComponent)).toBeUndefined()
    })

    await it('lets the pushback expire and hands movement back', async () => {
      const { swing, slime, tick } = rig({ hostileHp: 3, behaviour: 'stationary' })
      tick()
      swing()
      for (let frame = 0; frame < 15; frame += 1) tick()
      expect(slime.get(KnockbackComponent)).toBeUndefined()
    })
  })

  await describe('combat-action — defeat, drops and respawn', async () => {
    await it('removes the hostile and pays out experience', async () => {
      const { swing, tick, seen, hostiles } = rig({ hostileHp: 1 })
      tick()
      swing()
      expect(seen.some((entry) => entry.startsWith('defeat:'))).toBe(true)
      tick()
      expect(hostiles().length).toBe(0)
      // One slime is worth one point, and the hero needs ten to level.
      expect(seen.filter((entry) => entry.startsWith('level:')).length).toBe(0)
    })

    await it('drops its item where it fell', async () => {
      if (!DOM_AVAILABLE) return
      const { swing, tick, drops } = rig({ hostileHp: 1, dropItemId: 'heart', dropChance: 1 })
      tick()
      swing()
      tick()
      expect(drops().length).toBe(1)
      expect(drops()[0]?.get(ItemComponent)?.itemId).toBe('heart')
      expect(drops()[0]?.get(TileTransformComponent)?.tileX).toBe(3)
    })

    await it('gives the drop the looks the library authored for that id', async () => {
      if (!DOM_AVAILABLE) return
      // `dropItemId` is a bare string, so the appearance has to come from
      // somewhere: the library entity of the same id. Without this a drop
      // is invisible, and an invisible pickup reads as a broken drop.
      const { swing, tick, drops } = rig({ hostileHp: 1, dropItemId: 'heart', dropChance: 1 })
      tick()
      swing()
      tick()
      const drop = drops()[0]
      expect(drop).toBeDefined()
      expect(drop?.get(SpriteRefComponent)?.spriteSetId).toBe('ui')
      // …and it still picks up like any other item.
      expect(drop?.get(ItemComponent)?.itemId).toBe('heart')
      expect(drop?.get(TriggerComponent)?.on).toBe('walk-onto')
    })

    await it('drops nothing when the roll misses', async () => {
      const { swing, tick, drops } = rig({ hostileHp: 1, dropItemId: 'heart', dropChance: 0 })
      tick()
      swing()
      tick()
      expect(drops().length).toBe(0)
    })

    await it('brings the hostile back from its placement when told to', async () => {
      if (!DOM_AVAILABLE) return
      const { hero, swing, tick, hostiles } = rig({ hostileHp: 1, respawn: true })
      tick()
      swing()
      // Five seconds at 16 ms a frame, with margin: not beside the hero who has just won.
      for (let frame = 0; frame < 330; frame += 1) tick()
      expect(hostiles().length).toBe(0)
      hero.pos.x += 6 * TILE
      tick()
      expect(hostiles().length).toBe(1)
    })

    await it('leaves it dead when the author said so', async () => {
      const { swing, tick, hostiles } = rig({ hostileHp: 1, respawn: false })
      tick()
      swing()
      for (let frame = 0; frame < 330; frame += 1) tick()
      expect(hostiles().length).toBe(0)
    })

    await it('ends the game with the only hero there is, whoever plays them', async () => {
      const { hero, events, tick } = rig({ heroMaxHp: 2 })
      let overs = 0
      events.on(EngineEvent.GAME_OVER, () => void overs++)
      tick()
      for (const playerId of ['somebody-else', 'local']) {
        handTo(hero, playerId)
        events.emit(EngineEvent.ENTITY_DEFEATED, { who: named(hero) })
      }
      expect(overs).toBe(2)
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 99 })
      expect([overs, hero.get(StatsRuntimeComponent)?.hp, hero.has(SitsOutComponent)]).toStrictEqual([3, 0, false])
    })

    await it('lets the hero get up again where the project says so, safe for a moment', async () => {
      const { hero, events, slime, session, tick } = rig({ heroMaxHp: 2, heroGetsUp: true })
      let overs = 0
      events.on(EngineEvent.GAME_OVER, () => void overs++)
      tick()
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 99, source: named(slime) })
      expect([overs, hero.get(StatsRuntimeComponent)?.hp]).toStrictEqual([0, 2])
      const until = hero.get(InvulnerableUntilComponent)?.untilMs ?? 0
      expect(until - (session()?.nowMs ?? 0)).toBe(2000)
    })

    await it('lets the hero of a second player get up as well, safe for as long', async () => {
      const { hero, events, slime, session, tick } = rig({ heroMaxHp: 2, heroGetsUp: true })
      tick()
      handTo(hero, 'player-2')
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 99, source: named(slime) })
      expect(hero.get(StatsRuntimeComponent)?.hp).toBe(2)
      const until = hero.get(InvulnerableUntilComponent)?.untilMs ?? 0
      expect(until - (session()?.nowMs ?? 0)).toBe(2000)
    })
  })

  await describe('combat-action — the session state', async () => {
    await it('advances one shared clock, which stands outside play and begins anew with the next run', async () => {
      const { scene, session, tick } = rig()
      tick(100)
      expect(session()?.nowMs).toBe(100)
      SessionState.unset(scene, RuntimeModeComponent)
      tick(100)
      expect(session()?.nowMs).toBe(0)
      SessionState.set(scene, new RuntimeModeComponent())
      tick(100)
      expect(session()?.nowMs).toBe(100)
    })

    await it('forgets a half-pressed button across a pause', async () => {
      // Otherwise the release that happened while paused would register
      // as a press the moment Play resumes.
      const { scene, input, session, tick } = rig()
      input.attackHeld = true
      tick()
      expect(session()?.attackWasHeld).toBe(true)
      SessionState.unset(scene, RuntimeModeComponent)
      tick()
      expect(session()?.attackWasHeld).toBe(false)
    })
  })

  await describe('combat-action — the hearts it costs', async () => {
    await it('shows a hero who got up with every heart', async () => {
      const { hero, events, hearts, tick } = rig({ heroMaxHp: 3, heroGetsUp: true })
      tick()
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 1 })
      expect(hearts()).toStrictEqual({ filled: 2, total: 3 })
      events.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 99 })
      expect(hearts()).toStrictEqual({ filled: 3, total: 3 })
    })
  })

  await describe('combat-action — geometry', async () => {
    await it('sweeps in front of the attacker, never behind or beside', async () => {
      const from = { x: 40, y: 40 }
      const hits = (facing: Facing, along: number, aside: number) => {
        const at = {
          right: { x: 40 + along, y: 40 + aside },
          left: { x: 40 - along, y: 40 + aside },
          down: { x: 40 + aside, y: 40 + along },
          up: { x: 40 + aside, y: 40 - along },
        }[facing]
        return isInSwing({ from, facing, reachTiles: 1 }, at, TILE, TILE)
      }
      for (const facing of ['right', 'left', 'down', 'up'] as const) {
        // On top of each other, on the next tile, and as far as the body is touched.
        for (const along of [0, TILE, 30]) expect(hits(facing, along, 0)).toBe(true)
        for (const along of [-1, 31, 2 * TILE]) expect(hits(facing, along, 0)).toBe(false)
        // Off its line the body counts in front of the attacker, not at their side.
        for (const aside of [-13, 13])
          expect([hits(facing, 14, aside), hits(facing, 0, aside)]).toStrictEqual([true, false])
        for (const aside of [-TILE, TILE]) expect(hits(facing, 14, aside)).toBe(false)
      }
    })
  })
}
