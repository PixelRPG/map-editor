/** Somebody builds while a friend plays on: two whole engines, each at its own frames, over a made-up line. */

import { describe, expect, it } from '@gjsify/unit'
import { PaintTileCommand } from '../commands/paint-tile.command.ts'
import {
  CarriesComponent,
  ControlLockComponent,
  DialogueStateComponent,
  PlacementIdComponent,
  TileTransformComponent,
} from '../components/index.ts'
import { EDIT_KIND, type EditWord, PLAY_VERSION } from '../play-line/messages.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { arriveAt } from '../services/hero-arrival.ts'
import { heroOf } from '../services/heroes.ts'
import { whoseTurn } from '../services/whose-turn.ts'
import { livingMaps } from '../services/scene-life.ts'
import { heardEdit } from '../sync/session-controller.ts'
import type { ActionData } from '../types/data/ActionData.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { SessionState } from '../utils/session-state.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { say } from './talk-rig.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { ME, tileOf } from './two-heroes-rig.ts'

type Rig = Awaited<ReturnType<typeof playTwo>>
type Device = Rig['leader']
const RIGHT = { moveX: 1, moveY: 0 }
/** Somebody else at the keyboard of whoever leads. */
const BESIDE = 'player-3'
const QUESTION: ActionData = {
  id: 'q',
  type: 'ask',
  prompt: 'Which one?',
  options: [
    { id: 'red', label: 'Red', actions: [say('Red it is')] },
    { id: 'blue', label: 'Blue', actions: [say('Blue it is')] },
  ],
}
/** Something that stands in the way. */
const SOLID = [{ type: 'collision' }]
/** Somebody who walks about by themselves. */
const WALKER = [{ type: 'collision' }, { type: 'movement', tilesPerSec: 4 }, { type: 'npc-route', behavior: 'wander' }]
/** Something to lift and carry. */
const STONE = [{ type: 'collision' }, { type: 'trigger', on: 'action-button' }, { type: 'carriable' }]
const TALKER = [
  { type: 'trigger', on: 'action-button' },
  { type: 'actions', actions: [say('Hello'), say('Bye')] },
]

/** On which tiles the bodies of a placed thing are, at the leader and at the guest: none, or one. */
function bodiesOf(rig: Rig, placementId: string): number[][][] {
  return [rig.leader, rig.guest].map(({ game }) =>
    game
      .scene()
      .world.entities.filter((one) => one.isActive && one.get(PlacementIdComponent)?.id === placementId)
      .map((one) => tileOf(one as Parameters<typeof tileOf>[0])),
  )
}

/** The friend stands on that tile of the leader's map and looks to the right, and everybody sees it. */
async function standFriend(rig: Rig, tileX: number, tileY: number): Promise<void> {
  const scene = rig.leader.game.scene()
  const hero = rig.hero(rig.leader, GUEST)
  const world = { scene, mapResource: scene.mapResource, events: scene.mapEvents }
  if (hero) arriveAt(world, hero, { tileX, tileY, facing: 'right' })
  await rig.pass(500)
}

/** What a talk that the friend reads on in looks like. */
function friendTalks(rig: Rig) {
  const scene = rig.leader.game.scene()
  const boxAt = ({ game }: Device) => SessionState.get(game.scene(), DialogueStateComponent)
  return {
    /** Whether a box is open at the leader and at the guest. */
    boxes: () => [rig.leader, rig.guest].map((one) => boxAt(one) !== null),
    isLocked: () => SessionState.get(scene, ControlLockComponent) !== null,
    /** What the box says at the leader. */
    line: () => boxAt(rig.leader)?.pages.flat().join(' '),
    async press(): Promise<void> {
      rig.guest.wish = { actionHeld: true }
      await rig.pass(150)
      rig.guest.wish = {}
      await rig.pass(600)
    },
  }
}

/** Tiles by their number in the sheet of the rig. */
const [GROUND, WATER, WALL] = [1, 2, 4]

/** What lies on a tile of the ground at one device, by its number in the sheet; `null` = nothing. */
function tileAt({ game }: Device, [x, y]: readonly [number, number], mapId = 'room'): number | null {
  const { loader } = game.engine as unknown as { loader: { resource: { maps: Map<string, MapResource> } } }
  const map = loader.resource.maps.get(mapId)
  // What was painted on a map that is shown is in its tilemaps until somebody asks.
  map?.syncShadowToMapData()
  const [sprite] = map?.mapData.layers[0].sprites?.filter((one) => one.x === x && one.y === y) ?? []
  return sprite ? sprite.spriteId + 1 : null
}

