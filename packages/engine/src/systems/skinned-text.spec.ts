/** The open text box, question, Skip control and captions follow the skin, and draw nothing anew otherwise. */
import { describe, expect, it } from '@gjsify/unit'
import { type Engine, Entity, EventEmitter, Scene, type ScreenElement, type Vector } from 'excalibur'

import { ActionRunComponent } from '../components/index.ts'
import type { AskFrame } from '../services/ask-graphic.ts'
import type { DialogueFrame } from '../services/dialogue-graphic.ts'
import { loadPixelFont } from '../services/pixel-font.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { setUiSkin } from '../services/scene-skin.ts'
import { SKIP_OFFER_DELAY_MS } from '../services/skip-offer.ts'
import { SoundCueView } from '../services/sound-cue-view.ts'
import { resolveUiSkin } from '../services/ui-skin.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { AskSystem } from './ask.system.ts'
import { DialogueSystem } from './dialogue.system.ts'
import { SkipControlSystem } from './skip-control.system.ts'

/** A whole sheet in one flat colour. */
const OWN_PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAJAAAAAoCAMAAAAmAYOSAAAAA1BMVEUzZpk7I4HSAAAAHElEQVRYw+3BMQEAAADCoPVPbQwfoAAAAAAA4GcWqAAB2Z3vbgAAAABJRU5ErkJggg=='

function game() {
  const scene = new Scene()
  scene.engine = {
    screen: {
      resolution: { width: 360, height: 720 },
      pixelRatio: 1,
      contentAreaOffset: { x: 0, y: 0 },
      worldToScreenCoordinates: (at: Vector) => at,
    },
  } as unknown as Engine
  const events = new EventEmitter<EngineEventMap>()
  const systems = [new DialogueSystem(events, () => true), new AskSystem(events), new SkipControlSystem(events)]
  for (const system of systems) {
    scene.world.add(system)
    system.onInitialize(scene.world, scene)
  }
  applyRuntimeMode(scene, true)
  const state = <T>(name: string): T => {
    const element = scene.world.entityManager.entities.find((e) => e.name === name && e.isActive) as ScreenElement
    return (element.graphics.current as unknown as { state: T }).state
  }
  return {
    scene,
    events,
    tick: () => {
      for (const system of systems) system.onUpdate(100)
    },
    box: () => state<DialogueFrame>('dialogue-box'),
    rows: () => state<AskFrame>('ask-rows').rows,
    skip: () => state<AskFrame>('skip-control').rows[0].idle,
    cue: () => state<{ rows: { canvas: HTMLCanvasElement }[] }>('sound-cue').rows[0].canvas,
  }
}

const PAGES = Array.from({ length: 60 }, () => 'word').join(' ')

export default async () => {
  await loadPixelFont()
  // Node has no canvas: the pictures are checked in the GJS run.
  if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d')) return

  await describe('text on screen while the skin changes', async () => {
    await it('draws the text box once, and again when the skin changes', async () => {
      const g = game()
      g.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello', speaker: 'Mia' })
      g.tick()
      const { frame, text } = g.box()
      g.tick()
      expect(g.box().frame).toBe(frame)
      expect(g.box().text).toBe(text)
      await setUiSkin(g.scene.engine, resolveUiSkin({ base: 'paper' }), (path) => path)
      g.tick()
      expect(g.box().frame === frame).toBe(false)
      expect(g.box().text === text).toBe(false)
    })

    await it("draws the text box again when the project's own picture has loaded", async () => {
      const g = game()
      const image = { id: 'sheet', path: 'ui/sheet.png', type: 'image' as const }
      const loading = setUiSkin(g.scene.engine, resolveUiSkin({ base: 'night', image }), () => OWN_PICTURE)
      g.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: 'Hello' })
      g.tick()
      const { frame } = g.box()
      await loading
      g.tick()
      const now = g.box().frame as HTMLCanvasElement
      const ctx = now.getContext('2d') as CanvasRenderingContext2D
      expect(now === frame).toBe(false)
      expect([...ctx.getImageData(now.width / 2, now.height / 2, 1, 1).data]).toStrictEqual([0x33, 0x66, 0x99, 255])
    })

    await it('does the same for the rows of a question', async () => {
      const g = game()
      const options = [
        { id: 'a', label: 'Yes' },
        { id: 'b', label: 'No' },
      ]
      g.events.emit(EngineEvent.ASK_REQUESTED, { prompt: 'Sure?', options } as never)
      g.tick()
      const before = g.rows().map((row) => row.idle)
      g.tick()
      expect(g.rows().every((row, i) => row.idle === before[i])).toBe(true)
      await setUiSkin(g.scene.engine, resolveUiSkin({ base: 'wood' }), (path) => path)
      g.tick()
      expect(g.rows().some((row, i) => row.idle === before[i])).toBe(false)
    })

    await it('does the same for the Skip control', async () => {
      const g = game()
      const run = new ActionRunComponent([], true, 'action-button', 'me')
      Object.assign(run, { elapsedMs: SKIP_OFFER_DELAY_MS, worthSkipping: true })
      g.scene.world.add(new Entity([run]))
      g.tick()
      const before = g.skip()
      g.tick()
      expect(g.skip()).toBe(before)
      await setUiSkin(g.scene.engine, resolveUiSkin({ base: 'wood' }), (path) => path)
      g.tick()
      expect(g.skip() === before).toBe(false)
    })

    await it('does the same for the captions', async () => {
      const g = game()
      const view = new SoundCueView(g.scene)
      const items = [{ id: 'step', text: 'Step', age: 0 }]
      view.show(items, true)
      const before = g.cue()
      view.show(items, true)
      expect(g.cue()).toBe(before)
      await setUiSkin(g.scene.engine, resolveUiSkin({ base: 'wood' }), (path) => path)
      view.show(items, true)
      expect(g.cue() === before).toBe(false)
    })
  })

  await describe('the arrow under the text', async () => {
    await it('is there while another page waits, and not on the last one', async () => {
      const g = game()
      g.events.emit(EngineEvent.SHOW_TEXT_REQUESTED, { text: PAGES })
      g.tick()
      expect(g.box().more === null).toBe(false)
      expect(g.box().moreShown).toBe(true)
      for (let i = 0; i < 10 && g.box().moreShown; i++) {
        g.events.emit(EngineEvent.POINTER_TAP, { screenPos: { x: 1, y: 1 } })
        g.tick()
      }
      expect(g.box().moreShown).toBe(false)
    })
  })
}
