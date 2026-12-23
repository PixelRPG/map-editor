import { context2d } from './canvas-2d.ts'
import { type EventEmitter, type Engine as ExcaliburEngine, Logger, type Scene } from 'excalibur'
import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { formatErrorMessage } from '../utils/format-error.ts'
import { loadSkinPicture, paintBaseSkin, type SkinPicture } from './skin-picture.ts'
import type { SkinPiece } from './skin-sheet.ts'
import { type ResolvedUiSkin, resolveUiSkin } from './ui-skin.ts'
import { rasterWindow, type WindowSize } from './window-raster.ts'

/** The skin windows are drawn from now. A change of any kind is a new object, so holding the old one tells it apart. */
export interface DrawnSkin {
  readonly skin: ResolvedUiSkin
  readonly picture: SkinPicture
}

interface WindowCache {
  readonly k: number
  readonly windows: Map<string, HTMLCanvasElement | null>
}

const MAX_WINDOWS = 24

const skins = new WeakMap<ExcaliburEngine, DrawnSkin>()
const caches = new WeakMap<DrawnSkin, WindowCache>()
let fallback: DrawnSkin | null = null

/**
 * Draw `engine`'s windows from `skin`, at once: a project's own picture takes
 * the place of the base picture when it has loaded, and never does when it
 * cannot be used. `resolvePath` finds a path of the project's.
 */
export async function setUiSkin(
  engine: ExcaliburEngine,
  skin: ResolvedUiSkin,
  resolvePath: (path: string) => string,
): Promise<void> {
  const drawn: DrawnSkin = { skin, picture: paintBaseSkin(skin) }
  skins.set(engine, drawn)
  if (!skin.image) return
  try {
    const picture = await loadSkinPicture(resolvePath(skin.image.path))
    if (skins.get(engine) === drawn) skins.set(engine, { skin, picture })
  } catch (error) {
    Logger.getInstance().warn(
      `[UiSkin] skin.image "${skin.image.path}" is not used, "${skin.base}" is drawn: ${formatErrorMessage(error)}`,
    )
  }
}

/** Keep `engine`'s windows in the look of the open project. */
export function followUiSkin(
  engine: ExcaliburEngine,
  events: EventEmitter<EngineEventMap>,
  project: () => GameProjectResource | null,
): void {
  const show = (skin: ResolvedUiSkin) => {
    const resource = project()
    if (resource) void setUiSkin(engine, skin, (path) => resource.resolvePath(path))
  }
  events.on(EngineEvent.PROJECT_LOADED, () => show(resolveUiSkin(project()?.data.ui?.skin)))
  events.on(EngineEvent.UI_SKIN_CHANGED, ({ skin }) => show(skin))
}

export function sceneSkin(scene: Scene): DrawnSkin {
  const drawn = skins.get(scene.engine)
  if (drawn) return drawn
  if (!fallback) {
    const skin = resolveUiSkin(undefined)
    fallback = { skin, picture: paintBaseSkin(skin) }
  }
  return fallback
}

/** `piece` as a window of `size`, drawn once per skin and scale. Copy from the canvas, never draw on it. */
export function skinWindow(drawn: DrawnSkin, piece: SkinPiece, size: WindowSize, k: number): HTMLCanvasElement | null {
  let cache = caches.get(drawn)
  if (cache?.k !== k) {
    cache = { k, windows: new Map() }
    caches.set(drawn, cache)
  }
  const { windows } = cache
  const key = `${piece}|${size.width}|${size.height}`
  if (!windows.has(key)) {
    if (windows.size >= MAX_WINDOWS) windows.delete(windows.keys().next().value as string)
    windows.set(key, rasterWindow(drawn.picture, drawn.skin, piece, size, k))
  }
  return windows.get(key) ?? null
}

/**
 * A canvas of `width` × `height` device pixels with `piece` drawn over all of
 * it, for a surface that writes on its window; empty without a `piece`.
 * `null` where there is no canvas.
 */
export function windowSurface(
  drawn: DrawnSkin,
  piece: SkinPiece | null,
  { width, height }: WindowSize,
  k: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const window = piece && skinWindow(drawn, piece, { width: width / k, height: height / k }, k)
  if (piece && !window) return null
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = window?.width ?? width
  canvas.height = window?.height ?? height
  const ctx = context2d(canvas)
  if (!ctx) return null
  if (window) ctx.drawImage(window, 0, 0)
  return { canvas, ctx }
}
