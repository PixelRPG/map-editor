/**
 * A run in a fixed picture: what the camera shows in it, what covers the rest,
 * where the text goes and what a tap hits, driven frame by frame.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  Actor,
  type Engine,
  EventEmitter,
  type ExcaliburGraphicsContext,
  Scene,
  type ScreenElement,
  vec,
  type Vector,
} from 'excalibur'

import { CameraFocusComponent } from '../components/camera-focus.component.ts'
import { AskStateComponent } from '../components/ask-state.component.ts'
import { DialogueStateComponent } from '../components/dialogue-state.component.ts'
import { PlayCameraComponent } from '../components/play-camera.component.ts'
import { TouchControlsComponent } from '../components/touch-controls.component.ts'
import type { HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { PlayCameraStrategy } from '../runtime/play-camera.strategy.ts'
import { MenuIntentComponent } from '../components/menu-intent.component.ts'
import { optionsOpen } from '../services/ask-state.ts'
import { setCoveredAreas } from '../services/covered-areas.ts'
import { setPictureSize } from '../services/game-picture.ts'
import { setHudSlot } from '../services/hud-slot.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { stepPlayCamera, worldUnder } from '../services/play-camera.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { noteTouch, pauseButtonRect } from '../services/scene-touch.ts'
import { sceneSkin, setUiSkin } from '../services/scene-skin.ts'
import { deviceSurface, scenePicture } from '../services/scene-ui.ts'
import { overlaps, type UiRect } from '../services/ui-anchor.ts'
import { getUiInset, setUiInset } from '../services/ui-inset.ts'
import { UI_RESOLUTIONS } from '../services/ui-screen.ts'
import { resolveUiSkin } from '../services/ui-skin.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { AskSystem } from './ask.system.ts'
import { CameraControlSystem } from './camera-control.system.ts'
import { DialogueSystem } from './dialogue.system.ts'
import { HudSystem } from './hud.system.ts'
import { PICTURE_BORDER_Z, PictureBorderSystem } from './picture-border.system.ts'

const TILE = 16
const HEARTS: HudSlotSpec = { id: 'hearts', kind: 'pips', icon: 'heart', anchor: 'top-left', order: 0 }
const PURSE: HudSlotSpec = { id: 'gold', kind: 'counter', icon: 'coin', anchor: 'top-right', order: 0 }
const DOM_AVAILABLE = typeof document !== 'undefined'

interface RigOptions {
  width?: number
  height?: number
  pixelRatio?: number
  columns?: number
  rows?: number
  size?: keyof typeof UI_RESOLUTIONS | null
}

/** A landscape window of 1000 x 500, so the preset stands at scale 2 with 180 px at each side and 70 above and below. */
function makeRig({
  width = 1000,
  height = 500,
  pixelRatio = 1,
  columns = 100,
  rows = 80,
  size = '320x180',
}: RigOptions = {}) {
  const scene = new Scene()
  const pointer = new EventEmitter()
  const screen = {
    resolution: { width, height },
    pixelRatio,
    events: new EventEmitter(),
    contentAreaOffset: { x: 0, y: 0 },
    worldToScreenCoordinates: (at: Vector) => at,
    screenToWorldCoordinates: (at: { x: number; y: number }) =>
      vec(
        scene.camera.pos.x + (at.x - screen.resolution.width / 2) / scene.camera.zoom,
        scene.camera.pos.y + (at.y - screen.resolution.height / 2) / scene.camera.zoom,
      ),
  }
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
  } as unknown as Engine
  scene.engine = engine
  scene.camera.zoom = 1.3
  const choose = (id: keyof typeof UI_RESOLUTIONS | null) => setPictureSize(engine, id && UI_RESOLUTIONS[id])
  choose(size)

  const hero = new Actor({ x: 800, y: 640, width: TILE, height: TILE })
  const map = { width: columns * TILE, height: rows * TILE }
  scene.camera.addStrategy(
    new PlayCameraStrategy(hero, scene, { id: 'here', area: map, tile: { width: TILE, height: TILE } }),
  )
  const events = new EventEmitter<EngineEventMap>()
  const mapData = { columns, rows, tileWidth: TILE, tileHeight: TILE }
  const systems = [
    new CameraControlSystem(events, { mapData } as unknown as MapResource),
    new PictureBorderSystem(),
    new DialogueSystem(events, () => true),
    new AskSystem(events),
    new HudSystem([HEARTS, PURSE]),
  ]
  for (const system of systems) system.onInitialize(scene.world, scene)
  applyRuntimeMode(scene, true)

  const frame = (elapsedMs = 16) => {
    for (const system of systems) system.onUpdate(elapsedMs)
    scene.camera.runStrategies(engine, elapsedMs)
  }
  const element = (name: string) =>
    scene.world.entityManager.entities.find((e) => e.name === name && e.isActive) as ScreenElement | undefined
  frame()
  return { scene, engine, screen, hero, map, events, pointer, choose, frame, element }
}

