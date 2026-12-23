import { describe, expect, it } from '@gjsify/unit'
import { EventEmitter, type Engine as ExcaliburEngine, type Scene } from 'excalibur'

import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import { EngineEvent, type EngineEventMap, type UiSkin } from '../types/index.ts'
import { followUiSkin, sceneSkin, setUiSkin, skinWindow } from './scene-skin.ts'
import { resolveUiSkin } from './ui-skin.ts'

/** One flat colour, #336699, at 144 × 40 and at 100 × 40. */
const RIGHT_SIZE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAJAAAAAoCAMAAAAmAYOSAAAAA1BMVEUzZpk7I4HSAAAAHElEQVRYw+3BMQEAAADCoPVPbQwfoAAAAAAA4GcWqAAB2Z3vbgAAAABJRU5ErkJggg=='
const WRONG_SIZE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAAAoCAMAAAA/pq9xAAAAA1BMVEUzZpk7I4HSAAAAG0lEQVRIx+3BAQ0AAADCoPdPbQ43oAAAAIAXAw/IAAG+ZlnAAAAAAElFTkSuQmCC'

const image = { id: 'sheet', path: 'ui/sheet.png', type: 'image' as const }
const box = { width: 60, height: 30 }

function setup() {
  const engine = {} as ExcaliburEngine
  return { engine, scene: { engine } as Scene }
}

export default async () => {
  await describe('the skin a scene draws from', async () => {
    await it('is the default one before a project says otherwise', async () => {
      const { scene } = setup()
      expect(sceneSkin(scene).skin).toStrictEqual(resolveUiSkin(undefined))
      expect(sceneSkin(scene)).toBe(sceneSkin(setup().scene))
    })

    await it('follows the open project and every edit of it', async () => {
      const { engine, scene } = setup()
      const events = new EventEmitter<EngineEventMap>()
      const skin: UiSkin = { base: 'wood' }
      const project = { data: { ui: { skin } }, resolvePath: (path: string) => path } as unknown as GameProjectResource
      followUiSkin(engine, events, () => project)
      events.emit(EngineEvent.PROJECT_LOADED, { projectPath: 'game-project.json' })
      expect(sceneSkin(scene).skin.base).toBe('wood')
      const wood = sceneSkin(scene)
      events.emit(EngineEvent.UI_SKIN_CHANGED, { skin: resolveUiSkin({ ...skin, tint: '#3f8fd0' }) })
      expect(String(sceneSkin(scene).picture.data) === String(wood.picture.data)).toBe(false)
    })
  })

  // Node has no canvas and no image decoder: the rest is checked in the GJS run.
  if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d')) return

  await describe("a project's own skin picture", async () => {
    const skin = resolveUiSkin({ base: 'night', image })

    await it('replaces the base picture once it has loaded', async () => {
      const { engine, scene } = setup()
      const loading = setUiSkin(engine, skin, () => RIGHT_SIZE)
      const base = sceneSkin(scene)
      expect(base.skin.base).toBe('night')
      await loading
      expect(sceneSkin(scene) === base).toBe(false)
      expect([...sceneSkin(scene).picture.data.slice(0, 4)]).toStrictEqual([0x33, 0x66, 0x99, 255])
    })

    await it('leaves the base picture when its size is wrong or it is missing', async () => {
      for (const url of [WRONG_SIZE, 'file:///nowhere/sheet.png']) {
        const { engine, scene } = setup()
        const loading = setUiSkin(engine, skin, () => url)
        const base = sceneSkin(scene)
        await loading
        expect(sceneSkin(scene)).toBe(base)
      }
    })

    await it('does not come back when the skin changed while it was loading', async () => {
      const { engine, scene } = setup()
      const loading = setUiSkin(engine, skin, () => RIGHT_SIZE)
      await setUiSkin(engine, resolveUiSkin({ base: 'paper' }), (path) => path)
      await loading
      expect(sceneSkin(scene).skin.base).toBe('paper')
    })
  })

  await describe('skinWindow', async () => {
    await it('hands out one canvas per piece and size', async () => {
      const { scene } = setup()
      const window = skinWindow(sceneSkin(scene), 'window', box, 2)
      expect(window?.width).toBe(120)
      expect(skinWindow(sceneSkin(scene), 'window', { ...box }, 2)).toBe(window)
      expect(skinWindow(sceneSkin(scene), 'plate', box, 2) === window).toBe(false)
      expect(skinWindow(sceneSkin(scene), 'window', { ...box, height: 31 }, 2) === window).toBe(false)
    })

    await it('draws anew at another scale and after the skin changed', async () => {
      const { engine, scene } = setup()
      const window = skinWindow(sceneSkin(scene), 'window', box, 2)
      expect(skinWindow(sceneSkin(scene), 'window', box, 3)?.width).toBe(180)
      const again = skinWindow(sceneSkin(scene), 'window', box, 2)
      expect(again === window).toBe(false)
      await setUiSkin(engine, resolveUiSkin({ base: 'paper' }), (path) => path)
      expect(skinWindow(sceneSkin(scene), 'window', box, 2) === again).toBe(false)
    })

    await it('forgets the oldest window past the 24th', async () => {
      const { scene } = setup()
      const at = (width: number) => skinWindow(sceneSkin(scene), 'window', { width, height: 20 }, 1)
      const first = at(20)
      const second = at(21)
      for (let width = 22; width < 44; width++) at(width)
      expect(at(20)).toBe(first)
      at(44)
      expect(at(21)).toBe(second)
      expect(at(20) === first).toBe(false)
    })
  })
}
