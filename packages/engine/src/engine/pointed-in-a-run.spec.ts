/**
 * Where a finger points in a played project, the hero goes: round what stands
 * there, on their own feet, until somebody wants something else.
 */

import { named } from '../utils/named.fixture.ts'
import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import {
  GroundEffectComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  StatsRuntimeComponent,
  TapWalkComponent,
  TileTransformComponent,
  TouchInputComponent,
} from '../components/index.ts'
import { actorFoot } from '../services/actor-tile.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { applyEntityUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { steeringOf } from '../utils/heroes.fixture.ts'
import { heard } from '../utils/heard.fixture.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'
import { showOn } from './two-heroes-rig.ts'

const TILE = 16
const SIZE = 12
/** 60, 20, 10 and 4 frames a second. */
const FRAMES_MS = [17, 50, 100, 250]

interface Setup {
  hero?: [number, number]
  walls?: [number, number][]
  things?: { id: string; x: number; y: number; components: unknown[] }[]
  fighting?: boolean
  /** Where the hero swims. */
  water?: [number, number][]
  carrying?: boolean
}

const stone = (id: string, x: number, y: number) => ({
  id,
  x,
  y,
  components: [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, { type: 'carriable' }],
})

async function play({
  hero: [heroX, heroY] = [1, 5],
  walls = [],
  things = [],
  fighting = false,
  water = [],
  carrying = false,
}: Setup = {}) {
  Logger.getInstance().clearAppenders()
  const isIn = (tiles: [number, number][], x: number, y: number) =>
    tiles.some(([tileX, tileY]) => tileX === x && tileY === y)
  const game = await open((maps) => {
    maps.room.columns = maps.room.rows = SIZE
    maps.room.layers[0].sprites = Array.from({ length: SIZE * SIZE }, (_, i) => {
      const [x, y] = [i % SIZE, Math.floor(i / SIZE)]
      return {
        x,
        y,
        spriteSetId: 'tiles',
        spriteId: Number(isIn(water, x, y)),
        ...(isIn(walls, x, y) && { solid: true }),
      }
    })
  })
  const { engine, data } = game
  const { loader } = engine as unknown as { loader: { resource: { spriteSetResources: Map<string, unknown> } } }
  const tiles = ['grass', 'water'].map((surface, id) => ({ id, tileProperties: { walkable: true, surface } }))
  loader.resource.spriteSetResources.set('tiles', {
    data: { id: 'tiles', sprites: tiles },
    sprites: {},
    animations: {},
  })
  Object.assign(engine.excalibur.screen, { screenToWorldCoordinates: (at: { x: number; y: number }) => at })
  const define = (id: string, components: unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components } as unknown as EntityDefinition)
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  define('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 6 },
    { type: 'stats', maxHp: 99 },
    { type: 'hurtbox' },
    { type: 'weapon', damage: 1, reachTiles: 1, swingMs: 250 },
  ])
  applyGameSystemsSet(data, {
    'combat-action': { enabled: fighting },
    swimming: { enabled: water.length > 0 },
    carrying: { enabled: carrying },
  })
  game.maps.room.objectPlacements = [{ ...place('spawn', heroX), tileY: heroY }]
  for (const { id, x, y, components } of things) {
    define(id, components)
    game.maps.room.objectPlacements.push({ ...place(id, x), tileY: y })
  }
  engine.projectChanged()
  await engine.loadMap('room')
  engine.setRuntimeMode(true)
  game.frame(30)
  const hero = game.heroes()[0] as Actor
  const said: string[] = []
  const fired: unknown[] = []
  const nameOf = (id: number) =>
    game
      .entities()
      .find((entity) => entity.id === id)
      ?.get(PlacementIdComponent)?.id
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(heard(text)))
  engine.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId }) => void fired.push(nameOf(entityId)))
  const tile = () => {
    const { x, y } = actorFoot(hero)
    return [Math.floor(x / TILE), Math.floor(y / TILE)]
  }
  return {
    ...game,
    hero,
    said,
    fired,
    tile,
    thing: (id: string) => game.entities().find((e) => e.get(PlacementIdComponent)?.id === id) as Actor,
    tap: (x: number, y: number) =>
      engine.mapEvents?.emit(EngineEvent.POINTER_TAP, { screenPos: { x: (x + 0.5) * TILE, y: (y + 0.5) * TILE } }),
    isWalking: () => game.heroes()[0]?.has(TapWalkComponent) ?? false,
    marks: () =>
      game
        .entities()
        .filter(({ name }) => name === 'way-mark')
        .map((mark) => [Math.floor((mark as Actor).pos.x / TILE), Math.floor((mark as Actor).pos.y / TILE)]),
    wait(ms: number, frameMs = 17, each?: () => void) {
      for (let left = ms; left > 0; left -= frameMs) {
        game.frame(1, frameMs)
        each?.()
      }
    },
  }
}

