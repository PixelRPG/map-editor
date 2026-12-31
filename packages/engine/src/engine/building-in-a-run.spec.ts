/** Somebody builds while a friend plays on: two whole engines, each at its own frames, over a made-up line. */

import { describe, expect, it } from '@gjsify/unit'
import { PaintTileCommand } from '../commands/paint-tile.command.ts'
import { EDIT_KIND, type EditWord, PLAY_VERSION } from '../play-line/messages.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { heroOf } from '../services/heroes.ts'
import { livingMaps } from '../services/scene-life.ts'
import { heardEdit } from '../sync/session-controller.ts'
import { EngineEvent } from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import type { ProjectLoader } from './project-loader.ts'
import { GUEST, playTwo } from './two-devices-rig.ts'
import { ME } from './two-heroes-rig.ts'

type Rig = Awaited<ReturnType<typeof playTwo>>
type Device = Rig['leader']
const RIGHT = { moveX: 1, moveY: 0 }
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
      // An engine of the app hears a door itself; the one of the rig is put together by hand.
      const { loader } = engine as unknown as { loader: ProjectLoader }
      engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
      /** The guest goes through a door, from the map their hero is on at the leader. */
      const goTo = async (targetMapId: string) => {
        const from = livingMaps(rig.leader.game.scene().engine).find((map) => heroOf(map, GUEST))
        const door = { targetMapId, targetTileX: 6, targetTileY: 6, playerId: GUEST }
        if (from) mapEventsOf(from)?.emit(EngineEvent.TELEPORT_REQUESTED, door)
        // The map comes when it comes, and the clock here is the rig's: no more than ten seconds of it.
        for (let i = 0; i < 100 && rig.guest.game.engine.currentMapId !== targetMapId; i++) await rig.pass(100)
        await rig.pass(600)
      }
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
      const { loader } = engine as unknown as { loader: ProjectLoader }
      engine.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => loader.teleport(door))
      const [mine] = rig.tiles(rig.leader)
      engine.buildInRun(true)
      await rig.pass(200)
      const door = { targetMapId: 'cave', targetTileX: 6, targetTileY: 6, playerId: GUEST }
      mapEventsOf(rig.leader.game.scene())?.emit(EngineEvent.TELEPORT_REQUESTED, door)
      for (let i = 0; i < 100 && rig.guest.game.engine.currentMapId !== 'cave'; i++) await rig.pass(100)
      await rig.pass(600)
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

    await it('changes nothing but the ground while the run goes on', async () => {
      const rig = await playTwo({ canPaint: true })
      const { engine } = rig.leader.game
      const things = () => rig.leader.game.scene().mapResource.mapData.objectPlacements?.length
      const before = things()
      engine.setRuntimeMode(false)
      const placed = engine.placeObjectAt('h1', 'ground', 9, 9)
      expect(things()).toBe((before ?? 0) + 1)
      engine.setRuntimeMode(true)
      rig.leader.game.frame(2)
      engine.buildInRun(true)
      const waits: string[] = []
      engine.events.on(EngineEvent.EDIT_WAITS, ({ kind }) => void waits.push(kind))
      // The newest step is a thing: it waits for the end of the run, and so does a new one.
      expect([engine.canUndo(), engine.undo()]).toStrictEqual([false, false])
      engine.placeObjectAt('h1', 'ground', 3, 9)
      expect([things(), waits]).toStrictEqual([(before ?? 0) + 1, ['object.place']])
      engine.paintTileAt('ground', 8, 3, WATER)
      expect(engine.canUndo()).toBe(true)
      engine.setRuntimeMode(false)
      expect(engine.undo()).toBe(true)
      expect(engine.undo()).toBe(true)
      expect([things(), placed !== null]).toStrictEqual([before, true])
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
      expect(PLAY_VERSION).toBe(10)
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
