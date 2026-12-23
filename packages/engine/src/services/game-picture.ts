import type { Engine as ExcaliburEngine } from 'excalibur'
import { deviceViewport, type UiViewport } from '../utils/pixel-scale.ts'
import type { Extent } from '../utils/play-camera.ts'
import { type PictureLayout, pictureLayout } from './picture-layout.ts'
import type { UiInset } from './ui-inset.ts'

/** The fixed picture on the surface as it is now. A change of any kind is a new object. */
export interface GamePicture extends PictureLayout {
  /** The picture as a surface to lay UI out on. */
  readonly ui: UiViewport
  /** From each edge of the surface to the picture, in CSS pixels. */
  readonly inset: UiInset
}

interface Drawn {
  readonly size: Extent
  readonly width: number
  readonly height: number
  readonly ratio: number
  readonly covered: UiInset
  readonly picture: GamePicture
}

const sizes = new WeakMap<ExcaliburEngine, Extent>()
const last = new WeakMap<ExcaliburEngine, Drawn>()

/** Show runs on `engine` in a picture of `size` game pixels; `null` = fill the surface. */
export function setPictureSize(engine: ExcaliburEngine, size: Extent | null): void {
  if (size) sizes.set(engine, size)
  else sizes.delete(engine)
}

/** Device pixels per logical pixel of `engine`'s surface; 1 where nobody says. */
export function enginePixelRatio(engine: ExcaliburEngine | undefined | null): number {
  const ratio = engine?.screen?.pixelRatio ?? 1
  return ratio > 0 && Number.isFinite(ratio) ? ratio : 1
}

/**
 * The picture a run on `engine` shows, clear of what the host has `covered`
 * (CSS pixels), or `null` when it fills the surface. Cheap enough for every
 * frame: the same object until something moves it.
 */
export function enginePicture(engine: ExcaliburEngine, covered: UiInset): GamePicture | null {
  const size = sizes.get(engine)
  if (!size || !engine.screen) return null
  const { width, height } = engine.screen.resolution
  const ratio = enginePixelRatio(engine)
  const before = last.get(engine)
  if (
    before &&
    before.size === size &&
    before.width === width &&
    before.height === height &&
    before.ratio === ratio &&
    before.covered === covered
  ) {
    return before.picture
  }
  if (!(width > 0) || !(height > 0)) return null
  const picture = layOut(size, deviceViewport({ width, height }, ratio), ratio, covered)
  last.set(engine, { size, width, height, ratio, covered, picture })
  return picture
}

function layOut(size: Extent, viewport: Extent, ratio: number, covered: UiInset): GamePicture {
  const inset = {
    top: covered.top * ratio,
    right: covered.right * ratio,
    bottom: covered.bottom * ratio,
    left: covered.left * ratio,
  }
  const layout = pictureLayout({ viewport, inset, size, ratio })
  const { x, y, width, height, uiK } = layout
  return {
    ...layout,
    ui: { x, y, width, height, k: uiK },
    inset: {
      top: y / ratio,
      right: (viewport.width - x - width) / ratio,
      bottom: (viewport.height - y - height) / ratio,
      left: x / ratio,
    },
  }
}
