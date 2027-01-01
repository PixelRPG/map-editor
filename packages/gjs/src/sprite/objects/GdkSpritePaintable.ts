import Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import type Gtk from '@girs/gtk-4.0'

import type { GdkSprite } from './GdkSprite.ts'
import { isLargeCell, naturalSize } from './natural-size.ts'

/**
 * GObject implementing `Gdk.Paintable` for sprite rendering inside GTK widgets.
 *
 * GTK-only — distinct from any Excalibur graphics primitive.
 *
 * Designed to be created on-demand and reused to minimize GObject instances
 * and avoid GC callback issues.
 */
/** Optional behaviour flags for {@link GdkSpritePaintable}. */
export interface GdkSpritePaintableOptions {
  /**
   * When `true`, `vfunc_snapshot` centers the sprite inside the
   * caller-given rect using the SMALLER of `width/spriteWidth` and
   * `height/spriteHeight` as the uniform scale — preserving the
   * sprite's intrinsic aspect ratio regardless of the rect's shape.
   *
   * When `false` (default, for backward compatibility), the snapshot
   * stretches the sprite to fill the rect with independent X / Y
   * scales — what `Gtk.Picture` callers using
   * `content-fit: fill` (e.g. `TilePalette`'s sized FlowBox cells)
   * expect. `Gtk.Picture` with `content-fit: contain` *should* call
   * `vfunc_snapshot` with aspect-matching dims and the two modes
   * would produce identical output — but in practice Picture's
   * own aspect resolution sometimes hands the paintable the full
   * widget allocation (see the comment on `vfunc_compute_concrete_size`
   * below). Opt in to `keepAspectRatio` from sprite-displaying
   * widgets (character preview, tile inspector preview, top-bar
   * tile swatch) to guarantee correct proportions there.
   */
  keepAspectRatio?: boolean
  /** Draw the sprite turned round, left to right. */
  mirrored?: boolean
  /** What it was made of. */
  sprite?: GdkSprite
}

export class GdkSpritePaintable extends GObject.Object implements Gdk.Paintable.Interface {
  private _sourceTexture: Gdk.Texture | null = null
  private _x: number
  private _y: number
  private _width: number
  private _height: number
  private _keepAspectRatio: boolean
  private _mirrored: boolean
  /** The sprite it was made of, which says how it moves. */
  readonly sprite: GdkSprite | null
  /** Draws since construction — lets a spec prove a swap went through the paintable, not the widget. */
  contentChanges = 0

  // Interface method declarations (TypeScript compatibility)
  declare get_current_image: Gdk.Paintable['get_current_image']
  declare get_flags: Gdk.Paintable['get_flags']
  declare vfunc_get_flags: Gdk.Paintable['vfunc_get_flags']
  declare get_intrinsic_aspect_ratio: Gdk.Paintable['get_intrinsic_aspect_ratio']
  // Type-only — deliberately NOT implemented at runtime (see the note
  // above `vfunc_snapshot`): GJS mis-marshals the double return, so the
  // GDK default (intrinsic width / height) supplies the behaviour.
  declare vfunc_get_intrinsic_aspect_ratio: Gdk.Paintable['vfunc_get_intrinsic_aspect_ratio']
  declare get_intrinsic_height: Gdk.Paintable['get_intrinsic_height']
  declare get_intrinsic_width: Gdk.Paintable['get_intrinsic_width']
  declare snapshot: Gdk.Paintable['snapshot']
  declare invalidate_contents: Gdk.Paintable['invalidate_contents']
  declare invalidate_size: Gdk.Paintable['invalidate_size']
  // Declared (not overridden) so the type satisfies `Gdk.Paintable` —
  // GTK provides the default C-side `compute_concrete_size`. We cannot
  // override its vfunc from JS (see the note on `vfunc_compute_concrete_size`
  // below), but the inherited method exists at runtime.
  declare compute_concrete_size: Gdk.Paintable['compute_concrete_size']