/** The guest walks to the right for so long and stops. Returns how many tiles that was at the leader. */
async function walk(rig: Rig, ms = 600): Promise<number> {
  const from = rig.tiles(rig.leader)[1]?.[0] ?? Number.NaN
  rig.guest.wish = RIGHT
  await rig.pass(ms)
  rig.guest.wish = {}
  await rig.pass(400)
  return (rig.tiles(rig.leader)[1]?.[0] ?? Number.NaN) - from
}

/** The guest goes through a door to `targetMapId`, from the map their hero is on at the leader. */
async function throughDoor(rig: Rig, targetMapId: string): Promise<void> {
  const from = livingMaps(rig.leader.game.scene().engine).find((map) => heroOf(map, GUEST))
  const door = { targetMapId, targetTileX: 6, targetTileY: 6, playerId: GUEST }
  if (from) mapEventsOf(from)?.emit(EngineEvent.TELEPORT_REQUESTED, door)
  // The map comes when it comes, and the clock here is the rig's: no more than ten seconds of it.
  for (let i = 0; i < 100 && rig.guest.game.engine.currentMapId !== targetMapId; i++) await rig.pass(100)
  await rig.pass(600)
}

/** An engine of the app hears a door itself; the one of the rig is put together by hand. */
function hearDoors({ leader }: Rig): void {
  const { engine } = leader.game
  const { loader } = engine as unknown as { loader: ProjectLoader }
  engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
}

/**
 * The leader stands before somebody who is made of `components`, and asks them. The friend
 * is in another corner of the map, or on another map: the talk is none of theirs.
 */
