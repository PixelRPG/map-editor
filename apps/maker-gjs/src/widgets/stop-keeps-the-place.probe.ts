/** The widget half of `stop-keeps-the-place.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gdk from '@girs/gdk-4.0'
import { EngineEvent } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { Engine } from '@pixelrpg/gjs'

import { hasDisplay } from './display.probe.ts'
import { openGame } from './every-page.probe.ts'

/** Whether a map can be played in a window here. */
export function hasGl(): boolean {
  if (!hasDisplay()) return false
  try {
    return Gdk.Display.get_default()?.create_gl_context().realize() ?? false
  } catch {
    return false
  }
}

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _router: { readonly currentView: string | null }
  readonly _scenes: { readonly currentSceneId: string | null }
  readonly _scene_editor_view: {
    readonly sceneName: string
    readonly _shownPage: string
    readonly _mapData: { readonly id: string } | null
    showInspector: boolean
    showSheetPage(name: string): void
  }
}

/** What Stop leaves on the screen, beside what was there in the last moment of the game. */
export interface StopReport {
  /** Map, middle and zoom: at the last moment, right after Stop, and once the pages are filled. */
  readonly views: readonly unknown[]
  /** The page, the name in the header and whose lists the pages show. */
  readonly around: readonly unknown[]
  /** The tool the map takes from the next touch; the eraser was in the hand before. */
  readonly tool: string | null
  readonly selection: readonly string[]
  /** The open page beside the map, `null` where it is closed. */
  readonly pane: string | null
  /** The zoom one press of "Zoom in" later. */
  readonly nearer: number | null
}

/**
 * Play on the village, go through `doors` and stop, with a thing chosen and its page open before. `from` the World
 * page the run begins with "Play from the start".
 */
export async function stopAfter(
  doors: readonly (readonly [mapId: string, tileX: number, tileY: number])[],
  size: { readonly width: number; readonly height: number },
  from: 'map' | 'world' = 'map',
): Promise<StopReport> {
  const { parts: all, act, close } = await openGame(size)
  const parts = all as unknown as Parts
  const editor = parts._scene_editor_view
  const engine = () => parts._engineCtl.engine
  const isUp = (mapId: string) => engine()?.currentMapId === mapId && editor._mapData?.id === mapId
  const view = () => [engine()?.currentMapId, engine()?.getCameraView()]
  if (from === 'map') {
    act('open-scene-by-id', 'village')
    await until(() => isUp('village'))
    act('set-tool', 'eraser')
    engine()?.setCameraView({ x: 333, y: 222, zoom: 1.7 })
    engine()?.setSelectedPlacements(['p-mayor'])
    editor.showSheetPage('selected')
    act('play')
  } else act('play-from-start')
  await until(() => engine()?.isRuntimeMode() === true)
  for (const [targetMapId, targetTileX, targetTileY] of doors) {
    const core = engine()?.excalibur
    core?.mapEvents?.emit(EngineEvent.TELEPORT_REQUESTED, { targetMapId, targetTileX, targetTileY } as never)
    await until(() => isUp(targetMapId))
  }
  const frames = async (count: number) => {
    let seen = 0
    const sub = engine()?.excalibur?.excalibur.on('postframe', () => void seen++)
    await until(() => seen >= count)
    sub?.close()
  }
  // The scene a map begins with may still lead the camera, so nothing here waits for it to stand.
  await frames(5)
  const views = [view()]
  act('play')
  views.push(view())
  await frames(5)
  const last = engine()?.currentMapId ?? ''
  await until(
    () => isUp(last) && (last !== 'village' || from === 'world' || engine()?.getSelectedPlacements().length === 1),
  )
  await frames(5)
  views.push(view())
  const report = {
    views,
    around: [parts._router.currentView, editor.sceneName, parts._scenes.currentSceneId],
    tool: engine()?.excalibur?.getActiveTool() ?? null,
    selection: engine()?.getSelectedPlacements() ?? [],
    pane: editor.showInspector ? editor._shownPage : null,
  }
  act('zoom-in')
  const nearer = engine()?.getCameraZoom() ?? null
  // Lets go of the engine, which would draw one more frame into a window that is gone.
  act('back-to-atlas')
  await until(() => engine() === null)
  close()
  return { ...report, nearer }
}
