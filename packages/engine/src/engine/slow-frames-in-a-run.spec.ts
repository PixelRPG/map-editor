/**
 * The same run at 60 frames a second and on a slow device, down to two frames
 * a second: nobody gets through what blocks, everybody gets as far, and
 * nothing is stepped over.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import {
  CompanionComponent,
  InvulnerableUntilComponent,
  KnockbackComponent,
  PlacementIdComponent,
  SaveSessionComponent,
  StatsRuntimeComponent,
  TouchInputComponent,
} from '../components/index.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition, Facing } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { combatSession } from '../utils/combat.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const TILE = 16
const SIZE = 12
/** 60, 20, 10, 7, 4 and 2 frames a second. */
const FRAMES_MS = [17, 50, 100, 140, 250, 500]
const WAY: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }

interface Setup {
  hero?: [number, number]
  walls?: [number, number][]
  things?: { id: string; x: number; y: number; components: unknown[] }[]
}

async function play({ hero: [heroX, heroY] = [1, 5], walls = [], things = [] }: Setup = {}) {
  Logger.getInstance().clearAppenders()
  const isWall = (x: number, y: number) => walls.some(([wallX, wallY]) => wallX === x && wallY === y)
  const game = await open((maps) => {
    maps.room.columns = maps.room.rows = SIZE
    maps.room.layers[0].sprites = Array.from({ length: SIZE * SIZE }, (_, i) => {
      const [x, y] = [i % SIZE, Math.floor(i / SIZE)]
      return { x, y, spriteSetId: 'tiles', spriteId: 0, ...(isWall(x, y) && { solid: true }) }
    })
  })
  const { engine, data } = game
  const define = (id: string, components: unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components } as unknown as EntityDefinition)
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  define('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 6 },
    { type: 'stats', maxHp: 99 },
    { type: 'hurtbox' },
    { type: 'invulnerable', afterHitMs: 600 },
  ])
  applyGameSystemsSet(data, { 'combat-action': { enabled: true }, companion: { enabled: true } })
  game.maps.room.objectPlacements = [{ ...place('spawn', heroX), tileY: heroY }]
  for (const { id, x, y, components } of things) {
    define(id, components)
    game.maps.room.objectPlacements.push({ ...place(id, x), tileY: y })
  }
  engine.projectChanged()
  await engine.loadMap('room')
  engine.setSaveStore(memorySaves())
  engine.setRuntimeMode(true)
  game.frame(2)
  const hero = game.heroes()[0] as Actor
  return {
    ...game,
    hero,
    thing: (id: string) => game.entities().find((e) => e.get(PlacementIdComponent)?.id === id) as Actor,
    /** Hold the stick that way for so long, in frames of that length. */
    walk(facing: Facing, ms: number, frameMs: number, each?: () => void) {
      const touch = SessionState.get(game.scene(), TouchInputComponent)
      if (!touch) throw new Error('nothing to touch')
      const [moveX, moveY] = WAY[facing]
      for (let left = ms; left > 0; left -= frameMs) {
        Object.assign(touch, { moveX, moveY })
        game.frame(1, frameMs)
        each?.()
      }
      Object.assign(touch, { moveX: 0, moveY: 0 })
      game.frame(1, frameMs)
    },
    wait(ms: number, frameMs: number, each?: () => void) {
      for (let left = ms; left > 0; left -= frameMs) {
        game.frame(1, frameMs)
        each?.()
      }
    },
  }
}

const column = (x: number): [number, number][] => Array.from({ length: SIZE }, (_, y) => [x, y])
const blocks = [{ type: 'collision' }]
const tiles = (px: number) => px / TILE

