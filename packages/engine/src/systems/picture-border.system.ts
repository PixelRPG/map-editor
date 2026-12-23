import {
  Color,
  type ExcaliburGraphicsContext,
  Graphic,
  type Scene,
  ScreenElement,
  System,
  SystemType,
  vec,
  type Vector,
  type World,
} from 'excalibur'
import type { GamePicture } from '../services/game-picture.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import { sceneSkin } from '../services/scene-skin.ts'
import { scenePicture, scenePixelRatio } from '../services/scene-ui.ts'
import type { Extent } from '../utils/play-camera.ts'

/** Above everything that stands in the world, below the on-screen controls (995) and the HUD (999). */
export const PICTURE_BORDER_Z = 990

interface Bar extends Extent {
  readonly at: Vector
}

/**
 * Up to four bars of one colour, in CSS pixels. Drawn as a stretched pixel:
 * a rectangle would change the renderer between the world and the HUD, and
 * send the frame to the GPU in three batches instead of one.
 */
class BorderGraphic extends Graphic {
  private readonly pixel: HTMLCanvasElement | null

  constructor(
    private readonly surface: Extent,
    private readonly bars: readonly Bar[],
    readonly colour: Color,
  ) {
    super({ width: surface.width, height: surface.height })
    this.pixel = onePixel(colour)
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext): void {
    for (const { at, width, height } of this.bars) {
      if (this.pixel) ctx.drawImage(this.pixel, 0, 0, 1, 1, at.x, at.y, width, height)
      else ctx.drawRectangle(at, width, height, this.colour)
    }
  }

  clone(): BorderGraphic {
    return new BorderGraphic(this.surface, this.bars, this.colour)
  }
}

/** A canvas of one pixel in `colour`; `null` where there is no canvas. */
function onePixel(colour: Color): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = colour.toString()
  ctx.fillRect(0, 0, 1, 1)
  return canvas
}

interface Border {
  readonly element: ScreenElement
  readonly picture: GamePicture
  readonly colour: string
}

const borders = new WeakMap<Scene, Border>()

/**
 * The border around a run's fixed picture, in the skin's `shadow` colour. It
 * covers the world instead of clipping it: everything in the world is drawn
 * below {@link PICTURE_BORDER_Z}, so four bars hide it on any renderer.
 *
 * Built again when the picture or the colour changes; otherwise a frame only
 * compares.
 */
export class PictureBorderSystem extends System {
  public readonly systemType = SystemType.Update

  private scene: Scene | null = null

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
  }

  public dispose(): void {
    if (this.scene) clear(this.scene)
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    if (!scene) return
    const picture = isRuntimeModeActive(scene) ? scenePicture(scene) : null
    const border = borders.get(scene)
    if (!picture) {
      if (border) clear(scene)
      return
    }
    const colour = sceneSkin(scene).skin.palette.shadow
    if (border?.picture === picture && border.colour === colour) return
    clear(scene)
    const element = new ScreenElement({ name: 'picture-border', x: 0, y: 0, z: PICTURE_BORDER_Z, anchor: vec(0, 0) })
    const { width, height } = scene.engine.screen.resolution
    const bars = barsAround(picture, { width, height }, scenePixelRatio(scene))
    element.graphics.use(new BorderGraphic({ width, height }, bars, Color.fromHex(colour)))
    scene.add(element)
    borders.set(scene, { element, picture, colour })
  }
}

function clear(scene: Scene): void {
  borders.get(scene)?.element.kill()
  borders.delete(scene)
}

/** What `surface` (CSS pixels) has around the picture: above and below in full width, then the sides. */
function barsAround(picture: GamePicture, surface: Extent, ratio: number): Bar[] {
  const left = picture.x / ratio
  const top = picture.y / ratio
  const right = (picture.x + picture.width) / ratio
  const bottom = (picture.y + picture.height) / ratio
  return [
    { at: vec(0, 0), width: surface.width, height: top },
    { at: vec(0, bottom), width: surface.width, height: surface.height - bottom },
    { at: vec(0, top), width: left, height: bottom - top },
    { at: vec(right, top), width: surface.width - right, height: bottom - top },
  ].filter((bar) => bar.width > 0 && bar.height > 0)
}
