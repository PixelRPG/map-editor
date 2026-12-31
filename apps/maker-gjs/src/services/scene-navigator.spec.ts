import { describe, expect, it } from '@gjsify/unit'
import type { SampleScene } from '@pixelrpg/gjs'

import type { LoadedProject } from './project-loader.ts'
import { SceneNavigator, type SceneNavigatorContext } from './scene-navigator.ts'

const scene = (id: string): SampleScene => ({ id, name: `Room ${id}`, rows: [], x: 0, y: 0, tilePx: 4, events: 0 })

interface Calls {
  setScene: string[]
  followScene: string[]
  sceneRenamed: string[]
  showSceneEditorPage: number
  populateInspector: string[]
  mapMissing: number
  unopened: string[]
  engineReady: number
}

/**
 * A navigator with no project loaded, which is what keeps the test
 * synchronous: `open` only hydrates (engine + inspector, both async)
 * once a project is there, while `followEngineMap` is reached by an
 * engine that already has the map up.
 */
const harness = (project: LoadedProject | null = null, broken = new Set<string>(), mayOpenAnother = () => true) => {
  const calls: Calls = {
    setScene: [],
    followScene: [],
    sceneRenamed: [],
    showSceneEditorPage: 0,
    populateInspector: [],
    mapMissing: 0,
    unopened: [],
    engineReady: 0,
  }
  const ctx: SceneNavigatorContext = {
    getProject: () => project,
    reportMapMissing: () => {
      calls.mapMissing += 1
    },
    leaveUnopenedMap: ({ id }) => void calls.unopened.push(id),
    mayOpenAnother,
    showSceneEditorPage: () => {
      calls.showSceneEditorPage += 1
    },
    setScene: (s) => void calls.setScene.push(s.id),
    followScene: (s) => void calls.followScene.push(s.id),
    sceneRenamed: (s) => void calls.sceneRenamed.push(s.name),
    ensureEngineForMap: async (_path, sceneId) => {
      if (broken.has(sceneId)) throw new Error('no map')
    },
    onEngineReady: () => {
      calls.engineReady += 1
    },
    populateInspector: async (_project, sceneId) => void calls.populateInspector.push(sceneId),
    refreshAtlasWorld: () => {},
  }
  const navigator = new SceneNavigator(ctx)
  navigator.setScenes([scene('hall'), scene('cellar')])
  return { navigator, calls }
}

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export default async () => {
  await describe('a map that does not open', async () => {
    await it('is left, and nothing of it gets on the map before it', async () => {
      const broken = new Set(['cellar'])
      const { navigator, calls } = harness({} as LoadedProject, broken)
      const ready: string[] = []
      navigator.open('hall', () => ready.push('hall'))
      await settled()
      navigator.open('cellar', () => ready.push('cellar'))
      await settled()
      expect(calls.unopened).toStrictEqual(['cellar'])
      expect(navigator.currentSceneId).toBeNull()
      expect([calls.populateInspector, calls.engineReady, ready]).toStrictEqual([['hall'], 1, ['hall']])
      broken.clear()
      navigator.open('cellar', () => ready.push('cellar'))
      await settled()
      expect([navigator.currentSceneId, ready.at(-1)]).toStrictEqual(['cellar', 'cellar'])
    })

    await it('does not take anybody away from the map they opened after it', async () => {
      const { navigator, calls } = harness({} as LoadedProject, new Set(['cellar']))
      navigator.open('cellar')
      navigator.open('hall')
      await settled()
      expect([navigator.currentSceneId, calls.unopened.length]).toStrictEqual(['hall', 0])
    })
  })

  await describe('another map while friends play on the open one', async () => {
    await it('does not come, and the open one may be opened once more', async () => {
      let isBuiltInRun = false
      const { navigator, calls } = harness(null, new Set(), () => !isBuiltInRun)
      navigator.open('hall')
      isBuiltInRun = true
      navigator.open('cellar')
      navigator.open('hall')
      expect([calls.setScene, navigator.currentSceneId]).toStrictEqual([['hall', 'hall'], 'hall'])
      isBuiltInRun = false
      navigator.open('cellar')
      expect(navigator.currentSceneId).toBe('cellar')
    })
  })

  await describe('a map that gets another name', async () => {
    await it('has it in the title as well while it is open, whoever gave it', async () => {
      const { navigator, calls } = harness()
      navigator.open('hall')
      navigator.setScenes([scene('hall'), { ...scene('cellar'), name: 'Attic' }])
      expect(calls.sceneRenamed).toStrictEqual([])
      navigator.setScenes([{ ...scene('hall'), name: 'Kitchen' }, scene('cellar')])
      expect(calls.sceneRenamed).toStrictEqual(['Kitchen'])
      navigator.setScenes([scene('cellar')])
      expect([calls.sceneRenamed.length, calls.setScene]).toStrictEqual([1, ['hall']])
    })
  })

  await describe('SceneNavigator.followEngineMap', async () => {
    await it('renames the chrome for a map the engine opened itself', async () => {
      const { navigator, calls } = harness()
      navigator.open('hall')

      navigator.followEngineMap('cellar')

      expect(navigator.currentSceneId).toBe('cellar')
      expect(calls.followScene).toStrictEqual(['cellar'])
    })

    // `setScene` resets the zoom readout to 100%, and a teleport carries
    // the run's zoom across — so following must take the other door.
    await it('does not go through the zoom-resetting setScene path', async () => {
      const { navigator, calls } = harness()
      navigator.open('hall')

      navigator.followEngineMap('cellar')

      expect(calls.setScene).toStrictEqual(['hall'])
    })

    // The common case: the window opened the map, the engine reports it
    // back. Re-running the follow would re-populate the inspector and
    // throw away the page someone was reading.
    await it('ignores the echo of a map the window itself opened', async () => {
      const { navigator, calls } = harness()
      navigator.open('hall')

      navigator.followEngineMap('hall')

      expect(calls.followScene).toStrictEqual([])
      expect(navigator.currentSceneId).toBe('hall')
    })

    // `open` toasts an unknown id; the follow must stay silent. The
    // engine is the authority on what it loaded, so a map the atlas
    // does not know about is a stale atlas, not a user mistake.
    await it('ignores a map that is not in the atlas', async () => {
      const { navigator, calls } = harness()
      navigator.open('hall')

      navigator.followEngineMap('nowhere')

      expect(calls.followScene).toStrictEqual([])
      expect(calls.mapMissing).toBe(0)
      expect(navigator.currentSceneId).toBe('hall')
    })

    await it('leaves the editor page alone — the run is already on it', async () => {
      const { navigator, calls } = harness()
      navigator.open('hall')
      const shown = calls.showSceneEditorPage

      navigator.followEngineMap('cellar')

      expect(calls.showSceneEditorPage).toBe(shown)
    })

    await it('refills the inspector from the destination map', async () => {
      const { navigator, calls } = harness({} as LoadedProject)
      navigator.followEngineMap('cellar')

      // The follow fires it without awaiting; one microtask turn is all
      // the promise needs to reach the recorder.
      await Promise.resolve()

      expect(calls.populateInspector).toStrictEqual(['cellar'])
    })
  })
}
