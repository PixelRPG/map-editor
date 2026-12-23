/** What an `Engine` sends to the graphics card for its rectangles, on a context that only pretends to draw. */

import { describe, expect, it } from '@gjsify/unit'
import { Color, ExcaliburGraphicsContextWebGL, vec } from 'excalibur'
import { Engine } from '../engine.ts'
import { pretendedCanvas } from '../utils/pretended-gl.fixture.ts'

const DOM_AVAILABLE = typeof document !== 'undefined'

/** Four corners of sixteen numbers. */
const NUMBERS_PER_RECTANGLE = 64

function drawnEngine() {
  const canvas = pretendedCanvas()
  const context = new Engine(canvas).excalibur.graphicsContext
  if (!(context instanceof ExcaliburGraphicsContextWebGL)) throw new Error('not drawn with WebGL')
  let sent: number[] = []
  Object.assign(canvas.getContext('webgl2') as WebGL2RenderingContext, {
    bufferData: (_target: unknown, data: Float32Array) => sent.push(data.length),
    bufferSubData: (_target: unknown, _at: number, _data: unknown, _from: number, count: number) => sent.push(count),
  })
  return {
    context,
    tell: (type: string) => canvas.dispatchEvent(new Event(type, { cancelable: true })),
    /** Draw `count` rectangles at once; how many numbers each upload had. */
    uploadsFor: (count: number): number[] => {
      sent = []
      const rectangles = context.get('ex.rectangle')
      for (let i = 0; i < count; i++) rectangles?.draw(vec(i * 16, 0), 16, 16, Color.Red)
      rectangles?.flush()
      return sent
    },
  }
}

export default async () => {
  await describe('RectangleUploadPlugin', async () => {
    await it('sends as many rectangles as were drawn, and not the whole buffer', async () => {
      if (!DOM_AVAILABLE) return
      const { uploadsFor } = drawnEngine()
      expect(uploadsFor(1)).toStrictEqual([NUMBERS_PER_RECTANGLE])
      expect(uploadsFor(3)).toStrictEqual([3 * NUMBERS_PER_RECTANGLE])
    })

    await it('does so again after the graphics context was lost and came back', async () => {
      if (!DOM_AVAILABLE) return
      const { context, tell, uploadsFor } = drawnEngine()
      const before = context.get('ex.rectangle')
      tell('webglcontextlost')
      tell('webglcontextrestored')
      expect(context.get('ex.rectangle') === before).toBe(false)
      expect(uploadsFor(1)).toStrictEqual([NUMBERS_PER_RECTANGLE])
    })
  })
}