export default async () => {
  await describe('a run in long frames', async () => {
    if (!DOM_AVAILABLE) return

    await it('stops the hero at a wall, a person and the edge of the map', async () => {
      const inTheWay: Record<string, Setup> = {
        wall: { walls: column(4) },
        thing: { things: [{ id: 'crate', x: 4, y: 5, components: blocks }] },
        person: {
          things: [{ id: 'ann', x: 4, y: 5, components: [...blocks, { type: 'movement', tilesPerSec: 0 }] }],
        },
        edge: { hero: [SIZE - 4, 5] },
      }
      for (const [what, setup] of Object.entries(inTheWay)) {
        const limit = what === 'edge' ? SIZE * TILE : 4 * TILE
        for (const frameMs of FRAMES_MS) {
          for (const aside of [-5, 0, 5]) {
            const game = await play(setup)
            game.hero.pos.y += aside
            game.walk('right', 3000, frameMs)
            const { x } = actorFoot(game.hero)
            expect([what, frameMs, aside, Math.abs(limit - 6 - x) < 0.5]).toStrictEqual([what, frameMs, aside, true])
          }
        }
      }
    })

    await it('takes the hero as far as at 60 frames a second', async () => {
      for (const frameMs of FRAMES_MS) {
        const game = await play()
        const from = game.hero.pos.x
        game.walk('right', 1000, frameMs)
        const expected = Math.ceil(1000 / frameMs) * frameMs * 0.006
        const walked = tiles(game.hero.pos.x - from)
        expect([frameMs, Math.abs(walked - expected) < 0.01]).toStrictEqual([frameMs, true])
      }
    })

    await it('steps over no door and no plate', async () => {
      for (const frameMs of FRAMES_MS) {
        const plates = [3, 4, 5, 6].map((x) => ({
          id: `p${x}`,
          x,
          y: 5,
          components: [{ type: 'trigger', on: 'walk-onto' }],
        }))
        const game = await play({ things: plates })
        const names = new Map(plates.map(({ id }) => [game.thing(id).id, id]))
        const fired: unknown[] = []
        game.engine.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId }) => fired.push(names.get(entityId)))
        game.walk('right', 1500, frameMs)
        expect([frameMs, ...fired]).toStrictEqual([frameMs, 'p3', 'p4', 'p5', 'p6'])
      }
    })

    await it('throws nobody through a wall, and equally far', async () => {
      const brute = {
        id: 'brute',
        x: 3,
        y: 5,
        components: [
          { type: 'hostile', behaviour: 'stationary', aggroTiles: 4, contactDamage: 0 },
          { type: 'weapon', damage: 0, reachTiles: 1, swingMs: 250, knockbackTiles: 3 },
        ],
      }
      const pushed = { id: 'crate', x: 4, y: 5, components: blocks }
      for (const wall of [true, false]) {
        const ends = { hero: [] as number[], crate: [] as number[] }
        for (const frameMs of FRAMES_MS) {
          const game = await play({
            hero: [2, 5],
            walls: wall ? [...column(0), ...column(6)] : [],
            things: [brute, pushed],
          })
          for (const target of [game.hero, game.thing('crate')]) {
            game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, {
              target: named(target),
              source: named(game.thing('brute')),
              amount: 0,
            })
          }
          game.wait(800, frameMs)
          expect([frameMs, game.hero.has(KnockbackComponent)]).toStrictEqual([frameMs, false])
          ends.hero.push(tiles(game.hero.pos.x))
          ends.crate.push(tiles(game.thing('crate').pos.x))
        }
        for (const [who, places] of Object.entries(ends)) {
          const spread = Math.max(...places) - Math.min(...places)
          expect([wall, who, places.length, spread < 0.6]).toStrictEqual([wall, who, FRAMES_MS.length, true])
        }
        if (wall) {
          expect(Math.min(...ends.hero) > 1).toBe(true)
          expect(Math.max(...ends.crate) < 6).toBe(true)
        }
      }
    })

    await it('keeps enemies and walkers on their side of a wall', async () => {
      const walkers: Record<string, unknown[]> = {
        enemy: [
          { type: 'movement', tilesPerSec: 8 },
          { type: 'stats', maxHp: 3 },
          { type: 'hostile', behaviour: 'chase', aggroTiles: 12, contactDamage: 0 },
          { type: 'hurtbox' },
          { type: 'collision' },
        ],
        wanderer: [
          { type: 'movement', tilesPerSec: 8 },
          { type: 'npc-route', waypoints: [], behavior: 'wander' },
          { type: 'collision' },
        ],
      }
      for (const [who, components] of Object.entries(walkers)) {
        for (const frameMs of FRAMES_MS) {
          const game = await play({ walls: column(5), things: [{ id: who, x: 8, y: 5, components }] })
          let furthest = Number.POSITIVE_INFINITY
          game.wait(5000, frameMs, () => {
            furthest = Math.min(furthest, game.thing(who).pos.x)
          })
          expect([who, frameMs, tiles(furthest) >= 6]).toStrictEqual([who, frameMs, true])
        }
      }
    })

    await it('leads a friend around the end of a wall, not through it', async () => {
      const join = { id: 'join', type: 'friend-join', target: 'this' }
      const ann = {
        id: 'ann',
        x: 2,
        y: 5,
        components: [
          { type: 'movement', tilesPerSec: 4 },
          { type: 'collision' },
          { type: 'trigger', on: 'auto' },
          { type: 'actions', actions: [join] },
        ],
      }
      const walls = column(4).filter(([, y]) => y > 2)
      for (const frameMs of FRAMES_MS) {
        const game = await play({ hero: [2, 6], walls, things: [ann] })
        game.frame(10)
        const friend = () => game.entities().find((entity) => entity.has(CompanionComponent)) as Actor
        expect([frameMs, friend() !== undefined]).toStrictEqual([frameMs, true])
        let inWall = 0
        const look = () => {
          const { x, y } = actorFoot(friend())
          if (Math.floor(tiles(x)) === 4 && Math.floor(tiles(y)) > 2) inWall++
        }
        // Up against the upper edge, and right along it over the end of the wall.
        game.walk('up', 2000, frameMs, look)
        game.walk('right', 1500, frameMs, look)
        game.wait(1000, frameMs, look)
        const apart = tiles(Math.hypot(friend().pos.x - game.hero.pos.x, friend().pos.y - game.hero.pos.y))
        expect([frameMs, inWall, apart < 2.1, tiles(game.hero.pos.x) > 6]).toStrictEqual([frameMs, 0, true, true])
      }
    })

    await it('walks a route to its end in the same time', async () => {
      for (const frameMs of FRAMES_MS) {
        const game = await play()
        let ms = 0
        let doneAt = 0
        game.engine.events.on(EngineEvent.MOVE_ROUTE_FINISHED, () => {
          doneAt = ms
        })
        const from = game.hero.pos.x
        startMoveRoute(game.scene(), game.hero, [{ kind: 'walk', dir: 'right', tiles: 6 }], {})
        for (; ms < 4000 && !doneAt; ) {
          ms += frameMs
          game.frame(1, frameMs)
        }
        expect([frameMs, tiles(game.hero.pos.x - from)]).toStrictEqual([frameMs, 6])
        expect([frameMs, Math.abs(doneAt - 1500) <= 500 + 25]).toStrictEqual([frameMs, true])
      }
    })

    await it('counts time once: played, cooling down, untouchable', async () => {
      for (const frameMs of FRAMES_MS) {
        const game = await play()
        const { scene, hero, engine } = game
        const before = SessionState.get(scene(), SaveSessionComponent)?.playTimeMs ?? 0
        const clock = combatSession(scene()).nowMs
        engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 1 })
        const until = hero.get(InvulnerableUntilComponent)?.untilMs
        expect([frameMs, until]).toStrictEqual([frameMs, clock + 600])
        const count = Math.ceil(3000 / frameMs)
        game.frame(count, frameMs)
        const passed = SessionState.get(scene(), SaveSessionComponent)?.playTimeMs ?? 0
        expect([frameMs, Math.round(passed - before)]).toStrictEqual([frameMs, count * frameMs])
        expect([frameMs, Math.round(combatSession(scene()).nowMs - clock)]).toStrictEqual([frameMs, count * frameMs])
        expect([frameMs, hero.has(InvulnerableUntilComponent)]).toStrictEqual([frameMs, false])
        expect(hero.get(StatsRuntimeComponent)?.hp).toBe(98)
      }
    })

    await it('begins a pause in the middle of a frame, and time stands', async () => {
      const game = await play({
        things: [{ id: 'plate', x: 3, y: 5, components: [{ type: 'trigger', on: 'walk-onto' }] }],
      })
      game.engine.events.on(EngineEvent.TRIGGER_FIRED, () => game.engine.pauseRun())
      game.walk('right', 500, 500)
      expect([game.engine.getRuntimeSnapshot()?.paused, Math.floor(tiles(actorFoot(game.hero).x))]).toStrictEqual([
        true,
        3,
      ])
    })
  })
}
