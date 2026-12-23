/** The image shader an `Engine` ends up with, on a graphics context that only pretends to draw. */

import { describe, expect, it } from '@gjsify/unit'
import { ExcaliburGraphicsContextWebGL } from 'excalibur'
import { Engine } from '../engine.ts'
import { pretendedCanvas } from '../utils/pretended-gl.fixture.ts'
import { keptInsideItsFrame } from './sprite-edge.plugin.ts'

const DOM_AVAILABLE = typeof document !== 'undefined'

export default async () => {
  await describe('SpriteEdgePlugin', async () => {
    await it('leaves a shader it does not know alone', async () => {
      expect(keptInsideItsFrame('void main() {}')).toBe(null)
    })

    await it('is in the image shader every picture of an engine is drawn with', async () => {
      if (!DOM_AVAILABLE) return
      const { graphicsContext } = new Engine(pretendedCanvas()).excalibur
      if (!(graphicsContext instanceof ExcaliburGraphicsContextWebGL)) throw new Error('not drawn with WebGL')
      const images = graphicsContext.get('ex.image-v2') as unknown as { _shader: { fragmentSource: string } }
      const source = images._shader.fragmentSource
      expect(source.includes('uv = clamp(uv,')).toBe(true)
      expect(source.indexOf('uv = clamp(uv,') < source.indexOf('texture(u_textures[0], uv)')).toBe(true)
    })
  })
}