type Rig = ReturnType<typeof makeRig>

/** What stands at the picture's edges, in world pixels, and whether the edges lie on whole game pixels. */
function seen({ scene, screen }: Rig) {
  const picture = scenePicture(scene)
  if (!picture) throw new Error('no picture')
  const at = (x: number, y: number) =>
    screen.screenToWorldCoordinates({ x: x / screen.pixelRatio, y: y / screen.pixelRatio })
  const from = at(picture.x, picture.y)
  const to = at(picture.x + picture.width, picture.y + picture.height)
  const round = (value: number) => Math.round(value * 1e6) / 1e6
  return { left: round(from.x), top: round(from.y), right: round(to.x), bottom: round(to.y) }
}

/** The bars the border draws, as [x, y, width, height] and colour. */
function bars(rig: Rig) {
  const drawn: { rect: number[]; colour: string }[] = []
  const graphic = rig.element('picture-border')?.graphics.current as unknown as
    | { colour: { toHex(): string }; _drawImage(ctx: ExcaliburGraphicsContext): void }
    | undefined
  const add = (...rect: number[]) => drawn.push({ rect, colour: graphic?.colour.toHex() ?? '' })
  const ctx = {
    drawImage: (_pixel: unknown, _sx: number, _sy: number, _sw: number, _sh: number, ...rect: number[]) => add(...rect),
    drawRectangle: (pos: { x: number; y: number }, width: number, height: number) => add(pos.x, pos.y, width, height),
  }
  graphic?._drawImage(ctx as unknown as ExcaliburGraphicsContext)
  return drawn
}

/** Every UI element on screen, in device pixels. */
function uiRects(rig: Rig) {
  return rig.scene.world.entityManager.entities
    .filter((e) => /^(hud-|dialogue-box|ask-rows)/.test(e.name) && e.isActive)
    .map((e) => {
      const { pos, graphics } = e as ScreenElement
      const { width, height } = graphics.localBounds
      const r = rig.screen.pixelRatio
      return { name: e.name, x: pos.x * r, y: pos.y * r, width: width * r, height: height * r }
    })
}

function expectInside(rig: Rig, names: string[]) {
  const picture = scenePicture(rig.scene)
  const rects = uiRects(rig)
  expect(rects.map(({ name }) => name).sort()).toStrictEqual(names)
  for (const rect of rects) {
    expect(rect.x >= (picture?.x ?? 0) - 1e-6).toBe(true)
    expect(rect.y >= (picture?.y ?? 0) - 1e-6).toBe(true)
    expect(rect.x + rect.width <= (picture ? picture.x + picture.width : 1000) + 1e-6).toBe(true)
    expect(rect.y + rect.height <= (picture ? picture.y + picture.height : 500) + 1e-6).toBe(true)
  }
}

