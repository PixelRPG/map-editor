/** What an `Engine` does when its graphics context goes and comes back. The pictures themselves need a browser. */

import { describe, expect, it } from '@gjsify/unit'
import { ExcaliburGraphicsContextWebGL } from 'excalibur'
import { Engine } from '../engine.ts'
import { context2d } from '../services/canvas-2d.ts'
import { EngineEvent } from '../types/engine-events.ts'
import { pretendedCanvas } from '../utils/pretended-gl.fixture.ts'

const DOM_AVAILABLE = typeof document !== 'undefined'

function drawnEngine() {
  const canvas = pretendedCanvas()
  const engine = new Engine(canvas)
  const context = engine.excalibur.graphicsContext
  if (!(context instanceof ExcaliburGraphicsContextWebGL)) throw new Error('not drawn with WebGL')
  const heard: string[] = []
  for (const event of [EngineEvent.GRAPHICS_LOST, EngineEvent.GRAPHICS_RESTORED] as const) {
    engine.events.on(event, () => heard.push(event))
  }
  const tell = (type: string): Event => {
    const event = new Event(type, { cancelable: true })
    canvas.dispatchEvent(event)
    return event
  }
  return { engine, context, heard, tell }
}

export default async () => {
  await describe('GraphicsRecoveryPlugin', async () => {
    await it('asks the browser for the context back and tells the host', async () => {
      if (!DOM_AVAILABLE) return
      const { heard, tell } = drawnEngine()
      expect(tell('webglcontextlost').defaultPrevented).toBe(true)
      expect(heard).toStrictEqual([EngineEvent.GRAPHICS_LOST])
      expect(document.getElementById('ex-webgl-graphics-context-lost') ?? null).toBe(null)
    })

    await it('uploads every picture again, each time', async () => {
      if (!DOM_AVAILABLE) return
      const { context, heard, tell } = drawnEngine()
      const picture = document.createElement('canvas') as unknown as HTMLImageElement
      const uploads = new Set([context.textureLoader.load(picture)])
      expect(uploads.has(context.textureLoader.load(picture))).toBe(true)
      for (let time = 0; time < 3; time++) {
        tell('webglcontextlost')
        tell('webglcontextrestored')
        uploads.add(context.textureLoader.load(picture))
      }
      expect(uploads.size).toBe(4)
      expect(heard.filter((event) => event === EngineEvent.GRAPHICS_RESTORED).length).toBe(3)
    })

    await it('keeps what is uploaded in ordinary memory, where a graphics crash does not reach it', async () => {
      const asked: unknown[] = []
      context2d({ getContext: (...args: unknown[]) => void asked.push(args) } as unknown as HTMLCanvasElement)
      expect(asked).toStrictEqual([['2d', { willReadFrequently: true }]])
    })

    await it('draws in the resolution of the screen again', async () => {
      if (!DOM_AVAILABLE) return
      const { engine, context, tell } = drawnEngine()
      const { resolution } = engine.excalibur.screen
      const asked: unknown[] = []
      const update = context.updateViewport.bind(context)
      context.updateViewport = (size) => {
        asked.push(size)
        update(size)
      }
      tell('webglcontextlost')
      tell('webglcontextrestored')
      expect(asked).toStrictEqual([resolution])
    })
  })
}
