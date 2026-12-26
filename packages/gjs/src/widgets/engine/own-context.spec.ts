import { describe, expect, it } from '@gjsify/unit'
import { inOwnContext } from './own-context.ts'

/** A `gl` whose vertex arrays belong to the context that is current, and a garbage collector that switches it. */
function rig() {
  const state = { current: 'gtk', collectAt: 0, calls: 0, made: { canvas: 0, gtk: 0 } as Record<string, number> }
  class Gl {
    createVertexArray(): number {
      if (++state.calls === state.collectAt) state.current = 'gtk'
      return ++state.made[state.current]
    }
  }
  const own = {
    makeCurrent: () => {
      state.current = 'canvas'
    },
    isCurrent: () => state.current === 'canvas',
  }
  return { state, own, gl: new Gl() }
}

export default async () => {
  await describe('an engine that is being built', async () => {
    await it('gets all it makes in the context of its canvas, whenever another one becomes current', async () => {
      for (const collectAt of [1, 2, 3]) {
        const { state, own, gl } = rig()
        state.collectAt = collectAt
        const made = inOwnContext(gl, own, () => [1, 2, 3].map(() => gl.createVertexArray()))
        expect(made).toStrictEqual([1, 2, 3])
        expect(state.made).toStrictEqual({ canvas: 3, gtk: 1 })
        expect(state.current).toBe('canvas')
      }
    })

    await it('makes a switch between two calls good', async () => {
      const { state, own, gl } = rig()
      inOwnContext(gl, own, () => {
        gl.createVertexArray()
        state.current = 'gtk'
        gl.createVertexArray()
      })
      expect(state.made).toStrictEqual({ canvas: 2, gtk: 0 })
    })

    await it('leaves the calls as they were, also when the building fails', async () => {
      const { own, gl } = rig()
      expect(() =>
        inOwnContext(gl, own, () => {
          throw new Error('no engine')
        }),
      ).toThrow()
      expect(Object.keys(gl)).toStrictEqual([])
    })

    await it('gives up where the canvas has no context', async () => {
      const { state, gl } = rig()
      inOwnContext(gl, { makeCurrent: () => {}, isCurrent: () => false }, () => gl.createVertexArray())
      expect(state.calls).toBe(5)
    })
  })
}
