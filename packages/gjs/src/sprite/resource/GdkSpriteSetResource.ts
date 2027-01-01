import Gdk from '@girs/gdk-4.0'
import type GdkPixbuf from '@girs/gdkpixbuf-2.0'
import Gio from '@girs/gio-2.0'
import type { SpriteSetData, SpriteSetResource } from '@pixelrpg/engine'
import { MovingSprite, SpriteSetFormat } from '@pixelrpg/engine'
import { type GdkSprite, GdkSpriteSheet } from '../objects/index.ts'
import { pictureInSteps } from '../moving/picture-in-steps.ts'
import { loadTextFile } from '../utils'
import { GdkImageTexture } from './GdkImageTexture.ts'

/**
 * GTK-side SpriteSet resource. Produces `GdkSpriteSheet`/`GdkSprite`s for
 * rendering in GTK widgets via `Gdk.Paintable`.
 *
 * Two construction paths:
 * - `fromEngineResource(engineResource)` — **primary path** in the editor.
 *   Reuses the already-parsed `SpriteSetData` AND extracts the `GdkPixbuf`
 *   from the already-loaded `HTMLImageElement` (gjsify polyfill) — zero
 *   additional disk I/O.
 * - `fromPath(path)` — standalone path for storybook stories and tests that
 *   don't have an engine resource available. Parses JSON and loads image
 *   from disk.
 */
export class GdkSpriteSetResource {
  private _data: SpriteSetData
  private _path: string
  private _imageTexture: GdkImageTexture | null = null
  private _spriteSheet: GdkSpriteSheet | null = null
  private _sprites: Record<number, GdkSprite> = {}

  /** Private — use the static factory methods. */
  private constructor(data: SpriteSetData, path: string) {
    this._data = data
    this._path = path
  }

  /**
   * Create from an already-loaded engine `SpriteSetResource`.
   *
   * Reuses the parsed `SpriteSetData`. For the image, extracts the internal
   * `GdkPixbuf.Pixbuf` from the gjsify `HTMLImageElement` polyfill and
   * converts it to a `Gdk.Texture` — no second disk read. Falls back to
   * loading from disk if the pixbuf is not available.
   */
  static async fromEngineResource(engineResource: SpriteSetResource): Promise<GdkSpriteSetResource> {
    const r = new GdkSpriteSetResource(engineResource.data, engineResource.path)
    await r._buildFromEngineResource(engineResource)
    return r
  }

  /** Around a picture somebody has already. Without `path` the sheet is in no file yet. */
  static fromTexture(data: SpriteSetData, texture: Gdk.Texture, path = ''): GdkSpriteSetResource {
    const r = new GdkSpriteSetResource(data, path)
    r._takeTexture(texture)
    return r
  }

  /**
   * Standalone loading for contexts without an engine resource
   * (storybook stories, tests). Parses the SpriteSet JSON and loads the
   * image from disk.
   */
  static async fromPath(path: string): Promise<GdkSpriteSetResource> {
    const text = await loadTextFile(path)
    const data = SpriteSetFormat.open(text)
    const r = new GdkSpriteSetResource(data, path)
    await r._loadFromDisk()
    return r
  }

  /**
   * Extract the GdkPixbuf from the already-loaded HTMLImageElement and
   * convert it to a Gdk.Texture. Falls back to disk load if the pixbuf
   * is not available (e.g. in non-gjsify environments).
   */
  private async _buildFromEngineResource(engineResource: SpriteSetResource): Promise<void> {
    if (!this._data.image) return

    const imageSource = engineResource.getImageSource(this._data.image.id)
    // `_pixbuf` is protected on gjsify's HTMLImageElement; the Excalibur
    // `ImageSource.data` field is typed as `HTMLImageElement` so reach
    // through that narrow shape rather than `any`.
    const pixbuf = (imageSource?.data as unknown as { _pixbuf?: GdkPixbuf.Pixbuf })?._pixbuf

    if (pixbuf) {
      // Ensure RGBA — GdkPixbuf may be RGB-only for JPEG sources.
      const rgbaPixbuf = pixbuf.get_has_alpha() ? pixbuf : (pixbuf.add_alpha(false, 0, 0, 0) ?? pixbuf)

      // GTK4-native: explicit format avoids the deprecated
      // Gdk.Texture.new_for_pixbuf() and its colour-space/alpha ambiguity.
      // GdkPixbuf stores pixels as R, G, B, A bytes = MemoryFormat.R8G8B8A8.
      const texture = Gdk.MemoryTexture.new(
        rgbaPixbuf.get_width(),
        rgbaPixbuf.get_height(),
        Gdk.MemoryFormat.R8G8B8A8,
        rgbaPixbuf.get_pixels(),
        rgbaPixbuf.get_rowstride(),
      )
      this._takeTexture(texture)
      this._takeMovement(engineResource)
    } else {
      console.warn(
        `[GdkSpriteSetResource] No _pixbuf on HTMLImageElement for "${this._data.image.id}" — falling back to disk load`,
      )
      await this._loadFromDisk()
    }
  }

  private _takeTexture(texture: Gdk.Texture): void {
    this._imageTexture = GdkImageTexture.fromTexture(texture)
    this._spriteSheet = new GdkSpriteSheet(this._data, this._imageTexture)
    this._sprites = this._buildNamedSprites()
  }

  /** What moves in the game moves here by the same steps. */
  private _takeMovement({ sprites }: SpriteSetResource): void {
    for (const { id, col, row } of this._data.sprites) {
      const sprite = sprites[id]
      if (sprite instanceof MovingSprite) this._sprites[id]?.letMove(() => pictureInSteps(sprite, { x: col, y: row }))
    }
  }

  /** Load the image from disk (standalone path or fallback). */
  private async _loadFromDisk(): Promise<void> {
    if (!this._data.image) return

    const imagePath = this._resolveImagePath(this._data.image.path)
    this._imageTexture = new GdkImageTexture(imagePath)
    await this._imageTexture.load()

    this._spriteSheet = new GdkSpriteSheet(this._data, this._imageTexture)
    this._sprites = this._buildNamedSprites()
  }

  private _buildNamedSprites(): Record<number, GdkSprite> {
    if (!this._spriteSheet) return {}
    const sprites: Record<number, GdkSprite> = {}
    for (const sprite of this._data.sprites) {
      const index = sprite.row * this._data.columns + sprite.col
      if (index < this._spriteSheet.sprites.length) {
        sprites[sprite.id] = this._spriteSheet.sprites[index]
      }
    }
    return sprites
  }

  private _resolveImagePath(relativePath: string): string {
    if (relativePath.startsWith('/')) return relativePath
    return Gio.File.new_for_path(this._path).get_parent()?.get_child(relativePath).get_path() || relativePath
  }

  get data(): SpriteSetData {
    return this._data
  }

  get path(): string {
    return this._path
  }

  get imageTexture(): GdkImageTexture | null {
    return this._imageTexture
  }

  get spriteSheet(): GdkSpriteSheet | null {
    return this._spriteSheet
  }

  get sprites(): Record<number, GdkSprite> {
    return this._sprites
  }

  getSprite(id: number): GdkSprite | undefined {
    return this._sprites[id]
  }

  /** Placeholder — animation support is not yet implemented in the GTK pipeline. */
  get animations(): Record<string, unknown> {
    return {}
  }

  get isLoaded(): boolean {
    return this._imageTexture?.isLoaded ?? false
  }
}
