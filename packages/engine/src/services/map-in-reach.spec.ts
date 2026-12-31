/** The map cannot be pushed out of the window while it is edited, however the camera got there. */

import { describe, expect, it } from '@gjsify/unit'
import { type Entity, type Scene, vec } from 'excalibur'
import { RuntimeModeComponent } from '../components/index.ts'
import type { MapData } from '../types/data/index.ts'
import { Engine } from '../engine.ts'
import { pretendedCanvas } from '../utils/pretended-gl.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { backIntoReach, keepMapInReach } from './map-in-reach.ts'
import { mapPixelRect } from './map-bounds.ts'
import { insetCameraTarget, normalizeViewportInset, openingTarget, uncoveredView } from './viewport-inset.ts'

const TILE = 16
const RESOLUTION = { width: 360, height: 640 }

/** An editor scene on a phone, looking at a map of 20 by 14 tiles. */
function editor(zoom = 1) {
  const entities: Entity[] = []
  const map = { columns: 20, rows: 14, tileWidth: TILE, tileHeight: TILE } as unknown as MapData
  const camera = { pos: vec(160, 112), zoom }
  const scene = {
    entities,
    add: (entity: Entity) => void entities.push(entity),
    engine: { screen: { resolution: { ...RESOLUTION } } },
    camera: {
      get pos() {
        return camera.pos
      },
      set pos(pos) {
        camera.pos = pos
      },
      get zoom() {
        return camera.zoom
      },
      set zoom(zoom) {
        camera.zoom = zoom
      },
      get x() {
        return camera.pos.x
      },
      set x(x: number) {
        camera.pos = vec(x, camera.pos.y)
      },
      get y() {
        return camera.pos.y
      },
      set y(y: number) {
        camera.pos = vec(camera.pos.x, y)
      },
    },
  } as unknown as Scene
  return { scene, map, camera, resolution: (scene.engine.screen as { resolution: typeof RESOLUTION }).resolution }
}

type Editor = ReturnType<typeof editor>

/** How many pixels of the map one sees between the chrome, across and down. */
function seen({ map, camera, resolution }: Editor, inset = normalizeViewportInset(null)) {
  const view = uncoveredView({ pos: camera.pos, zoom: camera.zoom, resolution, inset })
  const along = (length: number, from: number, room: number) =>
    Math.round((Math.min(length, from + room) - Math.max(0, from)) * camera.zoom)
  return [along(map.columns * TILE, view.left, view.width), along(map.rows * TILE, view.top, view.height)]
}