async function asked(components: readonly unknown[], { hasEconomy = false, friendIn = 'room' } = {}) {
  const rig = await playTwo({ things: [{ id: 'olaf', at: [8, 5], components }], hasEconomy })
  hearDoors(rig)
  const scene = rig.leader.game.scene()
  const world = { scene, mapResource: scene.mapResource, events: scene.mapEvents }
  const [mine, theirs] = [rig.hero(rig.leader, ME), rig.hero(rig.leader, GUEST)]
  if (mine) arriveAt(world, mine, { tileX: 7, tileY: 5, facing: 'right' })
  if (theirs) arriveAt(world, theirs, { tileX: 2, tileY: 2, facing: 'down' })
  await rig.pass(500)
  if (friendIn !== 'room') await throughDoor(rig, friendIn)
  const press = async (one: Device) => {
    one.wish = { actionHeld: true }
    await rig.pass(150)
    one.wish = {}
    await rig.pass(600)
  }
  await press(rig.leader)
  return {
    ...rig,
    press,
    /** Whether a box is open at the leader and at the guest. */
    boxes: () =>
      [rig.leader, rig.guest].map(({ game }) => SessionState.get(game.scene(), DialogueStateComponent) !== null),
    isLocked: () => SessionState.get(scene, ControlLockComponent) !== null,
    /** Who reads on in it, as the leader has it. */
    turn: () => whoseTurn(scene),
    /** The friend walks down for a moment. Returns how many tiles that was at the leader. */
    async stroll() {
      const map = () => livingMaps(scene.engine).find((one) => heroOf(one, GUEST))
      const y = () => {
        const hero = map() && heroOf(map() as typeof scene, GUEST)
        return hero ? Math.round(hero.pos.y / 16) : Number.NaN
      }
      const from = y()
      rig.guest.wish = { moveX: 0, moveY: 1 }
      await rig.pass(600)
      rig.guest.wish = {}
      await rig.pass(400)
      return y() - from
    },
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('building while a friend plays', async () => {
    await it('brings the tools, and the world goes on for the friend', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      engine.buildInRun(true)
      expect([engine.isWorldAlive(), engine.areToolsHere(), engine.isPlayedHere()]).toStrictEqual([true, true, false])
      expect(await walk(rig)).toBeGreaterThan(1)
      expect(rig.tiles(rig.guest)[1]).toStrictEqual(rig.tiles(rig.leader)[1])
      expect([rig.along.plays, rig.along.problem]).toStrictEqual([GUEST, null])
    })

    await it('lets a run go on that whoever builds had paused', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      expect(engine.pauseRun()).toBe(true)
      await rig.pass(300)
      expect(await walk(rig)).toBe(0)
      engine.buildInRun(true)
      expect(await walk(rig)).toBeGreaterThan(1)
      engine.buildInRun(false)
      expect(await walk(rig)).toBeGreaterThan(1)
    })

    await it('takes the hero of whoever builds off the map on both devices, and puts it back where it was', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      const [mine] = rig.tiles(rig.leader)
      engine.buildInRun(true)
      await rig.pass(400)
      expect([rig.hero(rig.leader, ME), rig.hero(rig.guest, ME)]).toStrictEqual([null, null])
      expect(await walk(rig)).toBeGreaterThan(1)
      engine.buildInRun(false)
      await rig.pass(400)
      expect(engine.isPlayedHere()).toBe(true)
      expect(rig.tiles(rig.leader)[0]).toStrictEqual(mine)
      expect(rig.tiles(rig.guest)[0]).toStrictEqual(mine)
    })

    await it('takes everybody at the keyboard of whoever builds off the map, and has them back with Play', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      engine.setSeats([
        { playerId: ME, source: { kind: 'keyboard', part: 'left' } },
        ...engine.seats.slice(1),
        { playerId: BESIDE, source: { kind: 'keyboard', part: 'right' } },
      ])
      await rig.pass(400)
      const here = (playerId: string) => [rig.leader, rig.guest].map((one) => rig.hero(one, playerId) !== null)
      expect(here(BESIDE)).toStrictEqual([true, true])
      engine.buildInRun(true)
      await rig.pass(400)
      // Their keys are tools now: nobody could step aside for them.
      expect([here(ME), here(BESIDE), here(GUEST)]).toStrictEqual([
        [false, false],
        [false, false],
        [true, true],
      ])
      expect(await walk(rig)).toBeGreaterThan(1)
      expect([here(ME), here(BESIDE)]).toStrictEqual([
        [false, false],
        [false, false],
      ])
      engine.buildInRun(false)
      await rig.pass(400)
      expect([here(ME), here(BESIDE)]).toStrictEqual([
        [true, true],
        [true, true],
      ])
    })

    for (const [what, components, hasEconomy] of [
      ['a talk', [{ type: 'actions', actions: [say('Hello'), say('Bye')] }], false],
      ['a question', [{ type: 'actions', actions: [QUESTION] }], false],
      [
        'a shop',
        [
          { type: 'actions', actions: [] },
          { type: 'shop', stock: [] },
        ],
        true,
      ],
    ] as const) {
      await it(`hands ${what} of whoever builds to a friend on that map, who ends it and walks on`, async () => {
        const rig = await asked([{ type: 'trigger', on: 'action-button' }, ...components], { hasEconomy })
        const { engine } = rig.leader.game
        expect([rig.boxes(), rig.isLocked(), rig.turn()]).toStrictEqual([[true, true], true, ME])
        engine.buildInRun(true)
        await rig.pass(400)
        // They were in another corner and had no part in it: it is theirs only because the leader builds.
        expect(rig.turn()).toBe(GUEST)
        for (let i = 0; i < 8 && rig.isLocked(); i++) await rig.press(rig.guest)
        expect([rig.boxes(), rig.isLocked()]).toStrictEqual([[false, false], false])
        expect(await rig.stroll()).toBeGreaterThan(1)
        engine.buildInRun(false)
        await rig.pass(400)
        expect([rig.tiles(rig.leader)[0], rig.boxes()]).toStrictEqual([
          [7, 5],
          [false, false],
        ])
      })
    }

    await it('keeps a talk for whoever builds while the last friend is on another map, and holds nobody', async () => {
      const rig = await asked(
        [
          { type: 'trigger', on: 'action-button' },
          { type: 'actions', actions: [say('Hello'), say('Bye')] },
        ],
        { friendIn: 'cave' },
      )
      const { engine } = rig.leader.game
      expect([rig.boxes()[0], rig.turn(), rig.guest.game.engine.currentMapId]).toStrictEqual([true, ME, 'cave'])
      engine.buildInRun(true)
      await rig.pass(400)
      // Nobody who could read it sees it, so it is nobody else's.
      expect([rig.boxes()[0], rig.turn()]).toStrictEqual([true, ME])
      await rig.press(rig.guest)
      expect(rig.boxes()[0]).toBe(true)
      expect(await rig.stroll()).toBeGreaterThan(1)
      // The friend comes to the map of the talk: now it is theirs to end.
      await throughDoor(rig, 'room')
      expect([rig.turn(), rig.boxes()]).toStrictEqual([GUEST, [true, true]])
      for (let i = 0; i < 8 && rig.isLocked(); i++) await rig.press(rig.guest)
      expect([rig.boxes(), rig.isLocked()]).toStrictEqual([[false, false], false])
      engine.buildInRun(false)
      await rig.pass(400)
      expect(rig.tiles(rig.leader)[0]).toStrictEqual([7, 5])
    })

    await it('shows a stroke and its undo on the screen of the friend at once', async () => {
      const rig = await playTwo({ canPaint: true })
      const { engine } = rig.leader.game
      engine.buildInRun(true)
      const there = [8, 3] as const
      expect(engine.paintTileAt('ground', ...there, WATER)).toBe(true)
      await rig.pass(200)
      expect([tileAt(rig.leader, there), tileAt(rig.guest, there)]).toStrictEqual([WATER, WATER])
      expect(engine.undo()).toBe(true)
      await rig.pass(200)
      expect([tileAt(rig.leader, there), tileAt(rig.guest, there)]).toStrictEqual([GROUND, GROUND])
      expect(engine.redo()).toBe(true)
      await rig.pass(200)
      expect([tileAt(rig.leader, there), tileAt(rig.guest, there)]).toStrictEqual([WATER, WATER])
      expect(rig.along.problem).toBe(null)
    })

    await it('makes a painted wall hold the friend on both devices, and its undo lets them through', async () => {
      const rig = await playTwo({ canPaint: true })
      const { engine } = rig.leader.game
      engine.buildInRun(true)
      const [from] = rig.tiles(rig.leader)[1] ?? []
      engine.paintTileAt('ground', from + 2, 5, WALL)
      await rig.pass(200)
      await walk(rig, 1500)
      expect([rig.tiles(rig.leader)[1], rig.tiles(rig.guest)[1]]).toStrictEqual([
        [from + 1, 5],
        [from + 1, 5],
      ])
      engine.undo()
      await rig.pass(200)
      expect(await walk(rig, 600)).toBeGreaterThan(1)
      expect(rig.tiles(rig.guest)[1]).toStrictEqual(rig.tiles(rig.leader)[1])
    })

    await it('changes the map in the copy of a friend who is on another one, and they come back to it as it is', async () => {
      const rig = await playTwo({ canPaint: true })
      const { engine } = rig.leader.game
      const there = [8, 3] as const
      hearDoors(rig)
      const goTo = (targetMapId: string) => throughDoor(rig, targetMapId)
      await goTo('cave')
      expect([rig.guest.game.engine.currentMapId, engine.currentMapId]).toStrictEqual(['cave', 'room'])
      engine.buildInRun(true)
      engine.paintTileAt('ground', ...there, WALL)
      await rig.pass(300)
      expect([engine.currentMapId, tileAt(rig.guest, there)]).toStrictEqual(['room', WALL])
      await goTo('room')
      expect([rig.along.problem, rig.guest.game.engine.currentMapId]).toStrictEqual([null, 'room'])
      expect(rig.tiles(rig.guest)[1]).toStrictEqual([6, 6])
      // And the next stroke is one of the map they see.
      engine.paintTileAt('ground', ...there, WATER)
      await rig.pass(300)
      expect(tileAt(rig.guest, there)).toBe(WATER)
    })

    await it('keeps the hero of whoever builds off a map that a friend opens meanwhile', async () => {
      const rig = await playTwo({ canPaint: true })
      const { engine } = rig.leader.game
      hearDoors(rig)
      const [mine] = rig.tiles(rig.leader)
      engine.buildInRun(true)
      await rig.pass(200)
      await throughDoor(rig, 'cave')
      const maps = livingMaps(rig.leader.game.scene().engine)
      expect([maps.length, maps.some((map) => heroOf(map, ME)), rig.tiles(rig.guest)[0]]).toStrictEqual([
        2,
        false,
        null,
      ])
      engine.buildInRun(false)
      await rig.pass(300)
      expect([rig.tiles(rig.leader)[0], maps.filter((map) => heroOf(map, ME)).length]).toStrictEqual([mine, 1])
    })

    await it('changes the ground and the things while the run goes on, and nothing else', async () => {
      const rig = await playTwo({ canPaint: true })
      const { engine } = rig.leader.game
      const name = () => rig.leader.game.scene().mapResource.mapData.layers[0].name
      engine.setRuntimeMode(false)
      expect(engine.renameLayer('ground', 'Floor')).toBe(true)
      engine.setRuntimeMode(true)
      rig.leader.game.frame(2)
      engine.buildInRun(true)
      const waits: string[] = []
      engine.events.on(EngineEvent.EDIT_WAITS, ({ kind }) => void waits.push(kind))
      // The newest step is one of a layer: it waits for the end of the run, and so does a new one.
      expect([engine.canUndo(), engine.undo()]).toStrictEqual([false, false])
      engine.renameLayer('ground', 'Soil')
      expect([name(), waits]).toStrictEqual(['Floor', ['layer.rename']])
      engine.paintTileAt('ground', 8, 3, WATER)
      expect(engine.placeObjectAt('h1', 'ground', 3, 9)).not.toBe(null)
      expect([engine.canUndo(), waits.length]).toStrictEqual([true, 1])
      engine.setRuntimeMode(false)
      for (let steps = 0; steps < 3; steps++) expect(engine.undo()).toBe(true)
      expect(name()).not.toBe('Floor')
    })

    await it('puts a new thing on the screen of the friend, where it walks about as it does here', async () => {
      const rig = await playTwo({ things: [{ id: 'rock', at: [9, 9], components: SOLID }], figures: { ann: WALKER } })
      const { engine } = rig.leader.game
      engine.buildInRun(true)
      await rig.pass(300)
      const ann = engine.placeObjectAt('ann', 'ground', 3, 3) ?? ''
      const seen = new Set<string>()
      // It walks where it likes: look until it was seen on two tiles, and six times at least.
      for (let look = 0; look < 40 && (look < 6 || seen.size < 2); look++) {
        await rig.pass(700)
        const [here, there] = bodiesOf(rig, ann)
        expect([here.length, there.length]).toStrictEqual([1, 1])
        // The friend sees it a moment later, and never more than a step away.
        expect(Math.abs(here[0][0] - there[0][0]) + Math.abs(here[0][1] - there[0][1])).toBeLessThan(2)
        seen.add(here[0].join())
      }
      expect(seen.size).toBeGreaterThan(1)
      // Its home is elsewhere now. It walked off, so it stays where it is. One that had come
      // back home just now would go along, so wait until it is away again.
      const isAtHome = () => {
        const at = rig.leader.game
          .scene()
          .world.entities.find((one) => one.isActive && one.get(PlacementIdComponent)?.id === ann)
          ?.get(TileTransformComponent)
        return at?.tileX === 3 && at?.tileY === 3
      }
      for (let tries = 0; isAtHome() && tries < 200; tries++) await rig.pass(50)
      expect(isAtHome()).toBe(false)
      const [[before]] = bodiesOf(rig, ann)
      expect(engine.movePlacement(ann, 10, 10)).toBe(true)
      await rig.pass(100)
      const [[after]] = bodiesOf(rig, ann)
      expect(Math.abs(after[0] - before[0]) + Math.abs(after[1] - before[1])).toBeLessThan(2)
      expect(engine.undo()).toBe(true)
      expect(engine.undo()).toBe(true)
      await rig.pass(400)
      expect([bodiesOf(rig, ann), rig.along.problem]).toStrictEqual([[[], []], null])
    })

    await it('moves a thing that stands at home, takes one away, and an undo brings back one of it', async () => {
      const rig = await playTwo({ things: [{ id: 'rock', at: [9, 9], components: SOLID }] })
      const { engine } = rig.leader.game
      engine.buildInRun(true)
      await rig.pass(300)
      expect(engine.movePlacement('rock', 10, 9)).toBe(true)
      await rig.pass(400)
      expect(bodiesOf(rig, 'rock')).toStrictEqual([[[10, 9]], [[10, 9]]])
      expect(engine.removeObject('rock')).toBe(true)
      await rig.pass(400)
      expect(bodiesOf(rig, 'rock')).toStrictEqual([[], []])
      expect(engine.undo()).toBe(true)
      await rig.pass(400)
      expect(bodiesOf(rig, 'rock')).toStrictEqual([[[10, 9]], [[10, 9]]])
      // The wall it is holds the friend at both devices, where it stands now.
      await standFriend(rig, 8, 9)
      await walk(rig, 1500)
      expect([rig.tiles(rig.leader)[1], rig.tiles(rig.guest)[1], rig.along.problem]).toStrictEqual([
        [9, 9],
        [9, 9],
        null,
      ])
    })

    await it('gives a friend who comes to the map later the things as they are, each with its number', async () => {
      const rig = await playTwo({
        things: [
          { id: 'rock', at: [9, 9], components: SOLID },
          { id: 'zed', at: [2, 9], components: WALKER },
        ],
        figures: { ann: WALKER, tree: SOLID },
      })
      hearDoors(rig)
      const { engine } = rig.leader.game
      await throughDoor(rig, 'cave')
      engine.buildInRun(true)
      await rig.pass(300)
      // Their ids come before those of the map in order, and one of the map goes: every number would shift.
      const tree = engine.placeObjectAt('tree', 'ground', 3, 3) ?? ''
      const ann = engine.placeObjectAt('ann', 'ground', 4, 8) ?? ''
      expect(engine.removeObject('rock')).toBe(true)
      await rig.pass(1500)
      await throughDoor(rig, 'room')
      expect([rig.guest.game.engine.currentMapId, rig.along.problem]).toStrictEqual(['room', null])
      for (let look = 0; look < 4; look++) {
        await rig.pass(700)
        expect([bodiesOf(rig, tree), bodiesOf(rig, 'rock')]).toStrictEqual([
          [[[3, 3]], [[3, 3]]],
          [[], []],
        ])
        for (const walker of [ann, 'zed']) {
          const [here, there] = bodiesOf(rig, walker)
          expect([here.length, there.length]).toStrictEqual([1, 1])
          expect(Math.abs(here[0][0] - there[0][0]) + Math.abs(here[0][1] - there[0][1])).toBeLessThan(2)
        }
      }
    })

    await it('sets a friend beside a wall that is built where they stand, painted or placed', async () => {
      const rig = await playTwo({ figures: { tree: SOLID }, canPaint: true })
      const { engine } = rig.leader.game
      engine.buildInRun(true)
      await rig.pass(300)
      // Where a hero is the leader says. The device of the friend puts nobody anywhere itself.
      let putThere = 0
      rig.guest.game.engine.events.on(EngineEvent.PLAYER_ARRIVED, () => void putThere++)
      for (const build of [
        (x: number, y: number) => engine.paintTileAt('ground', x, y, WALL),
        (x: number, y: number) => engine.placeObjectAt('tree', 'ground', x, y) !== null,
      ]) {
        const [x, y] = rig.tiles(rig.leader)[1] ?? []
        expect(build(x, y)).toBe(true)
        await rig.pass(400)
        const [here, there] = [rig.tiles(rig.leader)[1], rig.tiles(rig.guest)[1]]
        expect(here).toStrictEqual(there)
        expect(Math.abs((here?.[0] ?? 0) - x) + Math.abs((here?.[1] ?? 0) - y)).toBe(1)
        expect(await walk(rig, 300)).toBeGreaterThan(0)
      }
      expect([rig.along.problem, putThere]).toStrictEqual([null, 0])
    })

    await it('leaves a friend where they are with walls all around, and lets them walk out', async () => {
      const walls = [
        [5, 5],
        [7, 5],
        [6, 4],
        [6, 6],
      ] as const
      const rig = await playTwo({ canPaint: true, walls })
      const { engine } = rig.leader.game
      engine.buildInRun(true)
      await rig.pass(300)
      expect(rig.tiles(rig.leader)[1]).toStrictEqual([6, 5])
      engine.paintTileAt('ground', 6, 5, WALL)
      await rig.pass(400)
      expect([rig.tiles(rig.leader)[1], rig.tiles(rig.guest)[1]]).toStrictEqual([
        [6, 5],
        [6, 5],
      ])
      rig.guest.wish = { moveX: 0, moveY: 1 }
      await rig.pass(900)
      rig.guest.wish = {}
      await rig.pass(400)
      const [here, there] = [rig.tiles(rig.leader)[1], rig.tiles(rig.guest)[1]]
      expect([here, (here?.[1] ?? 0) > 6]).toStrictEqual([there, true])
    })

    await it('keeps somebody who is in a talk as they are until it is over, moved or removed', async () => {
      const rig = await playTwo({ things: [{ id: 'olaf', at: [8, 5], components: TALKER }] })
      const { engine } = rig.leader.game
      const { boxes, isLocked, press } = friendTalks(rig)
      engine.buildInRun(true)
      await standFriend(rig, 7, 5)
      await press()
      expect([boxes(), isLocked()]).toStrictEqual([[true, true], true])
      expect(engine.movePlacement('olaf', 9, 5)).toBe(true)
      await rig.pass(500)
      // Its home is another, and it stays before the friend who reads.
      expect([boxes(), bodiesOf(rig, 'olaf')]).toStrictEqual([
        [true, true],
        [[[8, 5]], [[8, 5]]],
      ])
      expect(engine.removeObject('olaf')).toBe(true)
      await rig.pass(500)
      expect([boxes(), isLocked(), bodiesOf(rig, 'olaf')[0]]).toStrictEqual([[true, true], true, [[8, 5]]])
      for (let i = 0; i < 4 && isLocked(); i++) await press()
      expect([boxes(), isLocked(), bodiesOf(rig, 'olaf')]).toStrictEqual([[false, false], false, [[], []]])
      expect(await walk(rig)).toBeGreaterThan(1)
      expect(rig.along.problem).toBe(null)
    })

    await it('lets a talk go on to its end when the removal of its speaker is undone meanwhile', async () => {
      for (const waitMs of [0, 500]) {
        const rig = await playTwo({ things: [{ id: 'olaf', at: [8, 5], components: TALKER }] })
        const { engine } = rig.leader.game
        const { boxes, isLocked, line, press } = friendTalks(rig)
        engine.buildInRun(true)
        await standFriend(rig, 7, 5)
        await press()
        expect([boxes(), line()]).toStrictEqual([[true, true], 'Hello'])
        expect(engine.removeObject('olaf')).toBe(true)
        await rig.pass(waitMs)
        expect(engine.undo()).toBe(true)
        await rig.pass(500)
        expect([boxes(), isLocked(), line()]).toStrictEqual([[true, true], true, 'Hello'])
        const lines = new Set<string | undefined>()
        for (let i = 0; i < 8 && isLocked(); i++) {
          await press()
          lines.add(line())
        }
        // It ended with its last line, and nobody who was given back goes with it.
        expect([[...lines], boxes(), isLocked()]).toStrictEqual([['Bye', undefined], [false, false], false])
        expect(bodiesOf(rig, 'olaf')).toStrictEqual([[[8, 5]], [[8, 5]]])
        // They can be talked to again, by the friend as before.
        await press()
        expect([boxes(), rig.along.problem]).toStrictEqual([[true, true], null])
      }
    })

    await it('leaves a thing over the head of whoever carries it, and takes it away when it is removed', async () => {
      const rig = await playTwo({ things: [{ id: 'stone', at: [8, 5], components: STONE }], canCarry: true })
      const { engine } = rig.leader.game
      const scene = rig.leader.game.scene()
      const carries = () =>
        [rig.leader, rig.guest].map((one) => rig.hero(one, GUEST)?.get(CarriesComponent)?.thing.isActive ?? null)
      engine.buildInRun(true)
      await standFriend(rig, 7, 5)
      scene.mapEvents.emit(EngineEvent.PLAYER_ACTION_PRESSED, { playerId: GUEST, tileX: 7, tileY: 5, facing: 'right' })
      await rig.pass(600)
      expect(carries()).toStrictEqual([true, true])
      expect(engine.movePlacement('stone', 9, 9)).toBe(true)
      await rig.pass(500)
      expect([carries(), bodiesOf(rig, 'stone').map((bodies) => bodies.length)]).toStrictEqual([
        [true, true],
        [1, 1],
      ])
      expect(engine.removeObject('stone')).toBe(true)
      await rig.pass(500)
      expect([carries(), bodiesOf(rig, 'stone')]).toStrictEqual([
        [null, null],
        [[], []],
      ])
      expect(await walk(rig)).toBeGreaterThan(1)
      expect(rig.along.problem).toBe(null)
    })

    await it('gives a friend who comes after a stroke the map as it is, though nobody was there for it', async () => {
      const rig = await playTwo({ canPaint: true })
      const { engine } = rig.leader.game
      const there = [8, 3] as const
      rig.leave()
      await rig.pass(300)
      engine.buildInRun(true)
      engine.paintTileAt('ground', ...there, WALL)
      await rig.pass(300)
      // Their game is the one of before the stroke, as one is that the door gave earlier.
      expect([tileAt(rig.leader, there), tileAt(rig.guest, there)]).toStrictEqual([WALL, GROUND])
      const line = rig.newLine()
      engine.together.lead(line.host, { name: 'Fox', place: 1 })
      const along = rig.guest.game.engine.together.playAlong(line.guest)
      await rig.pass(1500)
      expect([along.problem, along.plays, tileAt(rig.guest, there)]).toStrictEqual([null, GUEST, WALL])
      // And from now on they hear of each edit.
      engine.undo()
      await rig.pass(300)
      expect([along.problem, tileAt(rig.guest, there)]).toStrictEqual([null, GROUND])
    })

    await it('says nothing of what is built between two runs', async () => {
      const rig = await playTwo({ canPaint: true })
      const { engine } = rig.leader.game
      const there = [8, 3] as const
      engine.setRuntimeMode(false)
      await rig.pass(200)
      engine.paintTileAt('ground', ...there, WALL)
      await rig.pass(300)
      expect([tileAt(rig.leader, there), tileAt(rig.guest, there)]).toStrictEqual([WALL, GROUND])
    })

    await it('takes no edit from a friend', async () => {
      const rig = await playTwo({ canPaint: true })
      const there = [8, 3] as const
      const command = new PaintTileCommand({
        layerId: 'ground',
        tileX: 8,
        tileY: 3,
        spriteId: WALL,
        previousSprites: [],
      })
      const word: EditWord = { mapId: 'room', ...heardEdit(command, 'apply'), direction: 'apply' }
      rig.line.guest.send({ kind: EDIT_KIND, payload: word })
      await rig.pass(300)
      expect([tileAt(rig.leader, there), tileAt(rig.guest, there)]).toStrictEqual([GROUND, GROUND])
    })

    await it('is another version of the line than the one without it', async () => {
      expect(PLAY_VERSION).toBe(11)
    })

    await it('has a friend back where they were, and not where whoever built came back', async () => {
      const rig = await playTwo()
      hearDoors(rig)
      const { engine } = rig.leader.game
      const scene = rig.leader.game.scene()
      // Somebody else stays there, or the map would wait for the friend with their hero on it.
      engine.setSeats([...engine.seats, { playerId: BESIDE, source: { kind: 'line' } }])
      await rig.pass(300)
      expect(heroOf(scene, BESIDE)).not.toBeNull()
      await standFriend(rig, 3, 3)
      engine.buildInRun(true)
      await rig.pass(300)
      scene.camera.pos.setTo(15 * 16, 15 * 16)
      engine.buildInRun(false)
      await rig.pass(300)
      expect(rig.tiles(rig.leader)[0]).not.toEqual([5, 5])
      const door = { targetMapId: 'cave', targetTileX: 6, targetTileY: 6, playerId: ME }
      scene.mapEvents.emit(EngineEvent.TELEPORT_REQUESTED, door)
      for (let i = 0; i < 100 && engine.currentMapId !== 'cave'; i++) await rig.pass(100)
      const friend = () => heroOf(scene, GUEST)
      const at = () => friend() && tileOf(friend() as Parameters<typeof tileOf>[0])
      expect([engine.currentMapId, at()]).toStrictEqual(['cave', [3, 3]])
      // Their device says nothing for a while, and then goes on.
      rig.guest.isOff = true
      await rig.pass(5000)
      expect(friend()).toBeNull()
      rig.guest.isOff = false
      await rig.pass(1500)
      expect(at()).toStrictEqual([3, 3])
    })

    await it('goes on for whoever builds when the last friend leaves, and their things are there with Play', async () => {
      const items = [{ id: 'apple', name: 'Apple', kind: 'key' as const }]
      const rig = await playTwo({ hasEconomy: true, items, things: [{ id: 'ann', at: [2, 2], components: WALKER }] })
      const { engine } = rig.leader.game
      const scene = rig.leader.game.scene()
      engine.setBagItem(GUEST, 'apple', 2)
      engine.buildInRun(true)
      await rig.pass(400)
      let isFree = false
      const free = engine.whenMapIsFree()?.then(() => (isFree = true))
      expect(engine.holdWorld(true)).toBe(false)
      rig.leave()
      engine.friendsLeft()
      await free
      await rig.pass(400)
      expect([isFree, engine.isWorldAlive(), engine.areToolsHere()]).toStrictEqual([true, true, true])
      const places = new Set<string>()
      for (let look = 0; look < 60 && places.size < 2; look++) {
        places.add(bodiesOf(rig, 'ann')[0].join())
        await rig.pass(200)
      }
      expect([places.size, rig.leader.game.scene() === scene]).toStrictEqual([2, true])
      expect(engine.holdWorld(true)).toBe(true)
      engine.buildInRun(false)
      await rig.pass(400)
      expect(engine.getRuntimeSnapshot()?.players[ME]?.bag).toStrictEqual({ apple: 2 })
    })

    await it('does nothing without a run', async () => {
      const rig = await playTwo()
      const { engine } = rig.leader.game
      engine.setRuntimeMode(false)
      engine.buildInRun(true)
      expect([engine.isWorldAlive(), engine.areToolsHere()]).toStrictEqual([false, true])
      engine.buildInRun(false)
      expect(engine.areToolsHere()).toBe(true)
    })
  })
}
