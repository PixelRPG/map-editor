/** The hero is held one way and only a corner is in the way: they slide round it, and round nothing else. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import { PlacementIdComponent, PlayerActorComponent, TouchInputComponent } from '../components/index.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { applyEntityUpsert } from '../sync/project-operations.ts'
import type { ColliderShape, EntityDefinition, Facing, SpriteDataSet, SpriteSetData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'

const TILE = 16
const SIZE = 12
/** 60, 30 and 10 frames a second. */
const FRAMES_MS = [17, 33, 100]
const WAY: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }
const FACINGS = Object.keys(WAY) as Facing[]
type Cell = [x: number, y: number]

interface Setup {
  walls?: Cell[]
  /** What of a wall blocks; without it all of it does. */
  shapes?: ColliderShape[]
  things?: { id: string; at: Cell; components: unknown[] }[]
}

/** A run with the hero in the middle of (5, 5). */
async function play({ walls = [], shapes, things = [] }: Setup) {
  Logger.getInstance().clearAppenders()
  const isWall = (x: number, y: number) => walls.some(([wallX, wallY]) => wallX === x && wallY === y)
  const game = await open((maps) => {
    maps.room.columns = maps.room.rows = SIZE
    maps.room.layers[0].sprites = Array.from({ length: SIZE * SIZE }, (_, i) => {
      const [x, y] = [i % SIZE, Math.floor(i / SIZE)]
      return { x, y, spriteSetId: 'tiles', spriteId: isWall(x, y) ? 1 : 0 }
    })
  })
  const { engine, data } = game
  const sprites = [{ id: 0 }, { id: 1, solid: true, colliders: shapes }]
  const sheet = { data: { id: 'tiles', sprites }, sprites: {}, animations: {} } as unknown as SpriteSetResource
  const define = (id: string, components: unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components } as unknown as EntityDefinition)
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  define('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 6 },
  ])
  game.maps.room.objectPlacements = [{ ...place('spawn', 5), tileY: 5 }]
  for (const { id, at, components } of things) {
    define(id, components)
    game.maps.room.objectPlacements.push({ ...place(id, at[0]), tileY: at[1] })
  }
  engine.projectChanged()
  await engine.loadMap('room')
  const room = game.scene().mapResource
  room.getAllSpriteSetResources().set('tiles', sheet)
  room.refreshAllTileSolids()
  for (const [x, y] of walls) {
    if (!room.getTileMapForPlane('ground')?.getTile(x, y)?.isSolid) throw new Error(`no wall at ${x}, ${y}`)
  }
  engine.setRuntimeMode(true)
  game.frame(2)
  const hero = game.heroes()[0] as Actor
  const fired: unknown[] = []
  engine.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId }) =>
    fired.push(
      game
        .entities()
        .find(({ id }) => id === entityId)
        ?.get(PlacementIdComponent)?.id,
    ),
  )
  const blocked: string[] = []
  engine.events.on(EngineEvent.WAY_BLOCKED, ({ mapId, tiles }) =>
    blocked.push(`${mapId} ${tiles.map(({ tileX, tileY }) => `${tileX},${tileY}`).join(' ')}`),
  )
  const touch = SessionState.get(game.scene(), TouchInputComponent)
  if (!touch) throw new Error('nothing to touch')
  return {
    ...game,
    hero,
    fired,
    /** Where the hero was held, each time once. */
    blocked,
    /** What the author does to the wall during the run, in the sheet as the maker has it. */
    changeWall(change: Partial<SpriteDataSet>) {
      const changed = sprites.map((sprite) => (sprite.id === 1 ? { ...sprite, ...change } : sprite)) as SpriteDataSet[]
      engine.refreshTileSolidsForSpriteSet('tiles', { sprites: changed } as SpriteSetData)
    },
    /** Back to the middle of (5, 5), that far to the side of it for who then goes that way. */
    stand(facing: Facing, aside: number) {
      const middle = 5.5 * TILE
      const foot = actorFoot(hero)
      hero.pos.x += middle - foot.x + (WAY[facing][0] ? 0 : aside)
      hero.pos.y += middle - foot.y + (WAY[facing][0] ? aside : 0)
      game.frame(1, 1)
    },
    hold(facing: Facing, ms: number, frameMs: number, each?: () => void, way = WAY[facing]) {
      const [moveX, moveY] = way
      for (let left = ms; left > 0; left -= frameMs) {
        Object.assign(touch, { moveX, moveY })
        game.frame(1, frameMs)
        each?.()
      }
      Object.assign(touch, { moveX: 0, moveY: 0 })
      game.frame(1, frameMs)
    },
    act() {
      touch.actionHeld = true
      game.frame()
      touch.actionHeld = false
      game.frame()
    },
    /** In tiles from the middle of (5, 5): how far that way, and how far to the side. */
    gone(facing: Facing): { ahead: number; aside: number } {
      const { x, y } = actorFoot(hero)
      const [dx, dy] = [x / TILE - 5.5, y / TILE - 5.5]
      const [wayX, wayY] = WAY[facing]
      return wayX ? { ahead: dx * wayX, aside: dy } : { ahead: dy * wayY, aside: dx }
    },
  }
}