export default async () => {
  await loadPixelFont()

  await describe('a fixed picture: the camera', async () => {
    await it('shows the chosen number of game pixels around the hero, on every screen', async () => {
      for (const [id, size] of Object.entries(UI_RESOLUTIONS)) {
        for (const screen of [
          { width: 640, height: 360 },
          { width: 400, height: 700 },
          { width: 1920, height: 1080 },
        ]) {
          for (const pixelRatio of [1, 1.25, 2, 3]) {
            const rig = makeRig({ ...screen, pixelRatio, size: id as keyof typeof UI_RESOLUTIONS })
            const view = seen(rig)
            expect([view.right - view.left, view.bottom - view.top]).toStrictEqual([size.width, size.height])
            expect(Math.abs((view.left + view.right) / 2 - rig.hero.pos.x) <= 1).toBe(true)
            expect(Math.abs((view.top + view.bottom) / 2 - rig.hero.pos.y) <= 1).toBe(true)
          }
        }
      }
    })

    await it('stops the picture, not the screen, at the edge of the map', async () => {
      const rig = makeRig()
      rig.hero.pos = vec(4, 4)
      rig.frame()
      expect(seen(rig)).toStrictEqual({ left: 0, top: 0, right: 320, bottom: 180 })
      rig.hero.pos = vec(1596, 1276)
      rig.frame()
      expect(seen(rig)).toStrictEqual({ left: 1280, top: 1100, right: 1600, bottom: 1280 })
    })

    await it('centres a map smaller than the picture', async () => {
      const view = seen(makeRig({ columns: 10, rows: 5, width: 400, height: 700 }))
      expect(view).toStrictEqual({ left: -80, top: -50, right: 240, bottom: 130 })
    })

    await it('gives the wheel and the pinch nothing to do', async () => {
      const rig = makeRig()
      const before = seen(rig)
      rig.pointer.emit('wheel', { deltaY: -1 })
      expect(stepPlayCamera(rig.scene, 1)).toBe(true)
      expect(stepPlayCamera(rig.scene, -1)).toBe(true)
      rig.frame()
      expect(rig.scene.camera.zoom).toBe(2)
      expect(seen(rig)).toStrictEqual(before)
    })

    await it('looks where a scene points it, eased from where the picture was', async () => {
      const rig = makeRig({ width: 400, height: 700 })
      const start = seen(rig)
      SessionState.set(rig.scene, new CameraFocusComponent('here', 70, 40, 400))
      rig.frame()
      expect(seen(rig)).toStrictEqual(start)
      for (let i = 0; i < 4; i++) rig.frame(100)
      const view = seen(rig)
      expect([(view.left + view.right) / 2, (view.top + view.bottom) / 2]).toStrictEqual([70.5 * TILE, 40.5 * TILE])
    })

    await it('leaves the editor its zoom, without the border', async () => {
      const rig = makeRig()
      applyRuntimeMode(rig.scene, false)
      rig.frame()
      expect(rig.scene.camera.zoom).toBe(2)
      expect(rig.element('picture-border')).toBeUndefined()
    })
  })

  await describe('a fixed picture: the border', async () => {
    await it('covers everything but the picture, in the shadow colour, above the world and below the HUD', async () => {
      const rig = makeRig()
      const shadow = resolveUiSkin(undefined).palette.shadow
      const drawn = bars(rig)
      expect(drawn.map(({ rect }) => rect)).toStrictEqual([
        [0, 0, 1000, 70],
        [0, 430, 1000, 70],
        [0, 70, 180, 360],
        [820, 70, 180, 360],
      ])
      expect(drawn.every(({ colour }) => colour.toLowerCase().startsWith(shadow))).toBe(true)
      expect(rig.element('picture-border')?.z).toBe(PICTURE_BORDER_Z)
      expect(PICTURE_BORDER_Z).toBeLessThan(999)
    })

    await it('is built once, and again for another skin or another surface', async () => {
      const rig = makeRig()
      const first = rig.element('picture-border')
      for (let i = 0; i < 10; i++) rig.frame()
      expect(rig.element('picture-border')).toBe(first)
      await setUiSkin(rig.engine, resolveUiSkin({ base: 'night' }), (path) => path)
      rig.frame()
      expect(bars(rig)[0].colour.toLowerCase().startsWith(sceneSkin(rig.scene).skin.palette.shadow)).toBe(true)
      rig.screen.resolution = { width: 400, height: 700 }
      rig.screen.events.emit('resize', {})
      rig.frame()
      expect(bars(rig).map(({ rect }) => rect)).toStrictEqual([
        [0, 180, 400, 520],
        [0, 0, 40, 180],
        [360, 0, 40, 180],
      ])
    })

    await it('is not there without a fixed picture', async () => {
      const rig = makeRig({ size: null })
      expect(rig.element('picture-border')).toBeUndefined()
      expect(getUiInset(rig.engine).left).toBe(0)
    })
  })

  await describe('a fixed picture: below what the host draws over', async () => {
    await it('takes world, border and text down with it, and up again', async () => {
      const rig = makeRig({ width: 360, height: 640 })
      const before = seen(rig)
      setCoveredAreas(rig.engine, [{ x: 164, y: 12, width: 184, height: 58 }])
      rig.frame()
      expect(scenePicture(rig.scene)?.y).toBe(78)
      expect(seen(rig)).toStrictEqual(before)
      expect(bars(rig).map(({ rect }) => rect)[0]).toStrictEqual([0, 0, 360, 78])
      expect(getUiInset(rig.engine).top).toBe(78)
      setCoveredAreas(rig.engine, [])
      rig.frame()
      expect(scenePicture(rig.scene)?.y).toBe(0)
    })
  })

  await describe('a fixed picture: at rest', async () => {
    await it('hands out the same picture and moves nothing', async () => {
      const rig = makeRig()
      const [picture, inset] = [scenePicture(rig.scene), getUiInset(rig.engine)]
      const { x, y } = rig.scene.camera.pos
      for (let i = 0; i < 10; i++) rig.frame()
      expect(scenePicture(rig.scene)).toBe(picture)
      expect(getUiInset(rig.engine)).toBe(inset)
      expect([rig.scene.camera.pos.x, rig.scene.camera.pos.y]).toStrictEqual([x, y])
    })
  })

  await describe('a fixed picture: the pointer', async () => {
    await it('hits the tile that is drawn there, and nothing on the border', async () => {
      const rig = makeRig({ width: 400, height: 700, pixelRatio: 2 })
      const { left, top } = seen(rig)
      const picture = scenePicture(rig.scene)
      if (!picture) return
      const css = (gameX: number, gameY: number) =>
        vec((picture.x + gameX * picture.k) / 2, (picture.y + gameY * picture.k) / 2)
      const hit = worldUnder(rig.scene, css(35, 20))
      expect([hit?.x, hit?.y].map((v) => Math.round((v ?? 0) * 1e6) / 1e6)).toStrictEqual([left + 35, top + 20])
      expect(worldUnder(rig.scene, css(-1, 20))).toBe(null)
      expect(worldUnder(rig.scene, css(320, 20))).toBe(null)
      expect(worldUnder(rig.scene, css(35, 180))).toBe(null)
      // The editor has the whole surface.
      applyRuntimeMode(rig.scene, false)
      expect(worldUnder(rig.scene, css(35, 300))).not.toBe(null)
    })
  })

  await describe('a fixed picture: another choice during a run', async () => {
    await it('cuts there and back, and forgets the step the player had taken', async () => {
      const rig = makeRig({ size: null })
      const rest = rig.scene.camera.zoom
      stepPlayCamera(rig.scene, 1)
      rig.frame()
      rig.choose('240x160')
      rig.frame()
      expect(rig.scene.camera.zoom).toBe(3)
      expect(bars(rig)).toHaveLength(4)
      expect(seen(rig).right - seen(rig).left).toBe(240)
      rig.choose('320x240')
      rig.frame()
      expect(rig.scene.camera.zoom).toBe(2)
      rig.choose(null)
      rig.frame()
      expect(rig.scene.camera.zoom).toBe(rest)
      expect(SessionState.get(rig.scene, PlayCameraComponent)?.picture).toBe(null)
      expect(rig.element('picture-border')).toBeUndefined()
      expect([rig.scene.camera.pos.x, rig.scene.camera.pos.y]).toStrictEqual([800, 640])
    })

    await it('moves the picture off what the host covers, without a resize', async () => {
      const rig = makeRig({ width: 400, height: 700 })
      setUiInset(rig.engine, { top: 50 })
      rig.frame()
      expect(scenePicture(rig.scene)?.y).toBe(50)
      expect(bars(rig)[0].rect).toStrictEqual([0, 0, 400, 50])
      expect(deviceSurface(rig.scene)?.inset.top).toBe(50)
    })
  })

  // Drawing needs a canvas; the Node leg has none.
  if (!DOM_AVAILABLE || !document.createElement('canvas').getContext('2d')) return

  await describe('a fixed picture: what is written on it', async () => {
    await it('stays inside through every change of the picture', async () => {
      const rig = makeRig({ size: null })
      setHudSlot(rig.scene, 'hearts', { filled: 12, total: 20 })
      rig.events.emit(EngineEvent.ASK_REQUESTED, {
        prompt: 'Shall we go?',
        options: ['Yes', 'No', 'Later', 'Never'].map((label) => ({ id: label, label })),
      } as never)
      const all = ['ask-rows', 'dialogue-box', 'hud-hearts']
      for (const id of [null, '240x160', '384x216', null, '320x180', '320x240'] as const) {
        rig.choose(id)
        rig.frame()
        rig.frame()
        expectInside(rig, all)
      }
    })

    await it('keeps the answers off the pause button, also when it grows for a finger', async () => {
      const rig = makeRig({ width: 480, height: 320, size: '240x160' })
      Object.assign(rig.engine.input.pointers, { on: () => ({ close() {} }) })
      SessionState.set(rig.scene, new TouchControlsComponent(['attack', 'action']))
      rig.events.emit(EngineEvent.ASK_REQUESTED, {
        prompt: 'Wohin?',
        options: ['Zum Schmied', 'In den Wald', 'Nach Hause', 'Mehr…'].map((label) => ({ id: label, label })),
      } as never)
      const answers = () => {
        rig.frame()
        rig.frame()
        const rows = uiRects(rig).find(({ name }) => name === 'ask-rows')
        const pause = pauseButtonRect(rig.scene)
        if (!rows || !pause) throw new Error('no answers or no button')
        expect(overlaps(rows, pause)).toBe(false)
        return rows.width
      }
      const forMouse = answers()
      noteTouch(rig.engine)
      expect(answers() < forMouse).toBe(true)
    })

    await it('keeps four long answers off the coin counter and the hearts of a low picture', async () => {
      const rig = makeRig({ width: 320, height: 180 })
      setHudSlot(rig.scene, 'hearts', { filled: 6, total: 6 })
      setHudSlot(rig.scene, 'gold', 120)
      const label = 'I would like to hear the whole story about the old mill again, please'
      rig.events.emit(EngineEvent.ASK_REQUESTED, {
        prompt: 'What now?',
        options: ['a', 'b', 'c', 'd'].map((id) => ({ id, label })),
      } as never)
      for (let i = 0; i < 3; i++) rig.frame()
      const drawn = uiRects(rig)
      const rows = drawn.find(({ name }) => name === 'ask-rows')
      const slots = drawn.filter(({ name }) => name === 'hud-gold' || name === 'hud-hearts')
      if (!rows || slots.length !== 2) throw new Error('no answers or no slots')
      expect(slots.filter((slot) => overlaps(rows, slot))).toStrictEqual([])
    })

    await it('keeps the answers off what the host draws over the picture, also when that comes later', async () => {
      const rig = makeRig({ width: 480, height: 320, size: '240x160' })
      const options = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: `${id}: ${'and on '.repeat(8)}end` }))
      rig.events.emit(EngineEvent.ASK_REQUESTED, { prompt: 'Where to?', options } as never)
      rig.frame()
      const rows = () => uiRects(rig).find(({ name }) => name === 'ask-rows') as UiRect
      const { x, y, width } = rows()
      const toolbar = { x: x + width - 60, y, width: 60, height: 40 }
      setCoveredAreas(rig.engine, [toolbar])
      rig.frame()
      expect(overlaps(rows(), toolbar)).toBe(false)
    })

    await it('gives the answer the highlight moves to its lines, in the same frame', async () => {
      const rig = makeRig({ width: 320, height: 180 })
      const options = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: `${id}: ${'and on '.repeat(14)}end` }))
      rig.events.emit(EngineEvent.ASK_REQUESTED, { prompt: '?', options } as never)
      const input = new MenuIntentComponent()
      SessionState.set(rig.scene, input)
      for (let i = 0; i < 3; i++) rig.frame()
      const heights = () => {
        const graphic = rig.element('ask-rows')?.graphics.current as unknown as {
          state: { rows: { idle: { height: number } }[] }
        }
        return graphic.state.rows.map((row) => row.idle.height)
      }
      const [first, second] = heights()
      expect(first > second).toBe(true)
      // The prompt is read to its end before the rows take input.
      const box = SessionState.get(rig.scene, DialogueStateComponent) as DialogueStateComponent
      for (let i = 0; i < 200 && !optionsOpen(box); i++) rig.frame()
      rig.frame()
      input.menuY = 1
      rig.frame()
      const after = heights()
      expect(after[1] > after[0]).toBe(true)
    })

    await it('picks no answer with the tap that finishes the question', async () => {
      const ask = (tapAt?: { x: number; y: number }) => {
        const rig = makeRig()
        SessionState.set(rig.scene, new MenuIntentComponent())
        const answers: string[] = []
        rig.events.on(EngineEvent.ASK_ANSWERED, ({ optionId }) => void answers.push(optionId))
        const options = ['yes', 'no'].map((id) => ({ id, label: { en: id } }))
        rig.events.emit(EngineEvent.ASK_REQUESTED, { prompt: 'Will you help?', options } as never)
        if (tapAt) rig.events.emit(EngineEvent.POINTER_TAP, { screenPos: tapAt } as never)
        rig.frame()
        rig.frame()
        const { x, y } = rig.element('ask-rows')?.pos ?? { x: 0, y: 0 }
        const tap = () => {
          rig.events.emit(EngineEvent.POINTER_TAP, { screenPos: { x: x + 9, y: y + 9 } } as never)
          rig.frame()
        }
        return { answers, tap, row: { x: x + 9, y: y + 9 } }
      }
      const { row } = ask()
      const { answers, tap } = ask(row)
      expect(answers).toStrictEqual([])
      tap()
      expect(answers).toStrictEqual(['yes'])
    })

    await it('takes a long answer with the second press, by keys and by finger', async () => {
      for (const byFinger of [false, true]) {
        const rig = makeRig({ width: 240, height: 160 })
        const options = ['a', 'b', 'c', 'd'].map((id) => ({ id, label: `${id}: ${'and on '.repeat(24)}end` }))
        const answers: string[] = []
        rig.events.on(EngineEvent.ASK_ANSWERED, ({ optionId }) => void answers.push(optionId))
        rig.events.emit(EngineEvent.ASK_REQUESTED, { prompt: '?', options } as never)
        const input = new MenuIntentComponent()
        SessionState.set(rig.scene, input)
        const box = SessionState.get(rig.scene, DialogueStateComponent) as DialogueStateComponent
        for (let i = 0; i < 200 && !optionsOpen(box); i++) rig.frame()
        rig.frame()
        const state = () => SessionState.get(rig.scene, AskStateComponent)
        const press = () => {
          if (byFinger) {
            const rows = rig.element('ask-rows')?.pos ?? { x: 0, y: 0 }
            rig.events.emit(EngineEvent.POINTER_TAP, { screenPos: { x: rows.x + 9, y: rows.y + 9 } } as never)
          } else input.confirmHeld = true
          rig.frame()
          input.confirmHeld = false
          rig.frame()
        }
        expect(rig.element('dialogue-box')?.graphics.isVisible).toBe(true)
        press()
        // The question would be a strip under the rows.
        expect(rig.element('dialogue-box')?.graphics.isVisible).toBe(false)
        expect([answers, state()?.read, state()?.highlight]).toStrictEqual([[], 0, 0])
        press()
        expect(answers).toStrictEqual(['a'])
      }
    })

    await it('wraps an open text to the new box and stays at the word the reader is at', async () => {
      const rig = makeRig({ size: null })
      const words = Array.from({ length: 120 }, (_, i) => `w${i}`)
      rig.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: words.join(' ') })
      const state = () => SessionState.get(rig.scene, DialogueStateComponent) as DialogueStateComponent
      state().page = 1
      const first = state().pages[1][0].split(' ')[0]
      rig.choose('240x160')
      rig.frame()
      expect(state().pages[state().page].join(' ').split(' ')).toContain(first)
      expect(state().pages.flat().join(' ').split(/\s+/)).toStrictEqual(words)
      expect(rig.element('dialogue-box')).toBeDefined()
    })
  })
}
