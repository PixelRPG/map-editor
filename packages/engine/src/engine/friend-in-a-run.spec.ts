/**
 * Somebody comes along, in a played project: around corners, through doors,
 * out of a save, into water, home again, and with the switch off.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Logger } from 'excalibur'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import {
  CompanionComponent,
  conditionStateFor,
  emptyPlayerRecord,
  emptySaveRecord,
  EntityStatesComponent,
  GameSaveStateComponent,
  GroundEffectComponent,
  heldViewOf,
  MenuStateComponent,
  PlacementIdComponent,
  PlayerActorComponent,
  TileTransformComponent,
  TouchInputComponent,
} from '../components/index.ts'
import type { SaveFile } from '../format/save-file.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { actorFootOffset, actorTile } from '../services/actor-tile.ts'
import { memorySaves } from '../services/memory-save-store.ts'
import { topMenuPage } from '../services/menu-state.ts'
import { MENU_WORDS } from '../services/menu-words.ts'
import { startMoveRoute } from '../services/move-route.ts'
import { runConditionState } from '../services/run-condition-state.ts'
import { taskStatuses } from '../services/task-list.ts'
import { applyEntityUpsert, applyFlagUpsert, applyGameSystemsSet } from '../sync/project-operations.ts'
import { type Condition, evaluateCondition } from '../types/data/Condition.ts'
import type { EntityDefinition, Facing } from '../types/data/index.ts'
import type { MoveStep } from '../types/data/move-route.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE, open, place } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const JOIN = { id: 'join', type: 'friend-join', target: 'this' }
const LEAVE = { id: 'leave', type: 'friend-leave' }
const say = (text: string) => ({ id: `say-${text}`, type: 'show-text', text })
const asks = (condition: Condition, then: unknown[], otherwise: unknown[]) => ({
  id: 'asks',
  type: 'if',
  condition,
  // biome-ignore lint/suspicious/noThenProperty: the authored JSON key of an `if` block.
  then,
  otherwise,
})
const at = (id: string, tileX: number, tileY: number, defId = id) => ({ ...place(id, tileX, defId), tileY })
const walk = (dir: Facing, tiles = 1): MoveStep => ({ kind: 'walk', dir, tiles })
const MOVES: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }

interface Cast {
  /** What Ann's list does. */
  actions?: unknown[]
  components?: unknown[]
  on?: boolean
  /** The hero has a weapon and Ann is somebody who could be fought. */
  fighting?: boolean
  /** What Ann does as an enemy. */
  behaviour?: string
  /** Water right of column 2, in both maps. */
  water?: boolean
}

/**
 * Two maps of 6 × 6. The hero begins at (1, 1), Ann lives right beside them
 * at (2, 1) and Ben at (4, 4), all in the room.
 */