  static {
    GObject.registerClass(
      {
        GTypeName: 'GdkSpritePaintable',
        Implements: [Gdk.Paintable],
      },
      GdkSpritePaintable,
    )
  }

  constructor(
    texture: Gdk.Texture | null,
    x: number,
    y: number,
    width: number,
    height: number,
    options: GdkSpritePaintableOptions = {},
  ) {
    super()
    this._sourceTexture = texture
    this._x = x
    this._y = y
    this._width = width
    this._height = height
    this._keepAspectRatio = options.keepAspectRatio ?? false
    this._mirrored = options.mirrored ?? false
    this.sprite = options.sprite ?? null
  }

  /** Another one of the same picture, for a widget that changes what is in it. */
  copy(): GdkSpritePaintable {
    return new GdkSpritePaintable(this._sourceTexture, this._x, this._y, this._width, this._height, {
      keepAspectRatio: this._keepAspectRatio,
      mirrored: this._mirrored,
      sprite: this.sprite ?? undefined,
    })
  }

  /** All of `texture` in place of its sprite, turned round as the sprite was. */
  showStep(texture: Gdk.Texture): void {
    this.setSource(texture, 0, 0, texture.get_width(), texture.get_height(), this._mirrored)
  }

  /** Its sprite again, after {@link showStep}. */
  showStill(): void {
    if (!this.sprite) return
    const { sourceTexture, x, y, width, height } = this.sprite
    this.setSource(sourceTexture, x, y, width, height, this._mirrored)
  }

  /**
   * Point this paintable at another sprite cell and ask the host widget
   * to redraw, instead of swapping a different paintable into it.
   *
   * Swapping drops the old paintable's last native reference, which makes
   * GJS toggle its wrapper down and schedule a full GC. An animated
   * preview doing that per frame stalled the app every ~10 s.
   */
  setSource(texture: Gdk.Texture | null, x: number, y: number, width: number, height: number, mirrored = false): void {
    const sizeChanged = width !== this._width || height !== this._height
    if (
      texture === this._sourceTexture &&
      x === this._x &&
      y === this._y &&
      mirrored === this._mirrored &&
      !sizeChanged
    )
      return
    this._sourceTexture = texture
    this._x = x
    this._y = y
    this._width = width
    this._height = height
    this._mirrored = mirrored
    this.contentChanges++
    if (sizeChanged) this.invalidate_size()
    this.invalidate_contents()
  }

  vfunc_get_intrinsic_width(): number {
    return naturalSize(this._width, this._height).width
  }

  vfunc_get_intrinsic_height(): number {
    return naturalSize(this._width, this._height).height
  }

  // Deliberately NOT overriding `vfunc_get_intrinsic_aspect_ratio`:
  // GJS's interface-vfunc bridge mis-marshals the double return — the
  // JS implementation returned 1, but C callers saw ~5e-324 (an
  // uninitialised double). `Gtk.Picture`'s `contain`/`scale-down`
  // content-fit math multiplies by that ratio, collapsing the sprite
  // to a sub-pixel sliver. Leaving the slot empty makes GDK's default
  // implementation compute the ratio from the two (working) intrinsic
  // size vfuncs above. Same GJS limitation family as
  // `compute_concrete_size` below.

  // `vfunc_compute_concrete_size` would be the cleanest place to
  // enforce the sprite's intrinsic aspect ratio — that's the GTK-
  // recommended hook for "tell my caller what dimensions I want".
  // But GJS throws at registration time with "Could not find
  // definition of virtual function compute_concrete_size" — its
  // interface-vfunc dispatch table doesn't include that slot. So we
  // can't override it from JS, and `Gtk.Picture` reaches the default
  // C-side `compute_concrete_size` which trusts our (working)
  // `get_intrinsic_width/height` and `get_intrinsic_aspect_ratio`.
  // In practice the aspect math sometimes still hands the snapshot
  // the full widget allocation rather than aspect-fitted dims — so
  // the `keepAspectRatio` branch in `vfunc_snapshot` is the
  // reliable workaround.