const solid = { type: 'collision' }
const button = { type: 'trigger', on: 'action-button' }
const says = (text: string) => ({ type: 'dialogue', lines: [text] })
/** A wall across the room with a gap at its upper end. */
const wallWithGap: [number, number][] = Array.from({ length: SIZE - 1 }, (_, i) => [5, i + 1])

export default async () => {
  await describe('a tap on the ground', async () => {
    if (!DOM_AVAILABLE) return

    await it('leads the hero there, round a wall and never through it, at any frame rate', async () => {
      for (const frameMs of FRAMES_MS) {
        const game = await play({ walls: wallWithGap })
        const inWall: number[][] = []
        game.tap(9, 9)
        expect(game.marks()).toStrictEqual([[9, 9]])
        game.wait(7000, frameMs, () => {
          const { x, y } = actorFoot(game.hero)
          // The whole of the feet, not only their middle.
          if (y + 3.9 > TILE && x + 5.9 > 5 * TILE && x - 5.9 < 6 * TILE) inWall.push([x, y])
        })
        expect([frameMs, game.tile(), inWall]).toStrictEqual([frameMs, [9, 9], []])
        expect([game.isWalking(), game.marks()]).toStrictEqual([false, []])
      }
    })

    await it('stops on the tile before a door, however uneven the frames are', async () => {
      const wayOut = { type: 'teleport', targetMapId: 'room', targetTileX: 1, targetTileY: 1 }
      const door = { id: 'door', x: 6, y: 9, components: [{ type: 'trigger', on: 'walk-onto' }, wayOut] }
      const game = await play({ hero: [6, 2], things: [door] })
      let furthest = 0
      const look = () => {
        furthest = Math.max(furthest, actorFoot(game.hero).y)
      }
      for (let turn = 0; turn < 24; turn++) {
        game.tap(6, turn % 2 ? 2 : 8)
        // One long frame wherever on the way, and short ones around it.
        for (let i = 0; i < 90; i++) game.wait(1, i % 23 === turn % 23 ? 250 : [17, 90, 40][turn % 3], look)
        expect([turn, game.tile(), game.fired]).toStrictEqual([turn, [6, turn % 2 ? 2 : 8], []])
      }
      expect(furthest < 8.6 * TILE).toBe(true)
    })

    await it('ends with the hero looking where they went, whichever frame takes a little longer', async () => {
      const turned: string[] = []
      for (const [x, y, facing] of [
        [6, 2, 'up'],
        [6, 9, 'down'],
        [2, 5, 'left'],
        [10, 5, 'right'],
      ] as const) {
        for (let late = 0; late < 12; late++) {
          const game = await play({ hero: [6, 5] })
          game.tap(x, y)
          // A long frame is cut into even steps; these are what a browser gives at 60 frames a second.
          for (let i = 0; i < 90; i++) game.frame(1, i % 12 === late ? 18 : 16)
          const now = game.hero.get(PlayerActorComponent)?.facing
          const { x: footX, y: footY } = actorFoot(game.hero)
          const off = Math.hypot(footX - (x + 0.5) * TILE, footY - (y + 0.5) * TILE)
          if (now !== facing || off > 1 || game.isWalking()) turned.push(`${facing} ${late}: ${now}, ${off} px off`)
        }
      }
      expect(turned).toStrictEqual([])
    })

    await it('gets wherever it says it gets, from any spot between any walls', async () => {
      let seed = 5
      const random = (n: number) => {
        seed = (seed * 16807) % 2147483647
        return seed % n
      }
      for (let round = 0; round < 24; round++) {
        const walls: [number, number][] = Array.from({ length: 36 }, () => [random(SIZE), random(SIZE)] as const)
          .filter(([x, y]) => x !== 5 || y !== 5)
          .map(([x, y]) => [x, y])
        const isWall = (x: number, y: number) => walls.some(([wallX, wallY]) => wallX === x && wallY === y)
        const game = await play({ hero: [5, 5], walls })
        // As far from the middle of the tile as the stick leaves one there.
        game.hero.pos.x += random(5) - 2
        game.hero.pos.y += random(9) - 4
        const [x, y] = [random(SIZE), random(SIZE)]
        game.tap(x, y)
        const way = game.hero.get(TapWalkComponent)
        const isMeantToArrive = way?.arrives ?? false
        expect([round, isMeantToArrive && isWall(x, y)]).toStrictEqual([round, false])
        const inWall: number[][] = []
        game.wait(9000, FRAMES_MS[round % FRAMES_MS.length], () => {
          const feet = actorFoot(game.hero)
          for (const [dx, dy] of [
            [-5.9, -3.9],
            [5.9, -3.9],
            [-5.9, 3.9],
            [5.9, 3.9],
          ]) {
            const at = [Math.floor((feet.x + dx) / TILE), Math.floor((feet.y + dy) / TILE)]
            if (isWall(at[0], at[1])) inWall.push(at)
          }
        })
        expect([round, game.isWalking(), inWall]).toStrictEqual([round, false, []])
        if (isMeantToArrive) expect([round, game.tile()]).toStrictEqual([round, [x, y]])
      }
    })

    await it('goes round somebody who stands in the way, and to the middle of the tile', async () => {
      const game = await play({ things: [{ id: 'ann', x: 4, y: 5, components: [solid] }] })
      game.tap(8, 5)
      game.wait(3000)
      const { x, y } = actorFoot(game.hero)
      expect([Math.round(x), Math.round(y)]).toStrictEqual([8 * TILE + 8, 5 * TILE + 8])
    })

    await it('takes a bridge that is about as near, and swims where the way round is long', async () => {
      /** A river of two columns over the whole room, with a bridge in one row. */
      const river = (bridge: number) =>
        Array.from({ length: 2 * SIZE }, (_, i): [number, number] => [5 + (i % 2), Math.floor(i / 2)]).filter(
          ([, y]) => y !== bridge,
        )
      for (const [bridge, swims] of [
        [6, false],
        [7, false],
        [9, true],
        [11, true],
      ] as const) {
        const game = await play({ hero: [4, 5], water: river(bridge) })
        let wet = false
        game.tap(7, 5)
        game.wait(4000, 17, () => {
          wet ||= game.hero.has(GroundEffectComponent)
        })
        expect([bridge, game.tile(), wet]).toStrictEqual([bridge, [7, 5], swims])
      }
    })

    await it('leads out of a wall the hero arrived in, and into none after', async () => {
      const block: [number, number][] = [3, 4, 5, 6, 7].flatMap((y) => [4, 5, 6].map((x): [number, number] => [x, y]))
      const game = await play({ hero: [5, 5], walls: [...block, [9, 4], [9, 5], [9, 6]] })
      game.wait(500)
      expect(game.tile()).toStrictEqual([5, 5])
      game.tap(10, 5)
      game.wait(4000, 17, () => {
        const [x, y] = game.tile()
        if (x === 9 && y > 3 && y < 7) throw new Error('through a wall')
      })
      expect(game.tile()).toStrictEqual([10, 5])
      game.tap(5, 5)
      game.wait(4000)
      expect(block.some(([x, y]) => x === game.tile()[0] && y === game.tile()[1])).toBe(false)
    })

    await it('goes as near as it can, and says no where that is where the hero is', async () => {
      const walls: [number, number][] = Array.from({ length: SIZE }, (_, y) => [5, y])
      const game = await play({ walls })
      const blocked: unknown[] = []
      game.engine.events.on(EngineEvent.WAY_BLOCKED, ({ tiles }) => blocked.push(tiles))
      game.tap(9, 7)
      expect(game.marks()).toStrictEqual([[4, 7]])
      game.wait(3000)
      expect(game.tile()).toStrictEqual([4, 7])
      game.tap(9, 7)
      expect([game.isWalking(), game.marks()]).toStrictEqual([false, [[9, 7]]])
      expect(blocked).toStrictEqual([[{ tileX: 9, tileY: 7 }], [{ tileX: 9, tileY: 7 }]])
      game.wait(1000)
      expect(game.marks()).toStrictEqual([])
    })

    await it('walks to the new place on a second tap', async () => {
      const game = await play()
      game.tap(9, 5)
      game.wait(400)
      game.tap(3, 9)
      expect(game.marks()).toStrictEqual([[3, 9]])
      game.wait(2500)
      expect(game.tile()).toStrictEqual([3, 9])
    })

    await it('ends with a push of the stick, a hit, a scene and a pause', async () => {
      const ends: Record<string, (game: Awaited<ReturnType<typeof play>>) => void> = {
        stick: (game) => {
          Object.assign(SessionState.get(game.scene(), TouchInputComponent) ?? {}, { moveY: 1 })
          game.frame()
          Object.assign(SessionState.get(game.scene(), TouchInputComponent) ?? {}, { moveY: 0 })
        },
        hit: ({ engine, hero }) => engine.mapEvents?.emit(EngineEvent.DAMAGE_DEALT, { target: named(hero), amount: 0 }),
        scene: ({ scene, hero }) => startMoveRoute(scene(), hero, [{ kind: 'pause', ms: 30 }], {}),
        pause: ({ engine }) => {
          engine.pauseRun()
          engine.resumeRun()
        },
      }
      for (const [what, end] of Object.entries(ends)) {
        const game = await play()
        game.tap(10, 5)
        game.wait(300)
        expect([what, game.isWalking()]).toStrictEqual([what, true])
        end(game)
        game.wait(100)
        const at = game.hero.pos.x
        game.wait(500)
        expect([what, game.isWalking(), game.marks(), game.hero.pos.x === at]).toStrictEqual([what, false, [], true])
      }
    })

    await it('steps on plates as with the stick, and leads past a door, not through it', async () => {
      const plate = { id: 'plate', x: 3, y: 5, components: [{ type: 'trigger', on: 'walk-onto' }] }
      const door = {
        id: 'door',
        x: 6,
        y: 5,
        components: [
          { type: 'trigger', on: 'walk-onto' },
          { type: 'teleport', targetMapId: 'cave', targetTileX: 0, targetTileY: 0 },
        ],
      }
      const game = await play({ things: [plate, door] })
      game.tap(9, 5)
      game.wait(3000)
      expect([game.tile(), game.fired]).toStrictEqual([[9, 5], ['plate']])
      const asked: string[] = []
      game.engine.events.on(EngineEvent.TELEPORT_REQUESTED, ({ targetMapId }) => void asked.push(targetMapId))
      game.tap(6, 5)
      game.wait(1500)
      expect(asked).toStrictEqual(['cave'])
    })

    await it('is nothing while one edits, and nothing for a text that is open or just was', async () => {
      const game = await play({ things: [{ id: 'sign', x: 2, y: 5, components: [solid, button, says('Hello')] }] })
      game.engine.setRuntimeMode(false)
      game.frame(2)
      game.tap(9, 9)
      expect(game.isWalking()).toBe(false)
      game.engine.setRuntimeMode(true)
      game.frame(30)
      game.tap(2, 5)
      game.wait(200)
      expect(game.said).toStrictEqual(['Hello'])
      // One tap to show all of it, one to close it, and one too many.
      for (let i = 0; i < 3; i++) {
        game.tap(9, 9)
        game.wait(100)
        expect(game.isWalking()).toBe(false)
      }
      game.wait(400)
      game.tap(9, 9)
      expect(game.isWalking()).toBe(true)
    })
  })

  await describe('a tap on something', async () => {
    if (!DOM_AVAILABLE) return

    await it('goes there and does it, once', async () => {
      for (const frameMs of FRAMES_MS) {
        const sign = { id: 'sign', x: 8, y: 8, components: [solid, button, says('Hello')] }
        const game = await play({ things: [sign] })
        game.tap(8, 8)
        game.wait(3000, frameMs)
        expect([frameMs, game.said, game.fired]).toStrictEqual([frameMs, ['Hello'], ['sign']])
        expect(steeringOf(game.scene())?.actionHeld).toBe(false)
      }
    })

    await it('lifts a stone, puts it down in front, and walks on by a tap anywhere else', async () => {
      const run = await play({ carrying: true, things: [stone('stone', 6, 5), stone('other', 6, 9)] })
      const at = () => {
        const { tileX, tileY } = run.thing('stone').get(TileTransformComponent) ?? {}
        return [tileX, tileY]
      }
      run.tap(6, 5)
      run.frame(200)
      expect([run.tile(), at(), run.isWalking()]).toStrictEqual([[5, 5], [undefined, undefined], false])
      run.tap(3, 5)
      run.frame(200)
      expect([run.tile(), at()]).toStrictEqual([
        [3, 5],
        [undefined, undefined],
      ])
      // They look to the left now. One tile further is in no way in front.
      run.tap(1, 5)
      run.frame(200)
      expect(run.tile()).toStrictEqual([1, 5])
      run.tap(2, 5)
      run.frame(200)
      expect([run.tile(), at()]).toStrictEqual([
        [2, 5],
        [undefined, undefined],
      ])
      run.tap(3, 5)
      run.frame(20)
      expect([run.tile(), at(), run.isWalking()]).toStrictEqual([[2, 5], [3, 5], false])
      // Without anything over the head it is a way as ever.
      run.tap(2, 4)
      run.frame(200)
      expect(run.tile()).toStrictEqual([2, 4])
    })

    await it('presses the button by a tap on its word, wherever that is', async () => {
      const run = await play({ carrying: true, things: [stone('stone', 6, 5)] })
      showOn(run.scene().engine, { width: 384, height: 384 })
      const tapWord = () => {
        const word = run.entities().find(({ name, isActive }) => name === 'hud-prompt' && isActive) as Actor
        const { width = 0, height = 0 } = word.graphics.current ?? {}
        run.engine.mapEvents?.emit(EngineEvent.POINTER_TAP, {
          screenPos: { x: word.pos.x + width / 2, y: word.pos.y + height / 2 },
        })
        run.frame(20)
      }
      const isCarried = () => !run.thing('stone').has(TileTransformComponent)
      run.tap(5, 5)
      run.frame(200)
      expect([run.tile(), isCarried()]).toStrictEqual([[5, 5], false])
      tapWord()
      expect([run.tile(), isCarried()]).toStrictEqual([[5, 5], true])
      tapWord()
      expect([run.tile(), isCarried()]).toStrictEqual([[5, 5], false])
      // Its word was "Throw".
      expect(run.thing('stone').get(TileTransformComponent)?.tileX).toBe(8)
    })

    await it('goes beside somebody who has no words yet, not onto them, and tells the maker', async () => {
      const silent = { type: 'dialogue', lines: ['', { en: ' ' }] }
      const ann = { id: 'ann', x: 8, y: 5, components: [button, silent] }
      const game = await play({ things: [ann] })
      let told = 0
      game.engine.events.on(EngineEvent.WORDS_MISSING, () => told++)
      game.tap(8, 5)
      game.wait(3000)
      const [x, y] = game.tile()
      expect(Math.abs(x - 8) + Math.abs(y - 5)).toBe(1)
      expect([told, game.said]).toStrictEqual([1, []])
    })

    await it('walks onto what was never meant to speak', async () => {
      const plate = { id: 'plate', x: 8, y: 5, components: [button] }
      const game = await play({ things: [plate] })
      let told = 0
      game.engine.events.on(EngineEvent.WORDS_MISSING, () => told++)
      game.tap(8, 5)
      game.wait(3000)
      expect([game.tile(), told]).toStrictEqual([[8, 5], 0])
    })

    await it('stops below somebody where the heads of both are seen', async () => {
      const ann = { id: 'ann', x: 8, y: 3, components: [solid, button, says('Hi.')] }
      const lowerEdge = [8, 5 * TILE - 4]
      // From below, from aside, and from a spot on that tile that is nearer to them.
      for (const hero of [
        [8, 9],
        [5, 8],
        [8, 4],
      ] as [number, number][]) {
        const game = await play({ hero, things: [ann] })
        game.tap(8, 3)
        game.wait(3000)
        const { x, y } = actorFoot(game.hero)
        expect([hero, Math.floor(x / TILE), Math.round(y), game.said]).toStrictEqual([hero, ...lowerEdge, ['Hi.']])
      }
    })

    await it('does nothing from afar where nobody gets to it', async () => {
      const walls: [number, number][] = Array.from({ length: SIZE }, (_, y) => [5, y])
      const sign = { id: 'sign', x: 8, y: 8, components: [solid, button, says('Hello')] }
      const game = await play({ walls, things: [sign] })
      game.tap(8, 8)
      game.wait(3000)
      expect([game.tile(), game.said, game.isWalking()]).toStrictEqual([[4, 8], [], false])
    })

    await it('speaks across a counter that has the words, and to nobody through a wall', async () => {
      const keeper = { id: 'keeper', x: 8, y: 2, components: [solid, button, says('Mine')] }
      const row = Array.from({ length: SIZE }, (_, x): [number, number] => [x, 3])
      const counter = { id: 'counter', x: 8, y: 3, components: [solid, button, says('What do you want?')] }
      const beside = { ...counter, id: 'beside', x: 7 }
      for (const [things, said] of [
        [[keeper, counter], ['What do you want?']],
        [[keeper, beside], []],
        [[keeper], []],
      ] as const) {
        const walls = row.filter(([x]) => !things.some((thing) => thing.y === 3 && thing.x === x))
        const game = await play({ walls, things: [...things] })
        game.tap(8, 2)
        game.wait(3000)
        expect([game.tile(), game.said, game.isWalking()]).toStrictEqual([[8, 4], said, false])
      }
    })

    await it('does not lift a stone that lies before somebody it cannot get to', async () => {
      const keeper = { id: 'keeper', x: 8, y: 5, components: [solid, button, says('Good day')] }
      const walls: [number, number][] = [4, 6].flatMap((y) => [6, 7, 8, 9].map((x): [number, number] => [x, y]))
      const game = await play({ carrying: true, walls: [...walls, [9, 5]], things: [keeper, stone('stone', 7, 5)] })
      game.tap(8, 5)
      game.wait(3000)
      expect([game.tile(), game.said, game.fired, game.isWalking()]).toStrictEqual([[6, 5], [], [], false])
    })

    await it('catches up with somebody who walks about', async () => {
      const ann = {
        id: 'ann',
        x: 8,
        y: 3,
        components: [
          { type: 'movement', tilesPerSec: 2 },
          {
            type: 'npc-route',
            behavior: 'route',
            waypoints: [
              { tileX: 8, tileY: 3 },
              { tileX: 8, tileY: 10 },
            ],
          },
          solid,
          button,
          says('Hello'),
        ],
      }
      for (const later of [0, 700, 1900]) {
        const game = await play({ things: [ann] })
        game.wait(later)
        const at = game.thing('ann').get(TileTransformComponent)
        game.tap(at?.tileX ?? 0, at?.tileY ?? 0)
        const from = at?.tileY
        game.wait(3000)
        expect([later, at?.tileY !== from, game.said]).toStrictEqual([later, true, ['Hello']])
      }
    })

    await it('walks up to an enemy and strikes once a tap', async () => {
      const enemy = (behaviour: string, more: unknown[] = []) => ({
        id: 'slime',
        x: 8,
        y: 6,
        components: [
          { type: 'movement', tilesPerSec: 2 },
          { type: 'stats', maxHp: 3 },
          { type: 'hostile', behaviour, aggroTiles: 9, contactDamage: 0 },
          { type: 'hurtbox' },
          ...more,
        ],
      })
      const wordless = [solid, button, { type: 'dialogue', lines: [''] }]
      for (const slime of [enemy('chase'), enemy('stationary', [solid]), enemy('stationary', wordless)]) {
        for (const frameMs of FRAMES_MS) {
          const game = await play({ things: [slime], fighting: true })
          const hp = () => game.thing('slime').get(StatsRuntimeComponent)?.hp
          for (const left of [2, 1]) {
            const { x, y } = game.thing('slime').pos
            game.tap(x / TILE - 0.5, y / TILE - 0.5)
            game.wait(3000, frameMs)
            expect([frameMs, left, hp()]).toStrictEqual([frameMs, left, left])
          }
        }
      }
    })

    await it('steps nearer to an enemy it is in line with, but out of reach of', async () => {
      const components = [
        { type: 'stats', maxHp: 3 },
        { type: 'hostile', behaviour: 'stationary' },
        { type: 'hurtbox' },
      ]
      for (const [dx, dy] of [
        [-1.21, 0],
        [1.21, 0],
        [0, 1.21],
      ]) {
        const { hero, thing, tap, wait } = await play({
          things: [{ id: 'slime', x: 6, y: 6, components }],
          fighting: true,
        })
        const [from, to] = [actorFoot(hero), actorFoot(thing('slime'))]
        hero.pos.x += to.x + dx * TILE - from.x
        hero.pos.y += to.y + dy * TILE - from.y
        tap(6, 6)
        wait(1500)
        expect([dx, dy, thing('slime').get(StatsRuntimeComponent)?.hp]).toStrictEqual([dx, dy, 2])
      }
    })
  })
}
