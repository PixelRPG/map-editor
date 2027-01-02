/** Somebody builds while a friend plays on: the map is theirs to drag and to zoom, whatever goes on in the run. */

import { describe, expect, it } from '@gjsify/unit'
import { PointerType, vec } from 'excalibur'
import { MenuStateComponent } from '../components/menu-state.component.ts'
import { openMenu } from '../services/menu-state.ts'
import { type BuildingPlan, buildingStamp } from '../resource/building.ts'
import { isRunPaused, pauseRun } from '../services/run-pause.ts'
import { SessionState } from '../utils/session-state.ts'
import { type Point } from './hand.fixture.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { buildWithFriend, MIDDLE } from './hands-on-the-map.fixture.ts'

/** A hut of two rows of wall, and a ridge above the hero, with the tiles of the rig: 3 is a wall. */
const HUT: BuildingPlan = {
  id: 'hut',
  tiles: [Array.from({ length: 3 }, () => [3, 3, 3])],
  above: 1,
  wider: [1],
  taller: [1],
  door: { x: 1, y: 2 },
}
/** A floor, and a wall all around it but for the door. */
const CHAMBER: BuildingPlan = {
  id: 'chamber',
  tiles: [
    Array.from({ length: 3 }, () => [1, 1, 1]),
    [
      [3, 3, 3],
      [3, -1, 3],
      [3, 3, 3],
    ],
  ],
  inside: 'door',
  wider: [1],
  taller: [1],
  door: { x: 1, y: 2 },
}
const DOOR = [{ type: 'collision' }]

