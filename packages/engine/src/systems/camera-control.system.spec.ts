/**
 * The zoom of a run, driven the way excalibur drives it: the camera system,
 * then the camera with its strategy, once per frame. The arithmetic has its
 * own spec (`utils/play-camera.spec.ts`).
 */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, type Engine, EventEmitter, Scene, WheelDeltaMode } from 'excalibur'

import { PlayCameraComponent } from '../components/play-camera.component.ts'
import { CameraFocusComponent, PlayerSessionComponent } from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlayCameraStrategy } from '../runtime/play-camera.strategy.ts'
import { stepPlayCamera } from '../services/play-camera.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { EngineEventMap } from '../types/index.ts'
import { PLAY_ZOOM_MS } from '../utils/play-camera.ts'
import { SessionState } from '../utils/session-state.ts'
import { CameraControlSystem } from './camera-control.system.ts'

const TILE = 16
const FRAME = 16
const EDITOR_ZOOM = 1.3

interface RigOptions {
  mapId?: string
  /** Map size in tiles. */
  columns?: number
  rows?: number
  pixelRatio?: number
  /** Start the run (the default), or leave the scene in the editor. */
  playing?: boolean
  /** What a teleport brings along. */
  carried?: PlayCameraComponent
}

/** 800 x 480 logical pixels: at pixel ratio 1 a run rests on step 3. */
function makeRig({
  mapId = 'field',
  columns = 100,
  rows = 80,
  pixelRatio = 1,
  playing = true,
  carried,
}: RigOptions = {}) {
  const scene = new Scene()
  const pointer = new EventEmitter()
  const screen = { resolution: { width: 800, height: 480 }, pixelRatio, events: new EventEmitter() }
  const engine = {
    currentScene: scene,
    screen,
    input: { pointers: { primary: pointer } },
    get drawWidth() {
      return screen.resolution.width / scene.camera.zoom
    },
    get drawHeight() {
      return screen.resolution.height / scene.camera.zoom
    },
  }
  scene.engine = engine as unknown as Engine
  scene.camera.zoom = EDITOR_ZOOM

  const hero = new Actor({ x: 800, y: 640, width: TILE, height: TILE })
  const area = { width: columns * TILE, height: rows * TILE }
  scene.camera.addStrategy(
    new PlayCameraStrategy(hero, scene, { id: 'here', area, tile: { width: TILE, height: TILE } }),
  )
  if (carried) {
    applyRuntimeMode(scene, true)
    SessionState.set(scene, carried)
  }
  const reduced = { value: false }
  const mapData = { id: mapId, columns, rows, tileWidth: TILE, tileHeight: TILE }
  const system = new CameraControlSystem(
    new EventEmitter<EngineEventMap>(),
    { mapData } as unknown as MapResource,
    () => reduced.value,
  )
  system.onInitialize(scene.world, scene)
  if (playing && !carried) applyRuntimeMode(scene, true)

  const frame = (elapsedMs = FRAME) => {
    system.onUpdate(elapsedMs)
    scene.camera.runStrategies(scene.engine, elapsedMs)
  }
  /** Device pixels per game pixel on screen right now. */
  const scale = () => scene.camera.zoom * screen.pixelRatio
  /** One notch for 1, with the pointer in the middle or so far from it. */
  const wheel = (notches: number, x = 0, y = 0) => {
    const { width, height } = screen.resolution
    const at = { screenX: width / 2 + x, screenY: height / 2 + y }
    pointer.emit('wheel', { deltaY: notches * 3, deltaMode: WheelDeltaMode.Line, ...at })
  }
  const resize = (width: number, height: number) => {
    screen.resolution = { width, height }
    screen.events.emit('resize', {})
  }
  const play = () => SessionState.get(scene, PlayCameraComponent)
  frame()
  return { scene, screen, hero, size: area, reduced, frame, scale, wheel, resize, play }
}

type Rig = ReturnType<typeof makeRig>

/** Run frames until the transition is over; answers how long it took. */
function settle(rig: Rig): number {
  let ms = 0
  const moves = ({ wishK, group }: PlayCameraComponent) => wishK !== group.wish || group.zoomMs < PLAY_ZOOM_MS
  for (let play = rig.play(); play && moves(play) && ms < 5000; play = rig.play()) {
    rig.frame()
    ms += FRAME
  }
  return ms
}

