import { type Engine as ExcaliburEngine, EventEmitter } from 'excalibur'
import { describe, expect, it } from '@gjsify/unit'
import { DOM_AVAILABLE } from './played-project.ts'
import { ProjectScreenLoader } from './project-screen-loader.ts'

/** As much of an engine as a loader touches. Whoever waits on its clock is noted, and let go at once. */
function hostNoting(waits: number[]): ExcaliburEngine {
  const size = { width: 320, height: 200 }
  return {
    canvas: size,
    canvasWidth: size.width,
    canvasHeight: size.height,
    pixelRatio: 1,
    screen: {
      events: new EventEmitter(),
      resolution: size,
      pushResolutionAndViewport: () => {},
      popResolutionAndViewport: () => {},
      applyResolutionAndViewport: () => {},
    },
    clock: {
      schedule: (then: () => void, ms: number) => {
        waits.push(ms)
        then()
      },
    },
  } as unknown as ExcaliburEngine
}

export default async () => {
  await describe('the loading screen of a project', async () => {
    if (!DOM_AVAILABLE) return

    await it('is over when everything has loaded, without waiting for the game clock', async () => {
      const waits: number[] = []
      const done: string[] = []
      const resource = {
        data: null,
        isLoaded: false,
        load: async () => void done.push('resource'),
      }
      const loader = new ProjectScreenLoader([resource as never])
      loader.suppressPlayButton = true
      loader.on('afterload', () => void done.push('afterload'))
      loader.onInitialize(hostNoting(waits))
      await loader.load()
      expect(done).toStrictEqual(['resource', 'afterload'])
      expect(waits).toStrictEqual([])
    })

    await it('shows no picture of its own, and a thin bar only when it takes long', async () => {
      const loader = new ProjectScreenLoader([])
      loader.onInitialize(hostNoting([]))
      const drawn: string[] = []
      const ctx = {
        clearRect: () => void drawn.push('clear'),
        fillRect: (_x: number, _y: number, _width: number, height: number) => void drawn.push(`fill ${height}`),
        drawImage: () => void drawn.push('picture'),
      } as unknown as CanvasRenderingContext2D
      const now = Date.now
      try {
        loader.onDraw(ctx)
        expect(drawn).toStrictEqual(['clear'])
        const later = now() + 5000
        Date.now = () => later
        drawn.length = 0
        loader.onDraw(ctx)
        expect(drawn).toStrictEqual(['clear', 'fill 4', 'fill 4'])
      } finally {
        Date.now = now
      }
    })
  })
}