  vfunc_snapshot(snapshot: Gtk.Snapshot, width: number, height: number): void {
    if (!this._sourceTexture) {
      return
    }

    // Resolve render rect. Two modes:
    //
    // - `keepAspectRatio: false` (default — preserves existing
    //   stretching behaviour for tile-palette FlowBox cells where
    //   the FlowBox sizes cells 32×64 but the sprite is 32×32 and
    //   the caller WANTS the sprite stretched to fill the cell):
    //   independent X / Y scales straight from the rect.
    //
    // - `keepAspectRatio: true` (character preview, tile inspector
    //   preview, top-bar tile swatch — any single-sprite display
    //   that should never deform): pick the smaller axis scale +
    //   centre the result inside the rect. Done at the paintable
    //   level rather than at the consumer because `Gtk.Picture`'s
    //   `content-fit: contain` has been seen to call snapshot with
    //   the full widget allocation rather than aspect-fitted dims
    //   (the GJS interface-vfunc issue noted above). Belt-and-
    //   suspenders.
    let renderX = 0
    let renderY = 0
    let renderWidth = width
    let renderHeight = height
    const isLarge = isLargeCell(this._width, this._height)
    // What a large cell says about its size need not have its shape.
    if ((this._keepAspectRatio || isLarge) && this._width > 0 && this._height > 0) {
      const spriteAspect = this._width / this._height
      const rectAspect = width / height
      if (spriteAspect > rectAspect) {
        renderHeight = width / spriteAspect
        renderY = (height - renderHeight) / 2
      } else {
        renderWidth = height * spriteAspect
        renderX = (width - renderWidth) / 2
      }
    }

    // Clip to the rendered sprite rect, NOT the full snapshot rect.
    // `append_scaled_texture` lays down the WHOLE sprite-sheet scaled
    // up — translated so the target sprite lands at (renderX, renderY).
    // If the clip stays at (0, 0, width, height), every other sprite
    // in the sheet that falls within the widget allocation leaks
    // through outside the centered sprite rect (which is exactly the
    // "three heroes side by side" bug). Clipping to the sprite
    // rect itself confines the texture draw to the area we actually
    // want to paint. In `keepAspectRatio: false` mode renderX/Y=0 +
    // renderWidth/Height=width/height, so the clip degenerates to the
    // old `(0, 0, width, height)` rect — no regression for tile-
    // palette FlowBox cells.
    const clipRect = new Graphene.Rect()
    clipRect.init(renderX, renderY, renderWidth, renderHeight)
    snapshot.push_clip(clipRect)

    snapshot.save()
    if (this._mirrored) {
      // About the middle of the sprite, so it stays where it was.
      const across = new Graphene.Point()
      across.init(2 * renderX + renderWidth, 0)
      snapshot.translate(across)
      snapshot.scale(-1, 1)
    }

    const scaleX = renderWidth / this._width
    const scaleY = renderHeight / this._height

    const translatePoint = new Graphene.Point()
    translatePoint.x = renderX - this._x * scaleX
    translatePoint.y = renderY - this._y * scaleY
    snapshot.translate(translatePoint)

    const scaledTextureRect = new Graphene.Rect()
    scaledTextureRect.init(0, 0, this._sourceTexture.get_width() * scaleX, this._sourceTexture.get_height() * scaleY)

    // NEAREST filtering keeps pixel-art crisp at both integer and
    // fractional scales. A drawing made small with it loses its lines.
    const filter = isLarge && scaleX < 1 ? Gsk.ScalingFilter.TRILINEAR : Gsk.ScalingFilter.NEAREST
    snapshot.append_scaled_texture(this._sourceTexture, filter, scaledTextureRect)

    snapshot.restore()
    snapshot.pop()
  }

  vfunc_get_current_image(): Gdk.Paintable {
    return this
  }

  // Note: vfunc_get_flags is implemented by the GObject system automatically
  // We don't override it to avoid GC callback issues as per gobject-patterns rules
}

GObject.type_ensure(GdkSpritePaintable.$gtype)