/** What the view shows, in world pixels. */
function view(rig: Rig) {
  const { pos } = rig.scene.camera
  const halfWidth = rig.scene.engine.drawWidth / 2
  const halfHeight = rig.scene.engine.drawHeight / 2
  return { left: pos.x - halfWidth, right: pos.x + halfWidth, top: pos.y - halfHeight, bottom: pos.y + halfHeight }
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
const isWhole = (value: number) => near(value, Math.round(value))

export default async () => {
  await describe('the zoom of a run — where it rests', async () => {
    await it('is a whole step from the first frame on, whatever the editor was at', async () => {
      const rig = makeRig()
      expect(rig.scale()).toBe(3)
    })

    await it('ends every step on a whole one at 100, 125, 150 and 200 percent', async () => {
      for (const pixelRatio of [1, 1.25, 1.5, 2]) {
        const rig = makeRig({ pixelRatio })
        const rest = rig.play()?.restK ?? 0
        for (const [deltaY, away] of [
          [-1, 1],
          [1, 0],
          [1, -1],
          [-1, 0],
        ] as const) {
          rig.wheel(deltaY)
          expect(settle(rig) <= 250).toBe(true)
          expect(near(rig.scale(), rest + away)).toBe(true)
          expect(isWhole(view(rig).left * rig.scale())).toBe(true)
          expect(isWhole(view(rig).top * rig.scale())).toBe(true)
        }
      }
    })

    await it('keeps the view on whole device pixels under a hero who walks in fractions', async () => {
      const rig = makeRig()
      for (let i = 0; i < 20; i++) {
        rig.hero.pos.x += 1.37
        rig.frame()
        expect(isWhole(view(rig).left * 3)).toBe(true)
      }
    })

    await it('writes nothing at rest', async () => {
      const rig = makeRig()
      let writes = 0
      const zoom = rig.scene.camera.zoom
      Object.defineProperty(rig.scene.camera, 'zoom', { get: () => zoom, set: () => writes++ })
      const elapsedMs = rig.play()?.group.zoomMs
      for (let i = 0; i < 100; i++) rig.frame()
      expect(writes).toBe(0)
      expect(rig.play()?.group.zoomMs).toBe(elapsedMs)
    })
  })

  await describe('the zoom of a run — who set it', async () => {
    await it('says of every cut that it is another one, and of a step somebody asked for not', async () => {
      const rig = makeRig()
      const cuts = [rig.play()?.cut]
      rig.wheel(-1)
      settle(rig)
      expect(rig.play()?.cut).toBe(cuts[0])
      rig.resize(1600, 960)
      cuts.push(rig.play()?.cut)
      // Restart leaves the run and begins it within one tick.
      applyRuntimeMode(rig.scene, false)
      applyRuntimeMode(rig.scene, true)
      cuts.push(rig.play()?.cut)
      expect(new Set(cuts).size).toBe(3)
    })
  })

  await describe('the zoom of a run — a change of step', async () => {
    await it('is eased, in the direction asked for', async () => {
      const rig = makeRig()
      rig.wheel(-1)
      expect(rig.scale()).toBe(3)
      let last = 3
      for (let i = 0; i < 12; i++) {
        rig.frame()
        expect(rig.scale() > last && rig.scale() < 4).toBe(true)
        last = rig.scale()
      }
      rig.frame()
      expect(rig.scale()).toBe(4)
    })

    await it('starts again from the ratio on screen when it is interrupted, and lands whole', async () => {
      const rig = makeRig()
      rig.wheel(-1)
      rig.frame(60)
      const between = rig.scale()
      rig.wheel(1)
      expect(rig.scale()).toBe(between)
      rig.frame(1)
      expect(rig.scale() < between && rig.scale() > between - 0.05).toBe(true)
      settle(rig)
      expect(rig.scale()).toBe(3)
    })

    await it('goes one step either side of the resting one and no further', async () => {
      const rig = makeRig()
      for (let i = 0; i < 5; i++) rig.wheel(-1)
      settle(rig)
      expect(rig.scale()).toBe(4)
      for (let i = 0; i < 5; i++) rig.wheel(1)
      settle(rig)
      expect(rig.scale()).toBe(2)
    })

    await it('never goes past the whole map', async () => {
      const rig = makeRig({ columns: 16, rows: 10 })
      rig.wheel(1)
      expect(settle(rig)).toBe(0)
      expect(rig.scale()).toBe(3)
    })

    await it('goes back to the resting step on request, and ignores a sideways scroll', async () => {
      const rig = makeRig()
      rig.wheel(-1)
      settle(rig)
      rig.wheel(0)
      settle(rig)
      expect(rig.scale()).toBe(4)
      expect(stepPlayCamera(rig.scene, 0)).toBe(true)
      settle(rig)
      expect(rig.scale()).toBe(3)
    })

    await it('is a cut with reduced motion, also when that is switched on half way', async () => {
      const rig = makeRig()
      rig.reduced.value = true
      rig.wheel(-1)
      rig.frame()
      expect(rig.scale()).toBe(4)

      rig.reduced.value = false
      rig.wheel(1)
      rig.frame()
      expect(rig.scale() > 3).toBe(true)
      rig.reduced.value = true
      rig.frame()
      expect(rig.scale()).toBe(3)
    })

    await it('never shows the void on the way out, at any edge of the map', async () => {
      for (const [x, y] of [
        [0, 640],
        [1600, 640],
        [800, 0],
        [800, 1280],
        [0, 0],
        [1600, 1280],
      ] as const) {
        const rig = makeRig()
        rig.hero.pos.x = x
        rig.hero.pos.y = y
        rig.frame()
        rig.wheel(1)
        let frames = 0
        while (rig.scale() !== 2 && frames++ < 100) {
          rig.frame()
          const { left, right, top, bottom } = view(rig)
          expect(left > -1e-6 && top > -1e-6).toBe(true)
          expect(right < rig.size.width + 1e-6 && bottom < rig.size.height + 1e-6).toBe(true)
        }
        expect(rig.scale()).toBe(2)
      }
    })
  })

  await describe('the zoom of a run — cuts', async () => {
    await it('cuts to the new resting step on a resize, also in mid-transition, and keeps the wish', async () => {
      const rig = makeRig()
      rig.wheel(-1)
      rig.frame()
      rig.resize(1200, 800)
      expect(rig.scale()).toBe(6) // rests on 5, one step in
      expect(settle(rig)).toBe(0)
    })

    await it('cuts when the display scale changes', async () => {
      const rig = makeRig()
      rig.screen.pixelRatio = 2
      rig.screen.events.emit('pixelratio', {})
      expect(rig.scale()).toBe(6)
      expect(rig.scene.camera.zoom).toBe(3)
    })

    await it('cuts to the step of the next map and carries the wish there', async () => {
      const next = makeRig({ carried: new PlayCameraComponent(3, 4) })
      expect(next.scale()).toBe(4)

      const room = makeRig({ columns: 10, rows: 5, carried: new PlayCameraComponent(3, 2) })
      expect(room.scale()).toBe(5) // the whole room fits at 5: no step out of it
    })
  })

  await describe('the zoom of a run — the editor camera', async () => {
    /** What `rig` shows once the run is over, and a while later. */
    const stop = (rig: Rig) => {
      const seen = () => [rig.scene.camera.pos.x, rig.scene.camera.pos.y, rig.scene.camera.zoom]
      const last = seen()
      applyRuntimeMode(rig.scene, false)
      const first = seen()
      rig.hero.pos.x += 50
      for (let i = 0; i < 20; i++) rig.frame()
      return { last, first, later: seen() }
    }

    await it('is where the run had it, and nothing takes it along or back', async () => {
      const rig = makeRig()
      SessionState.set(rig.scene, new PlayerSessionComponent())
      Object.assign(SessionState.get(rig.scene, PlayerSessionComponent) ?? {}, { films: rig.hero })
      const { last, first, later } = stop(rig)
      expect(last).toStrictEqual([800, 640, 3])
      expect([first, later]).toStrictEqual([last, last])
      expect([rig.play(), SessionState.get(rig.scene, PlayerSessionComponent)?.films]).toStrictEqual([null, null])
    })

    await it('stands still between two steps when the run stops there', async () => {
      const rig = makeRig()
      rig.wheel(-1)
      rig.frame()
      const { last, first, later } = stop(rig)
      expect(last[2] > 3 && last[2] < 4).toBe(true)
      expect([first, later]).toStrictEqual([last, last])
    })

    await it('stays where a scene led it, and forgets the scene', async () => {
      const rig = makeRig()
      SessionState.set(rig.scene, new CameraFocusComponent('here', 20, 20))
      rig.frame()
      const { last, first, later } = stop(rig)
      expect(last).toStrictEqual([20.5 * TILE, 20.5 * TILE, 3])
      expect([first, later]).toStrictEqual([last, last])
      expect(SessionState.get(rig.scene, CameraFocusComponent)).toBeNull()
      expect(rig.scene.camera.strategies).toHaveLength(0)
    })

    await it('keeps a room smaller than the window in the middle', async () => {
      const { last, first } = stop(makeRig({ columns: 10, rows: 5 }))
      expect(last).toStrictEqual([80, 40, 5])
      expect(first).toStrictEqual(last)
    })

    await it('gives the next run the step the player chose, unless somebody zoomed the map since', async () => {
      const rig = makeRig()
      rig.wheel(-1)
      settle(rig)
      applyRuntimeMode(rig.scene, false)
      applyRuntimeMode(rig.scene, true)
      expect(rig.scale()).toBe(4)
      expect(rig.play()?.restK).toBe(3)
      applyRuntimeMode(rig.scene, false)
      rig.wheel(1)
      rig.wheel(1)
      expect(rig.scale()).toBe(2)
      applyRuntimeMode(rig.scene, true)
      expect(rig.scale()).toBe(3)
    })

    await it('goes by the steps of World outside a run, and is not cut by a resize', async () => {
      const rig = makeRig({ playing: false })
      rig.wheel(-1)
      expect(rig.scene.camera.zoom).toBe(2)
      rig.resize(1200, 800)
      expect(rig.scene.camera.zoom).toBe(2)
      expect(stepPlayCamera(rig.scene, 1)).toBe(false)
    })

    await it('keeps what lies under the pointer there outside a run', async () => {
      const rig = makeRig({ playing: false })
      const { camera } = rig.scene
      const under = () => [camera.pos.x + 200 / camera.zoom, camera.pos.y - 90 / camera.zoom].map(Math.round)
      const before = under()
      for (const notches of [-1, -1, 1, 1, 1]) {
        rig.wheel(notches, 200, -90)
        expect(under()).toStrictEqual(before)
      }
      expect(camera.zoom < 1).toBe(true)
    })
  })
}
