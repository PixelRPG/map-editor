import { type Engine as ExcaliburEngine, EventEmitter } from 'excalibur'
import { describe, expect, it } from '@gjsify/unit'
import { DOM_AVAILABLE } from './played-project.ts'
import { ProjectScreenLoader } from './project-screen-loader.ts'

/** As much of an engine as a loader touches. Whoever waits on its clock is noted, and let go at once. */
function hostNoting(waits: number[]): ExcaliburEngine {
  const size = { width: 320, height: 200 }
  return {
    canvas: size,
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
  })
}
