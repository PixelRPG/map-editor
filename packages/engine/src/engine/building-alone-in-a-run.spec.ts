/** Somebody alone stops, builds and plays on: the world is not built anew, and nobody is there meanwhile. */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, Animation, Color, type GraphicsGroup, type GraphicsGrouping, Rectangle, vec } from 'excalibur'
import { ResizeMapCommand } from '../commands/index.ts'
import {
  AskStateComponent,
  ControlLockComponent,
  EditorViewModeComponent,
  EntityStatesComponent,
  PlacementIdComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { showsBeginning, withoutBodies } from '../services/as-it-begins.ts'
import { heroOf } from '../services/heroes.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { until } from '../until.test-data.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { Engine } from '../engine.ts'
import type { ProjectLoader } from './project-loader.ts'
import { say } from './talk-rig.ts'
import { type Field, field, ME, showOn, type Tile, tileOf } from './two-heroes-rig.ts'

const WALKER = [{ type: 'collision' }, { type: 'movement', tilesPerSec: 4 }, { type: 'npc-route', behavior: 'wander' }]
const KEY = [
  { type: 'item', itemId: 'apple', qty: 1 },
  { type: 'trigger', on: 'walk-onto', once: true },
]
/** It is in the way until somebody has counted to three. */
const GATE = [{ type: 'collision' }]
const OPENED = {
  id: 'open',
  when: { type: 'counter', flag: 'count', op: '≥', value: 3 },
  components: [{ type: 'collision', blocking: false }],
}
const list = (on: string, ...actions: ActionData[]) => [
  { type: 'trigger', on },
  { type: 'actions', actions },
]
const count = (amount: number): ActionData => ({ id: `c${amount}`, type: 'change-counter', flag: 'count', amount })
const wait = (ms: number): ActionData => ({ id: 'w', type: 'wait', ms })
const QUESTION: ActionData = {
  id: 'q',
  type: 'ask',
  prompt: 'Which one?',
  options: [
    { id: 'red', label: 'Red', actions: [] },
    { id: 'blue', label: 'Blue', actions: [] },
  ],
}

const PICTURE = { type: 'visual', spriteSetId: 'none', spriteId: 0 }
const LATER = { type: 'presence', when: { type: 'counter', flag: 'count', op: '≥', value: 3 } }
/** Somebody who walks up and down, a hidden spot, two on one tile, and two that are not there as the game begins. */
const PLACED = [
  { id: 'key', at: [6, 5], components: [PICTURE, ...KEY] },
  { id: 'late', at: [6, 5], components: [PICTURE, LATER] },
  {
    id: 'ann',
    at: [2, 2],
    components: [
      PICTURE,
      { type: 'collision' },
      { type: 'movement', tilesPerSec: 8 },
      {
        type: 'npc-route',
        behavior: 'route',
        waypoints: [
          { tileX: 4, tileY: 2 },
          { tileX: 2, tileY: 2 },
        ],
      },
    ],
  },
  { id: 'hidden', at: [9, 9], components: [{ type: 'trigger', on: 'step' }] },
  { id: 'stone', at: [8, 8], components: [PICTURE, { type: 'collision' }] },
  { id: 'taken', at: [8, 8], components: [PICTURE, LATER] },
] satisfies Field['things']

/** One person plays a field of 12 by 12 tiles and sees six by six of them. */
async function play(ground: Partial<Field> = {}) {
  const game = await field({ start: [5, 5], canPaint: true, ...ground })
  const { engine } = game
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
  await engine.loadMap('room')
  const look = () => showOn(game.scene().engine, { width: 96, height: 96 })
  look()
  engine.setRuntimeMode(true)
  game.frame(3)
  const hero = () => heroOf(game.scene(), ME)
  const bodies = (id: string) =>
    game.entities().filter((one) => one.isActive && one.get(PlacementIdComponent)?.id === id)
  const files = () => {
    const { resource } = loader as unknown as { resource: { maps: Map<string, MapResource> } }
    for (const map of resource.maps.values()) map.syncShadowToMapData()
    return JSON.stringify([...resource.maps].map(([id, map]) => [id, map.mapData]))
  }
  /** What of the builder's is drawn, and on which tiles. */
  const drawn = (name: string) =>
    game
      .entities()
      .filter((one) => one.isActive && one.name.startsWith(name))
      .map((one) => `${one.name.slice(name.length)} ${tileOf(one as Actor)}`.trim())
      .sort()
  return {
    ...game,
    hero,
    bodies,
    drawn,
    /** What would be written down if the person saved their maps now. */
    files,
    /** Where a placed thing is now, or nothing when it is not there. */
    tileOfThing(id: string): number[] | null {
      const at = bodies(id)[0]?.get(TileTransformComponent)
      return at ? [at.tileX, at.tileY] : null
    },
    /** The middle of that tile, and a little above it. */
    lookAt([tileX, tileY]: Tile) {
      game.scene().camera.pos = vec(tileX * 16 + 8, tileY * 16 + 7)
    },
    counted: () => engine.getRuntimeSnapshot()?.flags.count,
    /** Build, and a frame passes. */
    stop() {
      engine.buildInRun(true)
      game.frame()
    },
    play() {
      engine.buildInRun(false)
      game.frame(2)
    },
    heroTile: () => hero() && tileOf(hero() as Parameters<typeof tileOf>[0]),
    step: ([tileX, tileY]: Tile) =>
      engine.mapEvents?.emit(EngineEvent.PLAYER_TILE_CHANGED, {
        playerId: ME,
        tileX,
        tileY,
        previous: null,
        facing: 'down',
      }),
    async arrived() {
      await engine.whenSettled()
      game.frame(2)
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('building alone in a run', async () => {
    await it('takes the hero off the map and brings the tools, and the world goes on', async () => {
      const game = await play({ things: [{ id: 'ann', at: [2, 2], components: WALKER }] })
      const { engine } = game
      const [ann] = game.bodies('ann')
      engine.buildInRun(true)
      game.frame()
      expect([engine.isWorldAlive(), engine.areToolsHere(), game.hero()]).toStrictEqual([true, true, null])
      const seen = new Set<string>()
      for (let look = 0; look < 400 && seen.size < 3; look++) {
        game.frame(10)
        seen.add(String(game.tileOfThing('ann')))
      }
      expect(seen.size).toBe(3)
      engine.buildInRun(false)
      game.frame(2)
      expect([game.bodies('ann')[0] === ann, engine.isPlayedHere()]).toStrictEqual([true, true])
    })

    await it('brings the hero back where they were while nobody looked elsewhere', async () => {
      const game = await play()
      game.engine.buildInRun(true)
      game.frame(5)
      game.engine.buildInRun(false)
      game.frame(2)
      expect(game.heroTile()).toStrictEqual([5, 5])
    })

    await it('brings the hero to the free tile nearest to the middle of the view', async () => {
      const game = await play({ walls: [[9, 2]] })
      const { engine } = game
      engine.buildInRun(true)
      game.frame()
      game.lookAt([9, 2])
      game.frame()
      engine.buildInRun(false)
      game.frame(2)
      expect(game.heroTile()).toStrictEqual([9, 1])
    })

    await it('ends a talk with all it does, while the hero still stands there', async () => {
      const game = await play({
        things: [{ id: 'olaf', at: [6, 5], components: list('walk-onto', say('Hello'), wait(5000), count(5)) }],
      })
      game.step([6, 5])
      game.frame(2)
      expect([SessionState.get(game.scene(), ControlLockComponent) !== null, game.counted()]).toStrictEqual([true, 0])
      game.stop()
      expect([SessionState.get(game.scene(), ControlLockComponent), game.counted()]).toStrictEqual([null, 5])
      game.play()
      expect([game.counted(), game.heroTile()]).toStrictEqual([5, [5, 5]])
    })

    await it('shows what was seen while a scene looked elsewhere, and the hero is where they were', async () => {
      const look: ActionData = { id: 'l', type: 'camera-look-at', target: 'tile', tileX: 9, tileY: 9, easeMs: 200 }
      const game = await play({
        things: [{ id: 'olaf', at: [6, 5], components: list('walk-onto', look, say('There'), wait(5000)) }],
      })
      const middle = () => {
        const { x, y } = game.scene().camera.pos
        return [Math.round(x), Math.round(y)]
      }
      const atHero = middle()
      game.step([6, 5])
      game.frame(120)
      const seen = middle()
      game.stop()
      game.frame(5)
      expect([middle(), SessionState.get(game.scene(), ControlLockComponent)]).toStrictEqual([seen, null])
      expect(seen).not.toEqual(atHero)
      game.play()
      expect(game.heroTile()).toStrictEqual([5, 5])
    })

    for (const [what, action] of [
      ['asks what only the player can answer', QUESTION],
      ['ends the game', { id: 'e', type: 'end-game' }],
      ['leads to another map', { id: 't', type: 'teleport', targetMapId: 'cave', targetTileX: 1, targetTileY: 1 }],
    ] as const) {
      await it(`lets a list wait that ${what}`, async () => {
        const components = list('walk-onto', count(1), wait(300), action as ActionData, count(2))
        const game = await play({ things: [{ id: 'olaf', at: [6, 5], components }] })
        game.step([6, 5])
        game.frame(2)
        game.stop()
        game.frame(100)
        const { engine } = game
        expect([game.counted(), engine.isRunOver(), engine.currentMapId]).toStrictEqual([1, false, 'room'])
        game.play()
        game.frame(40)
        await game.arrived()
        const isAsked = SessionState.get(game.scene(), AskStateComponent) !== null
        expect([isAsked, engine.isRunOver(), engine.currentMapId === 'cave'].filter(Boolean).length).toBe(1)
      })
    }

    await it('begins nothing by itself while no hero is there', async () => {
      const game = await play({
        things: [
          { id: 'first', at: [0, 0], components: list('auto', wait(200), count(1)) },
          { id: 'second', at: [1, 0], components: list('auto', wait(200), count(10)) },
          {
            id: 'near',
            at: [9, 9],
            components: [{ type: 'trigger', on: 'near', tiles: 2 }, list('none', count(100))[1]],
          },
        ],
      })
      game.stop()
      // What ran is over, and the next one waits.
      expect(game.counted()).toBe(1)
      game.frame(200)
      expect(game.counted()).toBe(1)
      game.play()
      game.frame(40)
      expect(game.counted()).toBe(11)
    })

    await it('keeps a plate down under whoever builds, until they are back elsewhere', async () => {
      const plate = [
        { type: 'trigger', on: 'walk-off' },
        { type: 'actions', actions: [count(7)] },
      ]
      const game = await play({ things: [{ id: 'plate', at: [5, 5], components: plate }] })
      game.stop()
      game.frame(10)
      game.play()
      game.frame(10)
      expect(game.counted()).toBe(0)
      game.stop()
      game.lookAt([2, 2])
      game.frame()
      expect(game.counted()).toBe(0)
      game.play()
      expect([game.heroTile(), game.counted()]).toStrictEqual([[2, 2], 7])
    })

    await it('makes every edit at once and takes it back', async () => {
      const game = await play({ things: [{ id: 'rock', at: [9, 9], components: [{ type: 'collision' }] }] })
      const { engine } = game
      game.stop()
      const name = () => game.scene().mapResource.mapData.layers[0].name
      expect(engine.renameLayer('ground', 'Soil')).toBe(true)
      expect(name()).toBe('Soil')
      engine.paintTileAt('ground', 3, 3, 4)
      expect([engine.undo(), engine.undo(), name()]).toStrictEqual([true, true, 'Ground'])
      expect([engine.redo(), name()]).toStrictEqual([true, 'Soil'])
    })

    await it('writes nothing of the run into the map, with edits and their undo', async () => {
      const game = await play({
        things: [
          { id: 'key', at: [6, 5], components: KEY },
          { id: 'ann', at: [2, 2], components: WALKER },
          { id: 'door', at: [9, 9], components: GATE, states: [OPENED] },
          { id: 'rock', at: [10, 10], components: [{ type: 'collision' }] },
        ],
      })
      const { engine } = game
      const made = game.files()
      game.step([6, 5])
      engine.mapEvents?.emit(EngineEvent.FLAG_SET, { flag: 'count', value: 3 } as never)
      for (let look = 0; look < 60 && String(game.tileOfThing('ann')) === '2,2'; look++) game.frame(10)
      game.stop()
      const state = () => game.bodies('door')[0]?.get(EntityStatesComponent)?.activeStateId
      expect([game.bodies('key').length, String(game.tileOfThing('ann')) !== '2,2', state()]).toStrictEqual([
        0,
        true,
        'open',
      ])
      expect(game.files()).toBe(made)
      engine.paintTileAt('ground', 3, 3, 4)
      const rock = game.maps.room.objectPlacements?.find(({ id }) => id === 'rock')
      if (!rock) throw new Error('no rock')
      engine.movePlacement('rock', 10, 9)
      engine.movePlacement('ann', 4, 4)
      game.frame(30)
      const edited = JSON.parse(game.files())[0][1].objectPlacements as { id: string; tileX: number; tileY: number }[]
      expect(edited.map(({ id, tileX, tileY }) => `${id} ${tileX},${tileY}`)).toStrictEqual([
        'spawn 5,5',
        'key 6,5',
        'ann 4,4',
        'door 9,9',
        'rock 10,9',
      ])
      while (engine.undo()) game.frame(5)
      expect(game.files()).toBe(made)
      game.play()
      game.frame(20)
      expect([game.files() === made, game.bodies('key').length, state()]).toStrictEqual([true, 0, 'open'])
      await engine.newGame('room')
      game.frame(2)
      expect([game.bodies('key').length, state()]).toStrictEqual([1, null])
    })

    await it('shows whoever builds what is there, and quietly where something is missing', async () => {
      const game = await play({ things: PLACED })
      const { engine, drawn } = game
      expect([drawn('sign:'), drawn('home-outline')]).toStrictEqual([[], []])
      game.step([6, 5])
      game.frame(2)
      const ann = () => tileOf(game.bodies('ann')[0] as Actor)
      await until(() => {
        game.frame()
        return ann().join() !== '2,2'
      })
      game.stop()
      game.frame()
      // Nobody sees a hidden spot in the game: it has its sign. What comes later is missing nowhere.
      expect(drawn('sign:')).toStrictEqual(['hidden 9,9', 'spawn 5,5'])
      const MISSING = ['2,2', '6,5']
      expect(drawn('home-outline')).toStrictEqual(MISSING)
      // Whoever walks a round comes by at home: their outline does not come and go with it.
      await until(() => {
        game.frame()
        return ann().join() === '2,2'
      })
      expect([ann(), drawn('home-outline')]).toStrictEqual([[2, 2], MISSING])
      // A stroke is an edit, too, and there may be hundreds of them.
      const before = game.entities().filter(({ name }) => name.startsWith('sign:') || name === 'home-outline')
      engine.paintTileAt('ground', 3, 3, 4)
      game.frame()
      expect(before.every((sign) => sign.isActive)).toBe(true)
      engine.holdWorld(true)
      engine.movePlacement('key', 7, 8)
      engine.movePlacement('hidden', 9, 8)
      game.frame()
      expect([drawn('sign:'), drawn('home-outline')]).toStrictEqual([
        ['hidden 9,8', 'spawn 5,5'],
        ['2,2', '7,8'],
      ])
      // To where the stone stands.
      engine.movePlacement('key', 8, 8)
      game.frame()
      expect(drawn('home-outline')).toStrictEqual(['2,2'])
      const view = SessionState.get(game.scene(), EditorViewModeComponent) ?? new EditorViewModeComponent(false, false)
      SessionState.set(game.scene(), view)
      view.objectsVisible = false
      game.frame()
      expect([drawn('sign:'), drawn('home-outline')]).toStrictEqual([[], []])
      view.objectsVisible = true
      game.play()
      expect([drawn('sign:'), drawn('home-outline')]).toStrictEqual([[], []])
    })

    await it('shows the map as the game begins, with the world held and going on, and what comes later faint', async () => {
      const game = await play({ things: PLACED })
      const { engine, drawn } = game
      const seen = () => {
        let bodies: unknown[] = []
        withoutBodies(game.scene(), () => {
          const signs = game.entities().filter(({ name }) => name === 'head-sign')
          bodies = [...PLACED.flatMap(({ id }) => game.bodies(id)), ...signs].map(
            (one) => (one as Actor).graphics.isVisible,
          )
        })
        return bodies.some(Boolean)
      }
      game.step([6, 5])
      game.frame(2)
      Object.assign(engine.excalibur, { showDebug: () => {} })
      // While somebody plays, the switch does nothing.
      engine.setShowBeginning(true)
      game.frame()
      expect([drawn('sign:'), showsBeginning(game.scene())]).toStrictEqual([[], false])
      game.stop()
      const ALL = ['ann 2,2', 'hidden 9,9', 'key 6,5', 'late 6,5', 'spawn 5,5', 'stone 8,8', 'taken 8,8']
      for (const isHeld of [false, true]) {
        engine.holdWorld(isHeld)
        game.frame()
        expect([drawn('sign:'), drawn('home-outline')]).toStrictEqual([ALL, []])
      }
      const faint = (id: string) => {
        const { graphics } = game.entities().find(({ name }) => name === `sign:${id}`) as Actor
        const [, { graphic }] = (graphics.current as GraphicsGroup).members as GraphicsGrouping[]
        return graphic.opacity < 1
      }
      expect(['key', 'ann', 'late'].map(faint)).toStrictEqual([false, false, true])
      // The bodies are hidden for the picture alone.
      const ann = game.bodies('ann')[0] as Actor
      engine.holdWorld(false)
      engine.mapEvents?.emit(EngineEvent.SIGN_REQUESTED, { who: { placementId: 'ann' }, sign: 'heart' })
      game.frame(2)
      const sign = game.entities().find(({ name }) => name === 'head-sign') as Actor
      expect([seen(), ann.graphics.isVisible, sign.graphics.isVisible]).toStrictEqual([false, true, true])
      engine.setShowBeginning(false)
      game.frame()
      expect([drawn('sign:'), drawn('home-outline').includes('6,5')]).toStrictEqual([['hidden 9,9', 'spawn 5,5'], true])
    })

    await it('stands still while whoever builds holds the world, and can be painted', async () => {
      const game = await play({ things: [{ id: 'ann', at: [2, 2], components: WALKER }] })
      const { engine } = game
      expect(engine.holdWorld(true)).toBe(false)
      game.stop()
      expect([engine.holdWorld(true), engine.isWorldHeld()]).toStrictEqual([true, true])
      const places = new Set<string>()
      for (let look = 0; look < 100; look++) {
        game.frame(10)
        const { x, y } = (game.bodies('ann')[0] as Actor).pos
        places.add(`${x},${y}`)
      }
      expect(places.size).toBe(1)
      const made = game.files()
      engine.paintTileAt('ground', 3, 3, 4)
      game.frame()
      expect(game.files() === made).toBe(false)
      expect(engine.holdWorld(false)).toBe(false)
      for (let look = 0; look < 400 && places.size < 2; look++) {
        game.frame(10)
        const { x, y } = (game.bodies('ann')[0] as Actor).pos
        places.add(`${x},${y}`)
      }
      expect(places.size).toBe(2)
      engine.holdWorld(true)
      game.play()
      expect([engine.isWorldHeld(), game.heroTile()]).toStrictEqual([false, [5, 5]])
    })

    await it('takes the hero off a world that is held in the same moment as the tools come', async () => {
      const game = await play({ things: [{ id: 'ann', at: [2, 2], components: WALKER }] })
      const { engine } = game
      engine.buildInRun(true)
      expect(engine.holdWorld(true)).toBe(true)
      game.frame()
      expect(game.hero()).toBeNull()
      const ann = () => JSON.stringify((game.bodies('ann')[0] as Actor).pos)
      const stood = ann()
      game.frame(60)
      expect([ann(), engine.isWorldHeld()]).toStrictEqual([stood, true])
      game.play()
      expect(game.heroTile()).toStrictEqual([5, 5])
    })

    await it('draws nothing by itself while the world is held', async () => {
      const game = await play({ things: [{ id: 'ann', at: [2, 2], components: [{ type: 'collision' }] }] })
      const { engine } = game
      const graphic = new Rectangle({ width: 4, height: 4, color: Color.Red })
      const flag = new Animation({ frames: [1, 2].map(() => ({ graphic, duration: 200 })) })
      game.stop()
      ;(game.bodies('ann')[0] as Actor).graphics.use(flag)
      expect(engine.untilNextPicture()).toBe(200)
      engine.holdWorld(true)
      expect(engine.untilNextPicture()).toBe(Number.POSITIVE_INFINITY)
    })

    await it('takes a held world along to another map', async () => {
      const { engine, stop, frame, arrived } = await play()
      stop()
      engine.holdWorld(true)
      await engine.loadMap('cave')
      await arrived()
      expect([engine.currentMapId, engine.isWorldAlive(), engine.areToolsHere(), engine.isWorldHeld()]).toStrictEqual([
        'cave',
        true,
        true,
        true,
      ])
      engine.buildInRun(false)
      frame(2)
      expect(engine.isPlayedHere()).toBe(true)
    })

    await it('gives the map another size and back, and the same things are gone as before', async () => {
      const game = await play({
        things: [
          { id: 'key', at: [6, 5], components: KEY },
          { id: 'rock', at: [10, 10], components: [{ type: 'collision' }] },
        ],
      })
      const { engine } = game
      const made = game.files()
      game.step([6, 5])
      game.frame(2)
      game.stop()
      const { mapResource } = game.scene()
      engine.executeCommand(ResizeMapCommand.of(mapResource, { columns: 9, rows: 14 }))
      game.frame(5)
      expect([mapResource.mapData.columns, mapResource.mapData.rows, game.bodies('rock').length]).toStrictEqual([
        9, 14, 0,
      ])
      engine.undo()
      game.frame(5)
      expect([game.files() === made, game.bodies('rock').length, game.bodies('key').length]).toStrictEqual([true, 1, 0])
      game.play()
      expect(game.heroTile()).toStrictEqual([5, 5])
    })

    await it('says when the map is free for the edits of friends who build along', async () => {
      const { engine, stop } = await play()
      let isFree = false
      const free = engine.whenMapIsFree()?.then(() => (isFree = true))
      await Promise.resolve()
      expect(isFree).toBe(false)
      stop()
      await free
      expect([isFree, engine.whenMapIsFree()]).toStrictEqual([true, null])
    })

    await it('goes on in another engine: who is in it, what was taken and where the hero stood', async () => {
      const ground: Partial<Field> = { things: [{ id: 'key', at: [6, 5], components: KEY }] }
      const before = await play(ground)
      before.step([6, 5])
      before.frame(2)
      before.stop()
      const run = before.engine.keepRun()
      if (!run) throw new Error('nothing kept')
      const open = async (mapId: string) => {
        const game = await field({ start: [1, 1], canPaint: true, ...ground })
        await game.engine.loadMap(mapId)
        game.frame(2)
        const keys = () => game.entities().filter((one) => one.get(PlacementIdComponent)?.id === 'key').length
        return { ...game, keys }
      }
      const after = await open('room')
      expect([after.engine.isWorldAlive(), after.keys()]).toStrictEqual([false, 1])
      expect(after.engine.goOnWith(run)).toBe(true)
      after.frame(3)
      const { engine } = after
      expect([engine.isWorldAlive(), engine.areToolsHere(), after.keys(), heroOf(after.scene(), ME)]).toStrictEqual([
        true,
        true,
        0,
        null,
      ])
      after.scene().camera.pos = vec(run.view?.x ?? 0, run.view?.y ?? 0)
      after.scene().camera.zoom = run.view?.zoom ?? 1
      engine.buildInRun(false)
      after.frame(2)
      const hero = heroOf(after.scene(), ME)
      expect(hero && tileOf(hero as Parameters<typeof tileOf>[0])).toStrictEqual([5, 5])
      expect(after.engine.goOnWith(run)).toBe(false)
      const elsewhere = await open('cave')
      expect(elsewhere.engine.goOnWith({ ...run, projectId: 'another' })).toBe(false)
      expect(elsewhere.engine.goOnWith(run)).toBe(true)
      elsewhere.engine.buildInRun(false)
      elsewhere.frame(2)
      expect(heroOf(elsewhere.scene(), ME) !== null).toBe(true)
    })

    for (const [how, begin] of [
      ['a new game', (engine: Engine) => engine.restart()],
      [
        'a run after the end of this one',
        (engine: Engine) => {
          engine.setRuntimeMode(false)
          engine.setRuntimeMode(true)
        },
      ],
    ] as const) {
      await it(`begins ${how} where runs begin, and lets the world go`, async () => {
        const game = await play()
        game.stop()
        game.engine.holdWorld(true)
        game.lookAt([2, 2])
        game.frame()
        await begin(game.engine)
        game.frame(3)
        const { engine } = game
        expect([engine.isPlayedHere(), engine.isWorldHeld(), game.heroTile()]).toStrictEqual([true, false, [5, 5]])
      })
    }
  })
}