export default async () => {
  await describe('keeping the map in reach', async () => {
    await it('stops it where a third of the window still shows it, on every side', async () => {
      const game = editor(2)
      for (const [x, y] of [
        [-9000, 112],
        [9000, 112],
        [160, -9000],
        [160, 9000],
        [9000, 9000],
      ]) {
        game.camera.pos = vec(x, y)
        keepMapInReach(game.scene, game.map, normalizeViewportInset(null))
        const [across, down] = seen(game)
        expect(across >= 120 && down >= 213).toBe(true)
        expect([across === 120, down === 213]).toStrictEqual([x !== 160, y !== 112])
      }
    })

    await it('leaves the camera alone while enough is seen', async () => {
      const game = editor()
      game.camera.pos = vec(290, 200)
      const { pos } = game.camera
      keepMapInReach(game.scene, game.map, normalizeViewportInset({ top: 60 }))
      expect(game.camera.pos === pos).toBe(true)
    })

    await it('counts what a sheet and a bar cover as gone', async () => {
      const game = editor()
      const inset = normalizeViewportInset({ top: 70, bottom: 300 })
      game.camera.pos = vec(160, -400)
      keepMapInReach(game.scene, game.map, inset)
      expect(seen(game, inset)[1]).toBe(90)
    })

    await it('brings it back after another window size, and after it was cut smaller', async () => {
      const game = editor()
      game.camera.pos = vec(-40, 112)
      keepMapInReach(game.scene, game.map, normalizeViewportInset(null))
      expect(game.camera.pos.x).toBe(-40)
      game.resolution.width = 200
      keepMapInReach(game.scene, game.map, normalizeViewportInset(null))
      expect(seen(game)[0]).toBe(67)
      game.camera.pos = vec(320, 112)
      ;(game.map as { columns: number }).columns = 8
      keepMapInReach(game.scene, game.map, normalizeViewportInset(null))
      expect(seen(game)[0]).toBe(67)
    })

    await it('pulls nobody back on the way to a thing at the very edge, or after a friend', async () => {
      const [right, bottom] = [20 * TILE, 14 * TILE]
      const half = TILE / 2
      const edges = [half, right / 2, right - half].flatMap((x) =>
        [half, bottom / 2, bottom - half].map((y) => ({ x, y })),
      )
      // A friend may point beside the map as well.
      const beside = [
        { x: -500, y: -500 },
        { x: right + 500, y: bottom + 500 },
      ]
      const pulled: unknown[] = []
      for (const zoom of [0.1, 0.5, 1, 3, 8]) {
        for (const inset of [{}, { top: 70, bottom: 106 }, { top: 70, bottom: 584 }].map(normalizeViewportInset)) {
          const game = editor(zoom)
          const keep = () => keepMapInReach(game.scene, game.map, inset)
          const view = { zoom, resolution: RESOLUTION, inset }
          const ways = [
            ...edges.map((to) => ({ to: insetCameraTarget(to, inset, zoom), step: 0.25 })),
            ...[...edges, ...beside].map((to) => ({ to: openingTarget(to, mapPixelRect(game.map), view), step: 0.14 })),
          ]
          for (const start of [vec(-9000, -9000), vec(9000, -9000), vec(9000, 9000)]) {
            for (const { to, step } of ways) {
              game.camera.pos = start
              keep()
              for (let frame = 0; frame < 40; frame++) {
                const { x, y } = game.camera.pos
                const next = vec(x + (to.x - x) * step, y + (to.y - y) * step)
                game.camera.pos = next
                keep()
                const by = game.camera.pos.distance(next)
                if (by > 1e-6) pulled.push({ zoom, inset, to, frame, by })
              }
            }
          }
        }
      }
      expect(pulled.slice(0, 3)).toStrictEqual([])
    })

    await it('has a map that is small in the picture whole, and off the edges', async () => {
      const game = editor(0.1)
      game.camera.pos = vec(9000, 9000)
      keepMapInReach(game.scene, game.map, normalizeViewportInset(null))
      expect(seen(game)).toStrictEqual([32, 22])
      const view = { left: 0, top: 0, width: 90, height: 90 }
      expect(backIntoReach({ left: 200, top: -50, width: 10, height: 10 }, view)).toStrictEqual({ x: 140, y: -70 })
    })

    await it('does nothing in a run, nor before there is a window', async () => {
      const game = editor()
      game.camera.pos = vec(9000, 0)
      game.resolution.width = 0
      keepMapInReach(game.scene, game.map, normalizeViewportInset(null))
      expect(game.camera.pos.x).toBe(9000)
      game.resolution.width = 360
      SessionState.set(game.scene, new RuntimeModeComponent())
      keepMapInReach(game.scene, game.map, normalizeViewportInset(null))
      expect(game.camera.pos.x).toBe(9000)
    })

    if (typeof document === 'undefined') {
      await it.skip('needs a document for a whole engine')
      return
    }

    await it('is what a whole engine does before each frame, and its own size brings the map back', async () => {
      const game = editor(2)
      const { scene, map, camera } = game
      Object.assign(scene, { mapResource: { mapData: map } })
      const engine = new Engine(pretendedCanvas())
      try {
        Object.assign(engine, { activeMapScene: () => scene })
        engine.excalibur.screen.resolution = RESOLUTION
        camera.pos = vec(9000, 9000)
        engine.excalibur.emit('preupdate', { elapsed: 16 } as never)
        expect(seen(game)).toStrictEqual([120, 213])
        engine.resetZoom()
        expect(camera.zoom).toBe(1)
        expect(seen(game)).toStrictEqual([320, 224])
      } finally {
        engine.dispose()
      }
    })
  })
}
