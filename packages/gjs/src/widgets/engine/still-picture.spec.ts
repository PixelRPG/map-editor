import { describe, expect, it } from '@gjsify/unit'
import { StillPicture } from './still-picture.ts'

function rig() {
  const calls: string[] = []
  const methods = Object.fromEntries(
    [
      'drawArraysInstanced',
      'bindTexture',
      'texImage2D',
      'bufferSubData',
      'uniformMatrix4fv',
      'beginTransformFeedback',
    ].map((name) => [name, () => calls.push(name)]),
  )
  // As with WebGL, whose calls belong to its class.
  const gl = Object.create(methods) as Record<string, (...args: unknown[]) => unknown>
  const picture = new StillPicture(gl)
  picture.isWatching = true
  const points = new Float32Array([1, 2, 3, 4])
  const sheet = {}
  const frame = (camera = 1, more = () => {}) => {
    gl.uniformMatrix4fv({}, false, new Float32Array([camera, 0]))
    gl.bindTexture(3553, sheet)
    gl.bufferSubData(34962, 0, points, 0, 3)
    gl.drawArraysInstanced(4, 0, 6, 1)
    more()
    return picture.endFrame()
  }
  return { calls, gl, picture, points, sheet, frame }
}

export default async () => {
  await describe('a picture that stands still', async () => {
    await it('is one drawn from the same numbers', async () => {
      const { frame } = rig()
      expect([frame(), frame(), frame()]).toStrictEqual([false, true, true])
    })

    await it('is none when the camera, a thing or its sheet is another', async () => {
      const { frame, points, gl } = rig()
      frame()
      expect(frame(1.001)).toBe(false)
      expect(frame(1.001)).toBe(true)
      points[1] = 2.0001
      expect(frame(1.001)).toBe(false)
      // Behind the end of what is drawn there may be anything.
      points[3] = 9
      expect(frame(1.001)).toBe(true)
      expect(frame(1.001, () => void gl.bindTexture(3553, {}))).toBe(false)
    })

    await it('is none with new pixels, or with points the graphics card moves itself', async () => {
      const { frame, gl } = rig()
      frame()
      expect(frame(1, () => void gl.texImage2D())).toBe(false)
      expect(frame()).toBe(true)
      expect(frame(1, () => void gl.beginTransformFeedback())).toBe(false)
    })

    await it('leaves WebGL as it was in the end', async () => {
      const { calls, gl, picture, frame } = rig()
      frame()
      expect(calls).toStrictEqual(['uniformMatrix4fv', 'bindTexture', 'bufferSubData', 'drawArraysInstanced'])
      picture.close()
      expect(Object.keys(gl)).toStrictEqual([])
      gl.bindTexture()
      expect(calls.length).toBe(5)
    })
  })
}