const RIGHT = { moveX: 1, moveY: 0 }
const ALONG = [
  [40, 24],
  [40, 24],
]

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('the map while somebody builds and a friend plays', async () => {
    await it('goes along with the mouse and with a finger, and stays there', async () => {
      const { rig, drag } = await buildWithFriend()
      rig.guest.wish = RIGHT
      expect(await drag(PointerType.Mouse)).toStrictEqual(ALONG)
      expect(await drag(PointerType.Touch)).toStrictEqual(ALONG)
    })

    await it('says where the map ends and a press does nothing', async () => {
      const { engine, scene } = await buildWithFriend()
      expect(engine.isOnMap(...MIDDLE)).toBe(true)
      // Its corner in the middle of the view.
      scene().camera.pos = vec(0, 0)
      const [x, y] = MIDDLE
      expect(engine.isOnMap(x + 20, y + 20)).toBe(true)
      expect(engine.isOnMap(x - 20, y + 20)).toBe(false)
      expect(engine.isOnMap(x + 20, y - 20)).toBe(false)
    })

    await it('comes nearer with the wheel, and stays so', async () => {
      const { rig, hand, view } = await buildWithFriend()
      const before = view()
      hand.wheel([120, 40], 1)
      const after = view()
      expect(after.zoom).toBeGreaterThan(before.zoom)
      // What lies under the wheel stays there, so the middle goes that way.
      expect([after.x > before.x, after.y < before.y]).toStrictEqual([true, true])
      await rig.pass(600)
      expect(view()).toStrictEqual(after)
    })

    await it('goes along with the arrow keys', async () => {
      const { rig, engine, view } = await buildWithFriend()
      const before = view()
      engine.mapCursor({ kind: 'show' })
      for (let i = 0; i < 12; i++) {
        engine.mapCursor({ kind: 'step', dx: 1, dy: 0, held: false } as never)
        await rig.pass(20)
      }
      const moved = view().x - before.x
      expect(moved).toBeGreaterThan(40)
      await rig.pass(600)
      expect(view().x - before.x).toBe(moved)
    })

    await it('leads to a friend who is followed, and is free again after', async () => {
      const { rig, engine, view, drag } = await buildWithFriend()
      engine.panCameraTo(200, 220)
      await rig.pass(2000)
      expect([view().x, view().y]).toStrictEqual([200, 220])
      engine.stopCameraFollow()
      expect(await drag()).toStrictEqual(ALONG)
    })

    await it('can be dragged after a thing was moved, and after that was undone', async () => {
      const { rig, engine, drag } = await buildWithFriend({
        things: [{ id: 'stone', at: [18, 24], components: [{ type: 'collision' }] }],
      })
      expect(engine.movePlacement('stone', 20, 22)).toBe(true)
      await rig.pass(200)
      expect(await drag()).toStrictEqual(ALONG)
      expect(engine.undo()).toBe(true)
      expect(await drag()).toStrictEqual(ALONG)
    })

    await it('can be dragged on another map, and back on the first', async () => {
      const { rig, engine, drag } = await buildWithFriend()
      for (const map of ['cave', 'room']) {
        await engine.loadMap(map)
        await rig.pass(600)
        expect([map, engine.currentMapId, await drag()]).toStrictEqual([map, map, ALONG])
      }
    })

    await it('can be dragged in a world that stands still', async () => {
      const { scene, drag, hand, view } = await buildWithFriend()
      expect(pauseRun(scene())).toBe(true)
      expect(await drag()).toStrictEqual(ALONG)
      const { zoom } = view()
      hand.wheel(MIDDLE, 1)
      expect(view().zoom).toBeGreaterThan(zoom)
    })

    await it('can be dragged by somebody who had a menu open as they began to build', async () => {
      const { rig, engine, scene, drag } = await buildWithFriend()
      engine.buildInRun(false)
      await rig.pass(200)
      openMenu(scene(), { id: 'bag', rows: [], cursor: 0 } as never)
      await rig.pass(200)
      engine.buildInRun(true)
      await rig.pass(200)
      expect([isRunPaused(scene()), SessionState.get(scene(), MenuStateComponent)]).toStrictEqual([false, null])
      expect(await drag()).toStrictEqual(ALONG)
    })

    await it('is the camera of the run again as soon as they play on, in the middle of what they saw', async () => {
      const { rig, engine, view, drag } = await buildWithFriend()
      const before = view()
      await drag()
      engine.buildInRun(false)
      await rig.pass(600)
      // Two and a half tiles to the left and one and a half up, to the nearest tile; the camera stands to the hero as before.
      expect([view().x - before.x, view().y - before.y]).toStrictEqual([-48, -32])
    })

    /** A hut, or what `plan` says, in the hand, and where the friend stands on both devices. */
    async function withHut(hasRoofs: boolean, plan = HUT) {
      const built = await buildWithFriend({ figures: { door: DOOR }, canPaint: true, hasRoofs })
      const { rig, hand, engine, view } = built
      engine.setActiveTool('pencil')
      engine.setActiveStamp(buildingStamp({ plan, spriteSetId: 'tiles', doorId: 'door' }))
      const point = ([x, y]: Point): Point => {
        const { x: left, y: top, zoom } = view()
        return [MIDDLE[0] + (x * 16 + 8 - left) * zoom, MIDDLE[1] + (y * 16 + 8 - top) * zoom]
      }
      return {
        ...built,
        friends: () => [rig.leader, rig.guest].map((device) => rig.tiles(device)[1]),
        /** What both have on the map. */
        maps: () =>
          [rig.leader, rig.guest].map(({ game }) => {
            const { mapResource } = game.scene()
            mapResource.syncShadowToMapData()
            const { layers, objectPlacements = [] } = mapResource.mapData
            const walls = layers.flatMap(({ id, sprites = [] }) =>
              sprites.flatMap(({ x, y, spriteId }) => (spriteId === 3 ? [`${id} ${x},${y}`] : [])),
            )
            return { walls: walls.sort(), doors: objectPlacements.map(({ tileX, tileY }) => `${tileX},${tileY}`) }
          }),
        async pull(from: Point, to: Point) {
          hand.down(point(from))
          await rig.pass(40)
          hand.move(point(to))
          await rig.pass(40)
          hand.up(point(to))
          await rig.pass(600)
        },
      }
    }

    await it('takes a house over a friend, who walks out of it, and one undo takes it away for both', async () => {
      const t = await withHut(true)
      const [before] = t.maps()
      const [[x, y]] = t.friends() as [number, number][]
      await t.pull([x - 1, y - 2], [x + 2, y + 1])
      const [here, there] = t.maps()
      expect(here).toStrictEqual(there)
      expect([here.walls.length, here.walls.filter((one) => one.startsWith('roofs')).length]).toStrictEqual([16, 4])
      expect(here.doors).toContain(`${x},${y + 1}`)
      // No free tile within reach: both devices leave them where they are, and they walk out.
      for (let look = 0; look < 10; look++) {
        await t.rig.pass(50)
        expect(t.friends()).toStrictEqual([
          [x, y],
          [x, y],
        ])
      }
      t.rig.guest.wish = { moveX: -1, moveY: 0 }
      await t.rig.pass(600)
      t.rig.guest.wish = {}
      await t.rig.pass(400)
      const [friend, seen] = t.friends() as [number, number][]
      expect([friend, friend[0] < x - 1]).toStrictEqual([seen, true])
      expect(t.engine.undo()).toBe(true)
      await t.rig.pass(400)
      expect([...t.maps(), t.rig.along.problem]).toStrictEqual([before, before, null])
    })

    await it('takes a room around a friend, who stays on its floor and cannot walk through its walls', async () => {
      // It lies flat, so it needs no layer above the hero.
      const t = await withHut(false, CHAMBER)
      const [[x, y]] = t.friends() as [number, number][]
      await t.pull([x - 2, y - 2], [x + 2, y + 2])
      const [here, there] = t.maps()
      expect(here).toStrictEqual(there)
      expect([here.walls.length, here.doors.includes(`${x},${y + 2}`)]).toStrictEqual([15, true])
      expect(t.friends()).toStrictEqual([
        [x, y],
        [x, y],
      ])
      t.rig.guest.wish = { moveX: -1, moveY: 0 }
      await t.rig.pass(1200)
      t.rig.guest.wish = {}
      await t.rig.pass(400)
      expect([t.friends(), t.rig.along.problem]).toStrictEqual([
        [
          [x - 1, y],
          [x - 1, y],
        ],
        null,
      ])
    })

    await it('takes a house with a layer for its ridge where the map has none, and one undo takes both', async () => {
      const t = await withHut(false)
      const layers = () => [t.rig.leader, t.rig.guest].map(({ game }) => game.scene().mapResource.mapData.layers.length)
      const before = t.maps()
      const [[x, y]] = t.friends() as [number, number][]
      await t.pull([x - 1, y - 2], [x + 2, y + 1])
      const [here, there] = t.maps()
      expect([layers(), here]).toStrictEqual([[2, 2], there])
      expect(here.walls.length).toBeGreaterThan(before[0].walls.length)
      t.engine.undo()
      await t.rig.pass(400)
      expect([layers(), t.maps(), t.engine.canUndo()]).toStrictEqual([[1, 1], before, false])
    })
  })
}