/** The cell so many tiles that way from (5, 5), and so many to its side. */
function cell(facing: Facing, ahead: number, aside: number): Cell {
  const [x, y] = WAY[facing]
  return x ? [5 + x * ahead, 5 + aside] : [5 + aside, 5 + y * ahead]
}

const OPENINGS: Record<string, (facing: Facing) => Cell[]> = {
  'a gap in a wall': (facing) => [-3, -2, -1, 1, 2, 3].map((aside) => cell(facing, 1, aside)),
  'a bridge': (facing) => [1, 2, 3, 4].flatMap((ahead) => [cell(facing, ahead, -1), cell(facing, ahead, 1)]),
  'the corner of a house': (facing) => [1, 2, 3].flatMap((ahead) => [cell(facing, ahead, -1), cell(facing, ahead, -2)]),
}

const pressed = [
  { type: 'trigger', on: 'action-button' },
  { type: 'actions', actions: [{ id: 'a', type: 'show-text', text: 'Hello' }] },
]

export default async () => {
  await describe('round a corner in a run', async () => {
    if (!DOM_AVAILABLE) return

    for (const [what, walls] of Object.entries(OPENINGS)) {
      await it(`gets past ${what} from every place in the row, and looks where it is held`, async () => {
        for (const facing of FACINGS) {
          const game = await play({ walls: walls(facing) })
          for (const frameMs of FRAMES_MS) {
            for (const aside of [-7.9, -6, -4.5, -3, 3, 4.5, 6, 7.9]) {
              game.stand(facing, aside)
              const seen = new Set<unknown>()
              game.hold(facing, 800, frameMs, () => {
                const { facing: looks, currentRole } = game.hero.get(PlayerActorComponent) ?? {}
                seen.add(looks).add(currentRole)
              })
              const where = [what, facing, frameMs, aside]
              expect([...where, game.gone(facing).ahead > 2]).toStrictEqual([...where, true])
              expect([...seen]).toStrictEqual([facing, `walk-${facing}`])
            }
          }
        }
      })
    }

    await it('stays at a wall it is held against, also at its end', async () => {
      for (const facing of FACINGS) {
        const game = await play({ walls: [cell(facing, 1, 0), cell(facing, 1, -1)] })
        for (const frameMs of FRAMES_MS) {
          for (const aside of [0, 4, 7.5]) {
            game.stand(facing, aside)
            game.hold(facing, 1500, frameMs)
            const { ahead, aside: now } = game.gone(facing)
            expect([facing, aside, ahead < 0.5, Math.abs(now * TILE - aside) < 0.5]).toStrictEqual([
              facing,
              aside,
              true,
              true,
            ])
          }
        }
      }
    })

    await it('says once where it is held, and again after it went on', async () => {
      const game = await play({ walls: [cell('up', 1, 0), cell('up', 1, 1), cell('right', 2, 0)] })
      game.stand('up', 0)
      game.hold('up', 1000, 17)
      expect(game.blocked).toStrictEqual(['room 5,4'])
      game.hold('down', 200, 17)
      game.hold('up', 1000, 17)
      expect(game.blocked).toStrictEqual(['room 5,4', 'room 5,4'])
      game.stand('left', 0)
      game.hold('left', 300, 17)
      expect(game.blocked.length).toBe(2)
    })

    await it('walks over a wall the author makes a bridge during the run', async () => {
      const game = await play({ walls: [cell('up', 1, 0), cell('up', 1, -1), cell('up', 1, 1)] })
      game.stand('up', 0)
      game.hold('up', 500, 17)
      expect(game.gone('up').ahead < 0.5).toBe(true)
      game.changeWall({ solid: undefined, tileProperties: { carries: true } })
      game.hold('up', 800, 17)
      expect(game.gone('up').ahead > 2).toBe(true)
    })

    await it('goes along a wall on a slant as fast as in the open', async () => {
      const game = await play({ walls: [2, 3, 4, 5, 6, 7, 8, 9].map((x): Cell => [x, 4]) })
      game.stand('up', 0)
      game.hold('up', 510, 17, undefined, [Math.SQRT1_2, -Math.SQRT1_2])
      const { ahead, aside } = game.gone('up')
      expect([ahead < 0.5, Math.abs(aside - 0.51 * 6 * Math.SQRT1_2) < 0.1]).toStrictEqual([true, true])
    })

    await it('turns to a chest and opens it, also half beside it', async () => {
      const chest = { id: 'chest', at: cell('up', 1, 0), components: [{ type: 'collision' }, ...pressed] }
      for (const aside of [0, 5, 8.5, 11]) {
        const game = await play({ things: [chest] })
        game.stand('up', aside)
        game.hold('up', 1000, 17)
        expect([aside, Math.abs(game.gone('up').aside * TILE - aside) < 0.5]).toStrictEqual([aside, true])
        expect(game.gone('up').ahead < 0.5).toBe(true)
        game.act()
        expect([aside, ...game.fired]).toStrictEqual([aside, 'chest'])
      }
    })

    await it('stays before somebody with hit points it is half beside', async () => {
      const enemy = {
        id: 'enemy',
        at: cell('up', 1, -1),
        components: [{ type: 'collision' }, { type: 'stats', maxHp: 3 }],
      }
      const game = await play({ things: [enemy] })
      game.stand('up', -6)
      game.hold('up', 800, 17)
      const { ahead, aside } = game.gone('up')
      expect([ahead < 0.5, Math.round(aside * TILE)]).toStrictEqual([true, -6])
    })

    await it('goes round a thing that has no answer', async () => {
      const game = await play({ things: [{ id: 'post', at: cell('up', 1, -1), components: [{ type: 'collision' }] }] })
      game.stand('up', -6)
      game.hold('up', 800, 17)
      expect(game.gone('up').ahead > 2).toBe(true)
    })

    await it('comes onto no door beside the way', async () => {
      const door = { id: 'door', at: cell('up', 1, 1), components: [{ type: 'trigger', on: 'walk-onto' }] }
      const game = await play({ walls: [cell('up', 1, 0), cell('up', 1, -1)], things: [door] })
      for (const aside of [4, 6, 7.5]) {
        game.stand('up', aside)
        game.hold('up', 1500, 17)
      }
      expect(game.fired).toStrictEqual([])
    })

    await it('knows half walls, slopes and round posts', async () => {
      const rectangle = (x: number, y: number, width: number, height: number): ColliderShape => ({
        type: 'rectangle',
        width,
        height,
        offset: { x, y },
      })
      // The wall to the left of the way: its right half blocks, its left half, a slope, a post.
      const shapes: Record<string, ColliderShape> = {
        near: rectangle(8, 0, 8, 16),
        far: rectangle(0, 0, 8, 16),
        slope: {
          type: 'polygon',
          points: [
            { x: 0, y: 16 },
            { x: 16, y: 16 },
            { x: 0, y: 0 },
          ],
        },
        post: { type: 'circle', radius: 8, offset: { x: 8, y: 8 } },
      }
      for (const [name, shape] of Object.entries(shapes)) {
        const game = await play({ walls: [cell('up', 1, -1)], shapes: [shape] })
        for (const frameMs of FRAMES_MS) {
          for (const aside of [-7.9, -5, -3]) {
            game.stand('up', aside)
            game.hold('up', 1000, frameMs)
            const where = [name, frameMs, aside]
            const { ahead, aside: now } = game.gone('up')
            expect([...where, ahead > 2]).toStrictEqual([...where, true])
            // What is not in the way leads nobody aside.
            if (name === 'far') expect([...where, Math.round(now * TILE * 10) / 10]).toStrictEqual([...where, aside])
          }
        }
      }
    })
  })
}