async function play({
  actions = [JOIN],
  components = [],
  on = true,
  water = false,
  fighting = false,
  behaviour = 'chase',
}: Cast = {}) {
  Logger.getInstance().clearAppenders()
  const game = await open((maps) => {
    for (const map of Object.values(maps)) {
      map.layers[0].sprites = Array.from({ length: 36 }, (_, i) => ({
        x: i % 6,
        y: Math.floor(i / 6),
        spriteSetId: 'tiles',
        spriteId: water && i % 6 > 2 ? 1 : 0,
      }))
    }
  })
  const { engine, data, maps } = game
  const { loader } = engine as unknown as {
    loader: Pick<ProjectLoader, 'teleport'> & {
      resource: { spriteSetResources: Map<string, SpriteSetResource>; maps: Map<string, unknown> }
    }
  }
  loader.resource.spriteSetResources.set('tiles', {
    data: {
      id: 'tiles',
      sprites: [
        { id: 0, tileProperties: { walkable: true } },
        { id: 1, tileProperties: { walkable: true, surface: 'water' } },
      ],
    },
    sprites: {},
    animations: {},
  } as unknown as SpriteSetResource)
  const define = (id: string, components: unknown[], states?: unknown[]) =>
    applyEntityUpsert(data, { id, name: id, components, states } as unknown as EntityDefinition)
  const person = (actions: unknown[], more: unknown[] = []) => [
    { type: 'movement', tilesPerSec: 4 },
    { type: 'collision' },
    { type: 'trigger', on: 'action-button' },
    { type: 'actions', actions },
    ...more,
  ]
  define('h1', [
    { type: 'visual', spriteSetId: 'none', spriteId: 0 },
    { type: 'movement', tilesPerSec: 4 },
    ...(fighting ? [{ type: 'stats', maxHp: 3 }, { type: 'hurtbox' }, { type: 'weapon' }] : []),
  ])
  define('spawn', [{ type: 'spawn-point', spawnId: 'player' }])
  const enemy = { type: 'hostile', behaviour, aggroTiles: 9, contactDamage: 1, respawn: false }
  const foe = [{ type: 'stats', maxHp: 1 }, { type: 'hurtbox' }, enemy]
  define('ann', person(actions, fighting ? [...components, ...foe] : components))
  define('ben', person([JOIN]))
  define('crate', [{ type: 'collision' }])
  applyFlagUpsert(data, { id: 'met', name: 'met', kind: 'yes-no', initial: false, scope: 'game' })
  const enabled = { companion: on, swimming: water, 'combat-action': fighting }
  applyGameSystemsSet(
    data,
    Object.fromEntries(
      Object.entries(enabled).map(([id, on]) => [
        id,
        { enabled: on, ...(id === 'combat-action' && { config: { heroGetsUp: true } }) },
      ]),
    ),
  )
  maps.room.objectPlacements = [at('spawn', 1, 1), at('p-ann', 2, 1, 'ann'), at('p-ben', 4, 4, 'ben')]
  maps.cave.objectPlacements = [at('spawn', 1, 1)]
  engine.projectChanged()
  await engine.loadMap('room')
  // The rig stands in for the engine's constructor, which does this.
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (to) =>
    loader.teleport(to.targetMapId, to.targetTileX, to.targetTileY, to.facing),
  )
  engine.setSaveStore(memorySaves())
  const said: string[] = []
  engine.events.on(EngineEvent.SHOW_TEXT_REQUESTED, ({ text }) => void said.push(text))

  const thing = (id: string) =>
    game.entities().filter((e) => e.isActive && e.get(PlacementIdComponent)?.id === id) as Actor[]
  const hero = () => game.heroes()[0] as Actor
  const tileOf = (actor: Actor | undefined) => {
    if (!actor) return null
    const { tileX, tileY } = actorTile(actor.pos.x, actor.pos.y, actorFootOffset(actor), 16, 16)
    return [tileX, tileY]
  }
  const rig = {
    ...game,
    said,
    loadedMaps: loader.resource.maps,
    hero,
    define,
    ann: () => thing('p-ann')[0] as Actor,
    where: (id: string) => thing(id).map(tileOf),
    heroAt: () => tileOf(hero()),
    friend: () => engine.getRuntimeSnapshot()?.players.local?.friend ?? null,
    follows: () =>
      game
        .entities()
        .filter((e) => e.isActive && e.get(CompanionComponent)?.following)
        .map((e) => e.get(PlacementIdComponent)?.id),
    start() {
      engine.setRuntimeMode(true)
      game.frame(3)
    },
    /** Steer the hero `tiles` on, the way a thumb does. */
    steer(dir: Facing, tiles = 1, each?: () => void) {
      const touch = SessionState.get(game.scene(), TouchInputComponent)
      const from = tileOf(hero()) ?? [0, 0]
      const [dx, dy] = MOVES[dir]
      const goal = { x: (from[0] + dx * tiles + 0.5) * 16, y: (from[1] + dy * tiles + 0.5) * 16 }
      for (let i = 0; i < 40 * tiles; i++) {
        const y = hero().pos.y + actorFootOffset(hero())
        if ((goal.x - hero().pos.x) * dx + (goal.y - y) * dy <= 0) break
        if (touch) Object.assign(touch, { moveX: dx, moveY: dy })
        game.frame()
        each?.()
      }
      if (touch) Object.assign(touch, { moveX: 0, moveY: 0 })
      game.frame()
    },
    /** Let everybody get where they are going. */
    rest: () => game.frame(60),
    talk(id = 'p-ann') {
      const [target] = thing(id)
      const { tileX, tileY } = target.get(TileTransformComponent) as TileTransformComponent
      engine.events.emit(EngineEvent.PLAYER_ACTION_PRESSED, { tileX: tileX - 1, tileY, facing: 'right' })
      game.frame(3)
    },
    /** Put the text box away. */
    read() {
      engine.events.emit(EngineEvent.DIALOGUE_CLOSED, {} as never)
      game.frame(2)
    },
    async go(map: string, tileX = 3, tileY = 3) {
      await engine.loadMap(map, { keepRuntimeMode: true, spawnOverride: { tileX, tileY, facing: 'right' } })
      game.frame(3)
    },
    async save(): Promise<SaveFile> {
      engine.events.emit(EngineEvent.SAVE_REQUESTED, { slotId: '1' })
      await settled()
      const content = await engine.saveStore?.read('1')
      if (!content || !('file' in content)) throw new Error('nothing was saved')
      return structuredClone(content.file)
    },
    async load(file: SaveFile) {
      expect(await engine.loadSave(file)).toBe(null)
      game.frame(3)
    },
    page() {
      const menu = SessionState.get(game.scene(), MenuStateComponent)
      if (!menu) throw new Error('no menu')
      return topMenuPage(menu)
    },
    /** Press what a thumb presses, once. */
    press(what: Partial<TouchInputComponent>) {
      const touch = SessionState.get(game.scene(), TouchInputComponent)
      if (!touch) throw new Error('nothing to touch')
      Object.assign(touch, what)
      game.frame()
      Object.assign(touch, { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false })
      game.frame()
    },
    openTeam() {
      engine.pauseRun()
      game.frame()
      const to = rig.page().rows.findIndex(({ id }) => id === 'team')
      if (to < 0) throw new Error('no team row')
      while (rig.page().cursor !== to) rig.press({ moveY: 1 })
      rig.press({ actionHeld: true })
    },
  }
  return rig
}

