import type Gdk from '@girs/gdk-4.0'

import type { PictureInSteps } from '../moving/picture-in-steps.ts'
import { GdkSpritePaintable, type GdkSpritePaintableOptions } from './GdkSpritePaintable.ts'

/**
 * A lightweight sprite data structure for sprite sheet handling, backed by a
 * `Gdk.Texture` region for GTK widget rendering via the Gsk snapshot API.
 *
 * GTK-only — distinct from `ex.Sprite` (which renders via Canvas2D/WebGL).
 * Both pipelines coexist intentionally; see the package README.
 *
 * Does not implement `Gdk.Paintable` directly to avoid GC issues with many
 * instances. Use `createPaintable()` to get a paintable for rendering.
 */
export class GdkSprite {
  private _sourceTexture: Gdk.Texture | null = null
  private _x: number
  private _y: number
  private _width: number
  private _height: number
  private _paintables = new Map<string, GdkSpritePaintable>()
  private _index: number = 0
  private _steps: PictureInSteps | null | undefined
  private _workOut: (() => PictureInSteps | null) | null = null

  /**
   * Create a new GdkSprite
   * @param texture The source texture containing the sprite sheet
   * @param x X position of the sprite in the texture
   * @param y Y position of the sprite in the texture
   * @param width Width of the sprite
   * @param height Height of the sprite
   * @param index The index of this sprite in the sprite sheet
   */
  constructor(texture: Gdk.Texture, x: number, y: number, width: number, height: number, index: number = 0) {
    this._sourceTexture = texture
    this._x = x
    this._y = y
    this._width = width
    this._height = height
    this._index = index
  }

  /**
   * Create a Gdk.Paintable for rendering this sprite. Lazily allocates
   * a `GdkSpritePaintable` on first call.
   *
   * Pass `{ keepAspectRatio: true }` for single-sprite displays
   * (character preview, tile-inspector preview, top-bar swatch) so
   * the paintable's snapshot centres the sprite + preserves
   * proportions regardless of the host widget's allocation shape —
   * see the rationale on `GdkSpritePaintable`. The cache key is the
   * options shape: a `keepAspectRatio: true` call yields a distinct
   * paintable from the default-stretch one, so consumers with
   * different needs (the same sprite in the tile-palette FlowBox vs.
   * in the character preview) don't fight over one cached instance.
   */
  createPaintable(options: GdkSpritePaintableOptions = {}): Gdk.Paintable {
    const key = `${options.keepAspectRatio ?? false} ${options.mirrored ?? false}`
    let paintable = this._paintables.get(key)
    if (!paintable) {
      paintable = new GdkSpritePaintable(this._sourceTexture, this._x, this._y, this._width, this._height, {
        ...options,
        sprite: this,
      })
      this._paintables.set(key, paintable)
    }
    return paintable
  }

  /** Let it move by itself. `workOut` is asked once, when somebody first looks. */
  letMove(workOut: () => PictureInSteps | null): void {
    this._workOut = workOut
  }

  /** How it moves: `null` here for a picture that stands still, and as the answer where nothing in it can move. */
  get moves(): (() => PictureInSteps | null) | null {
    const workOut = this._workOut
    return (
      workOut &&
      (() => {
        if (this._steps === undefined) this._steps = workOut()
        return this._steps
      })
    )
  }

  /** Whether {@link moves} answers at once. */
  get isWorkedOut(): boolean {
    return this._steps !== undefined
  }

  // Getters for the properties
  get sourceTexture(): Gdk.Texture | null {
    return this._sourceTexture
  }

  get x(): number {
    return this._x
  }

  get y(): number {
    return this._y
  }

  get width(): number {
    return this._width
  }

  get height(): number {
    return this._height
  }

  get index(): number {
    return this._index
  }

  /**
   * Create from Gdk.Texture (full texture sprite)
   */
  static fromTexture(texture: Gdk.Texture, index: number = 0): GdkSprite {
    return new GdkSprite(
      texture,
      0, // x
      0, // y
      texture.get_width(), // width
      texture.get_height(), // height
      index,
    )
  }

  /**
   * Create from a sub-region of a texture (sprite sheet)
   */
  static fromSubTexture(
    texture: Gdk.Texture,
    x: number,
    y: number,
    width: number,
    height: number,
    index: number = 0,
  ): GdkSprite {
    return new GdkSprite(texture, x, y, width, height, index)
  }

  /**
   * Check if the sprite is loaded
   */
  get isLoaded(): boolean {
    return this._sourceTexture !== null
  }
}
