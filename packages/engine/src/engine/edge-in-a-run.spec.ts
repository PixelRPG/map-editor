/**
 * The edge of the map in a played project: a wall for the hero, however they
 * get there, and a way in for a hero who stands beside the map.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import { PlacementIdComponent, TouchInputComponent } from '../components/index.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition, Facing, LayerData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const TILE = 16
const COLUMNS = 7
const ROWS = 5
const WAY: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
/** The furthest the hero's feet get: half their foot box from the edge. */
const LAST: Record<Facing, number> = { up: 4, left: 6, right: COLUMNS * TILE - 6, down: ROWS * TILE - 4 }

/** One tile on each of three layers, so none of them covers the map. */
const layer = (id: string, plane: string, x: number) =>
  ({ id, name: id, visible: true, plane, sprites: [{ x, y: 0, spriteSetId: 'none', spriteId: 0 }] }) as LayerData

async function play({ at = [3, 2], things = [] as Record<string, unknown>[] } = {}) {
  Logger.getInstance().clearAppenders()
  const game = await open((maps) => {
    maps.room.columns = COLUMNS
    maps.room.rows = ROWS
    maps.room.layers = [layer('ground', 'ground', 0), layer('hero', 'hero', 1), layer('roof', 'overlay', 2)]
  })
  const { engine } = game
  applyEntityUpsert(game.data, {
    id: 'spawn',
    name: 'spawn',
    components: [{ type: 'spawn-point', spawnId: 'player' }],
  } as EntityDefinition)
  applyEntityUpsert(game.data, {
    id: 'h1',
    name: 'hero',
    components: [
      { type: 'visual', spriteSetId: 'none', spriteId: 0 },
      { type: 'movement', tilesPerSec: 6 },
      { type: 'stats', maxHp: 99 },
      { type: 'hurtbox' },
    ],
  } as EntityDefinition)
  applyGameSystemsSet(game.data, { 'combat-action': { enabled: true } })
  game.maps.room.objectPlacements = [{ ...place('spawn', at[0]), tileY: at[1] }]
  for (const { id, x, y, components } of things as { id: string; x: number; y: number; components: unknown[] }[]) {
    applyEntityUpsert(game.data, { id, name: id, components } as EntityDefinition)
    game.maps.room.objectPlacements.push({ ...place(id, x), tileY: y })
  }
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(2)
  const hero = game.heroes()[0] as Actor
  return {
    ...game,
    hero,
    thing: (id: string) => game.entities().find((e) => e.get(PlacementIdComponent)?.id === id) as Actor,
    feet: () => actorFoot(hero),
    walk(facing: Facing, frames: number, each?: () => void) {
      const touch = SessionState.get(game.scene(), TouchInputComponent)
      if (!touch) throw new Error('nothing to touch')
      const [moveX, moveY] = WAY[facing]
      for (let i = 0; i < frames; i++) {
        Object.assign(touch, { moveX, moveY })
        game.frame()
        each?.()
      }
      Object.assign(touch, { moveX: 0, moveY: 0 })
    },
  }
}

const isIn = ({ x, y }: { x: number; y: number }) => x >= 0 && y >= 0 && x <= COLUMNS * TILE && y <= ROWS * TILE

export default async () => {
  await describe('the edge of the map', async () => {
    if (!DOM_AVAILABLE) return

    await it('stops the hero on every side', async () => {
      for (const facing of ['up', 'down', 'left', 'right'] as const) {
        const game = await play()
        game.walk(facing, 90)
        const { x, y } = game.feet()
        expect([facing, WAY[facing][0] === 0 ? y : x]).toStrictEqual([facing, LAST[facing]])
        // Along it one still walks.
        game.walk(WAY[facing][0] === 0 ? 'right' : 'down', 8)
        expect(Math.hypot(game.feet().x - x, game.feet().y - y) > 8).toBe(true)
      }
    })

    await it('stops a hero who is thrown at it, again and again', async () => {
      const game = await play({
        at: [1, 2],
        things: [
          {
            id: 'brute',
            x: 2,
            y: 2,
            components: [
              { type: 'hostile', behaviour: 'stationary', aggroTiles: 4, contactDamage: 0 },
              { type: 'weapon', damage: 0, reachTiles: 1, swingMs: 250, knockbackTiles: 3 },
            ],
          },
        ],
      })
      let isOut = false
      for (let i = 0; i < 5; i++) {
        game.engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, {
          target: named(game.hero),
          source: named(game.thing('brute')),
          amount: 0,
        })
        for (let f = 0; f < 15; f++) {
          game.frame()
          isOut ||= !isIn(game.feet())
        }
      }
      expect([isOut, game.feet().x]).toStrictEqual([false, LAST.left])
    })

    await it('stops a walk a scene gives the hero, through walls too', async () => {
      for (const throughWalls of [false, true]) {
        const game = await play()
        startMoveRoute(game.scene(), game.hero, [{ kind: 'walk', dir: 'left', tiles: 9 }], { throughWalls })
        game.frame(120)
        expect(game.feet()).toStrictEqual({ x: TILE / 2, y: 2.5 * TILE })
      }
    })

    await it('lets the hero onto the outermost tile, and what lies there goes off', async () => {
      const edges = { up: [3, 0], down: [3, ROWS - 1], left: [0, 2], right: [COLUMNS - 1, 2] }
      for (const facing of ['up', 'down', 'left', 'right'] as const) {
        const [x, y] = edges[facing]
        const game = await play({ things: [{ id: 'door', x, y, components: [{ type: 'trigger', on: 'walk-onto' }] }] })
        const door = game.thing('door').id
        let fired = 0
        game.engine.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId }) => {
          if (entityId === door) fired++
        })
        game.walk(facing, 90)
        expect([facing, fired]).toStrictEqual([facing, 1])
      }
    })

    await it('lets a hero in who stands beside the map, and no further away', async () => {
      const beside: Record<Facing, [number, number]> = {
        up: [3, ROWS + 2],
        down: [3, -3],
        left: [COLUMNS + 2, 2],
        right: [-3, 2],
      }
      const back: Record<Facing, Facing> = { up: 'down', down: 'up', left: 'right', right: 'left' }
      for (const facing of ['up', 'down', 'left', 'right'] as const) {
        const game = await play({ at: beside[facing] })
        const from = game.feet()
        game.walk(back[facing], 20)
        expect(game.feet()).toStrictEqual(from)
        game.walk(facing, 55)
        expect([facing, isIn(game.feet())]).toStrictEqual([facing, true])
        // Inside it is a wall for them as well.
        game.walk(back[facing], 90)
        expect([facing, isIn(game.feet())]).toStrictEqual([facing, true])
      }
    })
  })
}