/** A run in which Ann has just come along. */
async function together(cast?: Cast) {
  const game = await play(cast)
  game.start()
  game.talk()
  return game
}

const ANN = { mapId: 'room', placementId: 'p-ann', entityId: 'ann' }

export default async () => {
  await describe('a friend who follows', async () => {
    if (!DOM_AVAILABLE) return

    await it('steps onto every tile the hero left, around corners, and stands behind them', async () => {
      const game = await together()
      expect([game.friend(), game.follows()]).toStrictEqual([ANN, ['p-ann']])
      const visited: string[] = []
      const look = () => {
        const tile = String(game.where('p-ann')[0])
        if (visited.at(-1) !== tile) visited.push(tile)
      }
      game.steer('down', 2, look)
      game.steer('right', 2, look)
      game.steer('up', 1, look)
      for (let i = 0; i < 60; i++) {
        game.frame()
        look()
      }
      expect(game.heroAt()).toStrictEqual([3, 2])
      expect(visited).toStrictEqual(['2,1', '1,1', '1,2', '1,3', '2,3', '3,3'])
    })

    await it('leaves its own round alone, at home and behind a door', async () => {
      const round = [
        { tileX: 5, tileY: 1 },
        { tileX: 5, tileY: 5 },
      ]
      const game = await together({ components: [{ type: 'npc-route', behavior: 'route', waypoints: round }] })
      for (const map of ['room', 'cave']) {
        if (map === 'cave') await game.go('cave', 1, 1)
        game.steer('down', 2)
        game.frame(200)
        expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[1, 3], [[1, 2]]])
      }
    })

    await it('stands on a tile when it says goodbye in the middle of a step', async () => {
      const game = await together()
      game.steer('down', 2)
      game.engine.events.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId: 'local' })
      game.frame(2)
      const { pos } = game.ann()
      expect([(pos.x - 8) % 16, (pos.y + actorFootOffset(game.ann()) - 8) % 16]).toStrictEqual([0, 0])
    })

    await it('blocks nobody: the hero who turns back changes places with it', async () => {
      const game = await together()
      game.steer('down', 3)
      game.rest()
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[1, 4], [[1, 3]]])
      game.steer('up', 1)
      game.rest()
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[1, 3], [[1, 4]]])
    })

    await it('frees its own tile as it comes along', async () => {
      const game = await play({ actions: [JOIN] })
      game.start()
      const isSolid = () => game.scene().mapResource.getTileMapForPlane('ground')?.getTile(2, 1)?.isSolid
      expect(isSolid()).toBe(true)
      game.talk()
      expect(isSolid()).toBe(false)
      game.steer('right', 2)
      expect(game.heroAt()).toStrictEqual([3, 1])
    })

    await it('keeps up with a hero who does not stop, and is never more than two tiles behind', async () => {
      const game = await together()
      let furthest = 0
      const look = () => {
        const [x, y] = game.where('p-ann')[0] as number[]
        const [hx, hy] = game.heroAt() as number[]
        furthest = Math.max(furthest, Math.abs(x - hx) + Math.abs(y - hy))
      }
      for (const dir of ['down', 'right', 'up', 'left'] as const) game.steer(dir, 3, look)
      expect(furthest <= 2).toBe(true)
    })

    await it('stands on its feet where the hero stands on theirs, and is drawn behind them', async () => {
      const game = await together()
      game.steer('down', 2)
      game.rest()
      expect(game.ann().z < game.hero().z).toBe(true)
      await game.go('cave')
      expect(game.where('p-ann')).toStrictEqual([game.heroAt()])
      expect(game.ann().z < game.hero().z).toBe(true)
    })

    await it('stays behind them also when a flag gives it another look', async () => {
      const game = await play()
      const calm = { type: 'visual', spriteSetId: 'none', spriteId: 0 }
      game.define(
        'ann',
        [{ type: 'movement', tilesPerSec: 4 }, calm],
        [{ id: 'glad', when: { flag: 'met' }, components: [{ ...calm, spriteId: 1 }] }],
      )
      game.engine.projectChanged()
      await game.engine.loadMap('room')
      game.start()
      game.engine.events.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: game.ann().id, playerId: 'local' })
      await game.go('cave')
      const { z } = game.ann()
      game.engine.events.emit(EngineEvent.FLAG_SET, { flag: 'met', value: true })
      game.frame(3)
      expect(game.ann().z).toBe(z)
    })

    await it('stands still in a pause and goes on after it', async () => {
      const game = await together()
      game.steer('down', 2)
      const before = [game.ann().pos.x, game.ann().pos.y]
      game.engine.pauseRun()
      game.frame(60)
      expect([game.ann().pos.x, game.ann().pos.y]).toStrictEqual(before)
      game.engine.resumeRun()
      game.rest()
      expect(game.where('p-ann')).toStrictEqual([[1, 2]])
    })

    await it('follows the same way for a person who wants no animation', async () => {
      const game = await play()
      Object.assign(game.engine, { _reducedMotion: true })
      game.start()
      game.talk()
      game.steer('down', 2)
      game.rest()
      expect(game.where('p-ann')).toStrictEqual([[1, 2]])
    })
  })

  await describe('a friend who walks a drawn round at home', async () => {
    if (!DOM_AVAILABLE) return

    // Around the room, past where the hero stands.
    const waypoints = [
      { tileX: 4, tileY: 1 },
      { tileX: 4, tileY: 3 },
      { tileX: 2, tileY: 3 },
      { tileX: 2, tileY: 1 },
    ]
    const round = { type: 'npc-route', behavior: 'route', waypoints }
    type Game = Awaited<ReturnType<typeof play>>
    const join = (game: Game) =>
      game.engine.events.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: game.ann().id, playerId: 'local' })
    const leave = (game: Game) => game.engine.events.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId: 'local' })
    /** How far her feet are from the middle of the tile they are on. */
    const offTile = (ann: Actor) => {
      const { x, y } = ann.pos
      const away = (px: number) => (((px % 16) + 16) % 16) - 8
      return Math.hypot(away(x), away(y + actorFootOffset(ann)))
    }
    /** Frame by frame until she is well between two tiles. */
    const untilMidStep = (game: Game) => {
      for (let i = 0; i < 200 && offTile(game.ann()) < 5; i++) game.frame()
      expect(offTile(game.ann()) >= 5).toBe(true)
    }
    /** The tiles she is on in the next `frames`, and the longest way she goes in one of them. */
    const watch = (game: Game, frames: number) => {
      const tiles = new Set<string>()
      let jump = 0
      for (let i = 0; i < frames; i++) {
        const { x, y } = game.ann().pos
        game.frame()
        jump = Math.max(jump, Math.hypot(game.ann().pos.x - x, game.ann().pos.y - y))
        tiles.add(String(game.where('p-ann')[0]))
      }
      return { tiles: [...tiles], jump }
    }
    const kinds: [string, Cast][] = [
      ['a person', { components: [round] }],
      ['an enemy', { components: [round], fighting: true, behaviour: 'patrol' }],
    ]

    for (const [who, cast] of kinds) {
      await it(`${who} leaves it on the next tile, and does not go on with it after a goodbye`, async () => {
        const game = await play(cast)
        game.start()
        expect(watch(game, 200).tiles.length > 3).toBe(true)
        untilMidStep(game)
        join(game)
        const stop = watch(game, 100)
        expect([stop.jump < 3, offTile(game.ann())]).toStrictEqual([true, 0])
        expect(watch(game, 200).tiles.length).toBe(1)
        leave(game)
        expect(watch(game, 200).tiles.length).toBe(1)
      })

      await it(`${who} walks it from the start again after a goodbye and a door`, async () => {
        const game = await play(cast)
        game.start()
        untilMidStep(game)
        join(game)
        await game.go('cave')
        leave(game)
        await game.go('room', 0, 5)
        expect([game.follows(), game.where('p-ann').length]).toStrictEqual([[], 1])
        expect(watch(game, 400).tiles).toStrictEqual(['2,1', '3,1', '4,1', '4,2', '4,3', '3,3', '2,3', '2,2'])
      })

      await it(`${who} asked during the walk of an action ends that walk and then follows`, async () => {
        const game = await play(cast)
        game.start()
        untilMidStep(game)
        startMoveRoute(game.scene(), game.ann(), [walk('down', 4)])
        game.frame(5)
        join(game)
        const led = watch(game, 200)
        const [[, end]] = game.where('p-ann') as number[][]
        expect([led.jump < 3, end, offTile(game.ann())]).toStrictEqual([true, 5, 0])
        game.steer('left', 1)
        game.steer('down', 2)
        game.rest()
        expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[0, 3], [[0, 2]]])
        // Nor does the end of a walk after the goodbye bring the round back.
        leave(game)
        startMoveRoute(game.scene(), game.ann(), [walk('right', 1)])
        game.rest()
        expect(watch(game, 200).tiles).toStrictEqual(['1,2'])
      })
    }
  })

  await describe('a friend and a hero who is moved', async () => {
    if (!DOM_AVAILABLE) return

    await it('follows a scene that walks the hero, also when it is skipped', async () => {
      const game = await together()
      startMoveRoute(game.scene(), game.hero(), [walk('down', 3), walk('right', 2)])
      game.frame(200)
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[3, 4], [[2, 4]]])
      startMoveRoute(game.scene(), game.hero(), [walk('up', 3)])
      for (let i = 0; i < 200; i++) game.engine.events.emit(EngineEvent.FRAME_SKIPPED, { elapsedMs: 16 } as never)
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[3, 1], [[3, 2]]])
    })

    await it('comes after a hero who is thrown over some tiles', async () => {
      const game = await together()
      game.steer('down', 1)
      game.rest()
      game.hero().pos.x += 48
      game.frame()
      // Nobody walked the tiles between, so there may be a wall: it is put on the next one.
      const seen = new Set<number>()
      const look = () => void seen.add(game.where('p-ann')[0]?.[0] ?? -1)
      game.steer('down', 1, look)
      for (let i = 0; i < 60; i++) {
        game.frame()
        look()
      }
      expect([game.heroAt(), game.where('p-ann'), [...seen]]).toStrictEqual([[4, 3], [[4, 2]], [1, 4]])
    })

    await it('goes where a scene sends it, stays there, and comes back the way it went', async () => {
      const game = await together()
      game.steer('down', 1)
      game.rest()
      expect(game.where('p-ann')).toStrictEqual([[1, 1]])
      startMoveRoute(game.scene(), game.ann(), [walk('right', 3)])
      game.frame(200)
      expect(game.where('p-ann')).toStrictEqual([[4, 1]])
      const way: string[] = []
      const look = () => {
        const tile = String(game.where('p-ann')[0])
        if (way.at(-1) !== tile) way.push(tile)
      }
      game.steer('down', 1, look)
      for (let i = 0; i < 200; i++) {
        game.frame()
        look()
      }
      expect(way).toStrictEqual(['4,1', '3,1', '2,1', '1,1', '1,2'])
      expect(game.heroAt()).toStrictEqual([1, 3])
    })

    await it('is taken over between two tiles by a scene without a jump, and ends on a tile', async () => {
      const game = await together()
      game.steer('down', 1)
      game.rest()
      game.hero().pos.y += 9
      // Just begun: her feet are still on the tile she leaves.
      const isLeaving = () => game.ann().get(TileTransformComponent)?.tileY !== game.where('p-ann')[0]?.[1]
      for (let i = 0; i < 60 && !isLeaving(); i++) game.frame()
      expect(isLeaving()).toBe(true)
      const { x, y } = game.ann().pos
      startMoveRoute(game.scene(), game.ann(), [walk('right', 1)])
      game.frame()
      expect(Math.hypot(game.ann().pos.x - x, game.ann().pos.y - y) < 3).toBe(true)
      game.frame(100)
      const { pos } = game.ann()
      expect([(pos.x - 8) % 16, (pos.y + actorFootOffset(game.ann()) - 8) % 16]).toStrictEqual([0, 0])
      // The tile she had begun first, then the scene's.
      expect(game.where('p-ann')).toStrictEqual([[2, 2]])
    })

    await it('is with the hero who gets up again after a defeat', async () => {
      const game = await together({ fighting: true })
      game.steer('down', 3)
      game.engine.events.emit(EngineEvent.DAMAGE_DEALT, { targetId: game.hero().id, amount: 99 })
      game.frame(200)
      expect(game.follows()).toStrictEqual(['p-ann'])
      game.steer('right', 2)
      game.rest()
      const [x, y] = game.heroAt() as number[]
      expect(game.where('p-ann')).toStrictEqual([[x - 1, y]])
    })

    await it('begins a new game at home', async () => {
      const game = await together()
      await game.go('cave')
      expect(await game.engine.newGame()).toBe(true)
      game.frame(3)
      expect([game.friend(), game.follows(), game.where('p-ann')]).toStrictEqual([null, [], [[2, 1]]])
    })
  })

  await describe('a friend and a door', async () => {
    if (!DOM_AVAILABLE) return

    await it('comes through it, steps out after the hero, and is not at home then', async () => {
      const game = await together()
      await game.go('cave')
      expect([game.follows(), game.where('p-ann')]).toStrictEqual([['p-ann'], [[3, 3]]])
      game.steer('left', 1)
      game.rest()
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[2, 3], [[3, 3]]])
      game.steer('left', 1)
      game.rest()
      expect(game.where('p-ann')).toStrictEqual([[2, 3]])
      await game.go('room', 2, 1)
      // One Ann, and her place does not push the hero away.
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[2, 1], [[2, 1]]])
    })

    await it('stays where it is after a goodbye, and stands at home from the next door on', async () => {
      const game = await together()
      await game.go('cave')
      game.steer('left', 2)
      game.rest()
      game.engine.events.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId: 'local' })
      expect(game.friend()).toBe(null)
      game.steer('up', 2)
      game.rest()
      expect(game.where('p-ann')).toStrictEqual([[2, 3]])
      await game.go('room')
      expect([game.follows(), game.where('p-ann')]).toStrictEqual([[], [[2, 1]]])
    })
  })

  await describe('a friend and the list it has', async () => {
    if (!DOM_AVAILABLE) return

    await it('can be talked to on the way, and asked twice it just goes on with its list', async () => {
      const game = await together({ actions: [JOIN, say('hi')] })
      expect(game.said).toStrictEqual(['hi'])
      game.read()
      game.steer('down', 2)
      game.rest()
      game.talk()
      expect([game.said, game.follows()]).toStrictEqual([['hi', 'hi'], ['p-ann']])
      game.read()
      await game.go('cave')
      game.steer('left', 1)
      game.rest()
      game.talk()
      expect(game.said.length).toBe(3)
    })

    await it('has a list that begins once only once, on whatever map it is', async () => {
      const once = [{ type: 'trigger', on: 'action-button', once: true }]
      const game = await play()
      game.define('ann', [
        { type: 'movement', tilesPerSec: 4 },
        ...once,
        { type: 'actions', actions: [JOIN, say('once')] },
      ])
      game.engine.projectChanged()
      await game.engine.loadMap('room')
      game.start()
      game.talk()
      game.read()
      await game.load(await game.save())
      game.steer('down', 1)
      game.rest()
      game.talk()
      expect([game.said, game.follows()]).toStrictEqual([['once'], ['p-ann']])
    })

    await it('takes turns: a second friend sends the first one home', async () => {
      const game = await together()
      game.talk('p-ben')
      expect([game.friend()?.placementId, game.follows()]).toStrictEqual(['p-ben', ['p-ben']])
      await game.go('cave')
      expect([game.where('p-ann'), game.where('p-ben')]).toStrictEqual([[], [[3, 3]]])
      await game.go('room')
      expect([game.where('p-ann'), game.where('p-ben')]).toStrictEqual([[[2, 1]], [[3, 3]]])
    })

    await it('brings somebody else along who was picked on the map, and nobody who cannot walk', async () => {
      const pick = (targetPlacementId: string) => ({ ...JOIN, target: 'placement', targetPlacementId })
      const game = await together({ actions: [pick('p-ben')] })
      expect(game.follows()).toStrictEqual(['p-ben'])
      for (const nobody of ['', 'gone', 'spawn']) {
        const alone = await together({ actions: [pick(nobody), say('on')] })
        expect([alone.follows(), alone.friend(), alone.said]).toStrictEqual([[], null, ['on']])
      }
    })

    await it('says goodbye with its own list', async () => {
      const game = await together({ actions: [JOIN, say('bye?'), LEAVE] })
      expect(game.follows()).toStrictEqual(['p-ann'])
      game.read()
      expect([game.follows(), game.friend()]).toStrictEqual([[], null])
    })

    await it('begins nothing by being stepped on or by arriving', async () => {
      for (const on of ['walk-onto', 'walk-off', 'auto']) {
        const game = await play({ actions: [say('mine')] })
        game.define('ann', [
          { type: 'movement', tilesPerSec: 4 },
          { type: 'trigger', on },
          { type: 'actions', actions: [say('mine')] },
        ])
        game.engine.projectChanged()
        game.start()
        game.engine.events.emit(EngineEvent.FRIEND_JOIN_REQUESTED, { entityId: game.ann().id, playerId: 'local' })
        game.read()
        game.said.length = 0
        await game.go('cave')
        game.steer('left', 2)
        game.steer('right', 1)
        game.rest()
        expect(game.said).toStrictEqual([])
      }
    })
  })

  await describe('a friend in a save', async () => {
    if (!DOM_AVAILABLE) return

    await it('is there again on the map of the save, whatever map it lives on', async () => {
      const game = await together()
      await game.go('cave')
      const file = await game.save()
      expect(file.record.players.local.friend).toStrictEqual(ANN)
      expect(await game.engine.newGame()).toBe(true)
      game.frame(3)
      expect(game.follows()).toStrictEqual([])
      // As in a game that was just opened: nobody has been to her map yet.
      game.loadedMaps.delete('room')
      await game.load(file)
      expect([game.engine.currentMapId, game.follows()]).toStrictEqual(['cave', ['p-ann']])
      expect(game.where('p-ann')).toStrictEqual([game.heroAt()])
    })

    await it('leaves no trace in the save of a game without one', async () => {
      const game = await play()
      game.start()
      expect('friend' in (await game.save()).record.players.local).toBe(false)
    })

    await it('loads without a friend whom the author took away or replaced, and starts as ever', async () => {
      const cases: ((game: Awaited<ReturnType<typeof together>>) => void)[] = [
        (game) => {
          game.maps.room.objectPlacements = game.maps.room.objectPlacements?.filter(({ id }) => id !== 'p-ann')
        },
        (game) => {
          game.maps.room.objectPlacements = game.maps.room.objectPlacements?.map((placed) =>
            placed.id === 'p-ann' ? { ...placed, defId: 'ben' } : placed,
          )
        },
      ]
      for (const change of cases) {
        const game = await together()
        await game.go('cave')
        const file = await game.save()
        change(game)
        await game.load(file)
        expect([game.engine.currentMapId, game.follows()]).toStrictEqual(['cave', []])
      }
      const game = await together()
      const file = await game.save()
      file.record.players.local.friend = { ...ANN, mapId: 'nowhere' }
      await game.load(file)
      expect([game.follows(), game.where('p-ann')]).toStrictEqual([[], [[2, 1]]])
    })

    await it('is beside a hero whose ground was cut off since, and stays away while its own is gone', async () => {
      const game = await together()
      game.steer('down', 4)
      game.rest()
      const file = await game.save()
      const cutTo = async (columns: number, rows: number) => {
        game.engine.setRuntimeMode(false)
        await game.engine.executeCommand(ResizeMapCommand.of(game.scene().mapResource, { columns, rows }))
      }
      expect(game.heroAt()).toStrictEqual([1, 5])
      await cutTo(6, 3)
      await game.load(file)
      expect([game.heroAt(), game.where('p-ann'), game.follows()]).toStrictEqual([[1, 1], [[1, 1]], ['p-ann']])

      // Her home at (2, 1) goes; the save keeps her name, and an undo brings her back.
      await cutTo(2, 3)
      await game.load(file)
      expect([game.heroAt(), game.where('p-ann'), game.follows()]).toStrictEqual([[1, 1], [], []])
      expect((await game.save()).record.players.local.friend).toStrictEqual(ANN)
      game.engine.setRuntimeMode(false)
      game.engine.undo()
      await game.load(file)
      expect([game.where('p-ann'), game.follows()]).toStrictEqual([[[1, 1]], ['p-ann']])
    })

    await it('stands at home while the switch is off, and the save keeps it', async () => {
      const game = await together()
      const file = await game.save()
      applyGameSystemsSet(game.data, { companion: { enabled: false } })
      game.engine.projectChanged()
      game.engine.setRuntimeMode(false)
      game.start()
      await game.load(file)
      expect([game.follows(), game.where('p-ann'), game.friend()]).toStrictEqual([[], [[2, 1]], ANN])
      game.talk()
      expect(game.follows()).toStrictEqual([])
    })
  })

  await describe('a condition that asks who comes along', async () => {
    if (!DOM_AVAILABLE) return

    const isAnn = { type: 'comes-along', entityId: 'ann' } as const
    /** What Ben says, how the gate stands and whether the task is done, all by the same question. */
    async function asking() {
      const game = await play({ actions: [{ ...asks(isAnn, [LEAVE], [JOIN]), id: 'turns' }] })
      game.define('ben', [
        { type: 'trigger', on: 'action-button' },
        { type: 'actions', actions: [asks(isAnn, [say('both')], [say('alone')])] },
      ])
      game.define('gate', [{ type: 'collision' }], [{ id: 'open', when: isAnn, components: [] }])
      game.maps.room.objectPlacements?.push(at('p-gate', 5, 5, 'gate'))
      game.maps.cave.objectPlacements?.push(at('p-gate-2', 5, 5, 'gate'), at('p-ben-2', 4, 4, 'ben'))
      game.start()
      const answers = (ben = 'p-ben') => {
        game.talk(ben)
        game.read()
        const record = SessionState.get(game.scene(), GameSaveStateComponent)?.record
        const gate = game.entities().find((e) => e.isActive && e.has(EntityStatesComponent))
        const task = { id: 't', title: 't', doneWhen: isAnn }
        return [
          game.said.at(-1),
          gate?.get(EntityStatesComponent)?.activeStateId ?? null,
          taskStatuses([task], record, 'local').get('t'),
        ]
      }
      return { ...game, answers }
    }
    const WITH = ['both', 'open', 'done']
    const WITHOUT = ['alone', null, 'open']

    await it('is true from the moment she comes, and false once she goes home', async () => {
      const game = await asking()
      expect(game.answers()).toStrictEqual(WITHOUT)
      game.talk()
      expect(game.answers()).toStrictEqual(WITH)
      game.talk()
      expect(game.answers()).toStrictEqual(WITHOUT)
    })

    await it('stays true behind a door and in a save', async () => {
      const game = await asking()
      game.talk()
      await game.go('cave')
      expect(game.answers('p-ben-2')).toStrictEqual(WITH)
      const file = await game.save()
      await game.engine.newGame()
      game.frame(3)
      expect(game.answers()).toStrictEqual(WITHOUT)
      await game.load(file)
      expect(game.answers('p-ben-2')).toStrictEqual(WITH)
    })

    await it('asks a list about the player who talks, and a gate about everybody', async () => {
      const record = emptySaveRecord()
      record.players = { me: emptyPlayerRecord(), you: { ...emptyPlayerRecord(), friend: ANN } }
      expect(evaluateCondition(isAnn, runConditionState(record, null, 'me'))).toBe(false)
      expect(evaluateCondition(isAnn, runConditionState(record, null, 'you'))).toBe(true)
      expect(evaluateCondition(isAnn, conditionStateFor(record.world, null, heldViewOf(record)))).toBe(true)
    })
  })

  await describe('a friend in a fight', async () => {
    if (!DOM_AVAILABLE) return

    await it('neither hits nor is hit, though it could be an enemy at home', async () => {
      const game = await play({ fighting: true })
      const hurt: number[] = []
      game.engine.events.on(EngineEvent.DAMAGE_DEALT, ({ targetId }) => void hurt.push(targetId))
      game.start()
      // Close enough to hurt the hero before she comes along.
      game.frame(60)
      expect(hurt.length > 0).toBe(true)
      game.talk()
      hurt.length = 0
      game.steer('down', 2)
      game.rest()
      // Face to face, and close enough for an enemy to be hit.
      const hero = game.hero().get(PlayerActorComponent)
      if (hero) hero.facing = 'up'
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[1, 3], [[1, 2]]])
      for (let i = 0; i < 5; i++) {
        game.press({ attackHeld: true })
        game.frame(60)
      }
      expect([hurt, game.follows()]).toStrictEqual([[], ['p-ann']])
    })
  })

  await describe('a friend in water', async () => {
    if (!DOM_AVAILABLE) return

    await it('swims as the hero does, and walks again on land', async () => {
      const game = await together({ water: true })
      game.steer('down', 1)
      game.steer('right', 4)
      game.rest()
      expect([game.heroAt(), game.where('p-ann')]).toStrictEqual([[5, 2], [[4, 2]]])
      expect((game.ann().get(GroundEffectComponent)?.sunkPx ?? 0) > 0).toBe(true)
      await game.go('cave', 4, 3)
      expect(game.ann().has(GroundEffectComponent)).toBe(true)
      game.steer('left', 3)
      game.rest()
      game.steer('left', 1)
      game.rest()
      expect(game.ann().has(GroundEffectComponent)).toBe(false)
    })
  })

  await describe('a friend on the team page', async () => {
    if (!DOM_AVAILABLE) return

    await it('is named under the hero while it comes along', async () => {
      const game = await together()
      game.openTeam()
      expect(game.page().rows.slice(1)).toStrictEqual([
        { id: 'hero-0', label: 'h1', kind: 'text', details: [] },
        { id: 'friend', label: 'ann', kind: 'text', details: [{ text: MENU_WORDS.comesAlong }] },
      ])
    })

    await it('is no reason for the page once it went home', async () => {
      const game = await together()
      game.engine.events.emit(EngineEvent.FRIEND_LEAVE_REQUESTED, { playerId: 'local' })
      game.engine.pauseRun()
      expect(game.page().rows.some(({ id }) => id === 'team')).toBe(false)
    })
  })
}
