/** The image shader an `Engine` ends up with, on a graphics context that only pretends to draw. */

import { describe, expect, it } from '@gjsify/unit'
import { ExcaliburGraphicsContextWebGL } from 'excalibur'
import { Engine } from '../engine.ts'
import { keptInsideItsFrame } from './sprite-edge.plugin.ts'

const DOM_AVAILABLE = typeof document !== 'undefined'

/** Just enough WebGL to compile and link: every object exists, every step succeeds, nothing is counted. */
function pretendedGl(canvas: unknown): WebGL2RenderingContext {
  const answers: Record<string, unknown> = {
    canvas,
    getParameter: () => 8,
    getShaderParameter: () => true,
    getProgramParameter: (_: unknown, what: unknown) => (what === 'LINK_STATUS' ? true : 0),
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    getUniformLocation: () => ({}),
    getExtension: () => null,
  }
  return new Proxy(answers, {
    get: (known, name) =>
      typeof name !== 'string' || name in known ? known[name as string] : /^[A-Z0-9_]+$/.test(name) ? name : () => ({}),
  }) as unknown as WebGL2RenderingContext
}

export default async () => {
  await describe('SpriteEdgePlugin', async () => {
    await it('leaves a shader it does not know alone', async () => {
      expect(keptInsideItsFrame('void main() {}')).toBe(null)
    })

    await it('is in the image shader every picture of an engine is drawn with', async () => {
      if (!DOM_AVAILABLE) return
      const canvas = document.createElement('canvas') as HTMLCanvasElement
      canvas.getContext = (() => pretendedGl(canvas)) as unknown as typeof canvas.getContext
      // Excalibur's `Screen` watches the pixel ratio; the test window has no media queries.
      window.matchMedia ??= (() => new EventTarget()) as unknown as typeof window.matchMedia
      const { graphicsContext } = new Engine(canvas).excalibur
      if (!(graphicsContext instanceof ExcaliburGraphicsContextWebGL)) throw new Error('not drawn with WebGL')
      const images = graphicsContext.get('ex.image-v2') as unknown as { _shader: { fragmentSource: string } }
      const source = images._shader.fragmentSource
      expect(source.includes('uv = clamp(uv,')).toBe(true)
      expect(source.indexOf('uv = clamp(uv,') < source.indexOf('texture(u_textures[0], uv)')).toBe(true)
    })
  })
}
