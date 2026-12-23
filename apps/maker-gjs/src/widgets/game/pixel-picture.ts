import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { SignalScope } from '@pixelrpg/gjs'

export interface PixelImage {
  /** Size in picture pixels. */
  readonly width: number
  readonly height: number
  /** Draw it, `k` device pixels per picture pixel. */
  readonly paint: (ctx: CanvasRenderingContext2D, k: number) => void
}

/**
 * A picture painted on a canvas and shown on whole device pixels at every
 * display scale. Where it gets less height than it wants, its top is cut off.
 */
export class PixelPicture extends Gtk.Widget {
  private _image: PixelImage | null = null
  private _source: unknown = null
  private _texture: Gdk.Texture | null = null
  /** The scale the picture is measured and painted for. */
  private _scale = 1
  private readonly _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPixelPicture',
        Properties: {
          'min-height': GObject.ParamSpec.int(
            'min-height',
            'Minimum Height',
            'Height it can be squeezed to; 0 for none',
            GObject.ParamFlags.READWRITE,
            0,
            4096,
            0,
          ),
        },
      },
      PixelPicture,
    )
  }

  declare min_height: number

  constructor(params: Partial<Gtk.Widget.ConstructorProps> = {}) {
    super({ overflow: Gtk.Overflow.HIDDEN, accessibleRole: Gtk.AccessibleRole.IMG, ...params })
  }

  /** Show `image`. It is painted again only when its size or `source`, what it is a picture of, is another one. */
  setImage(source: unknown, image: PixelImage): void {
    const { width, height } = this._image ?? {}
    const sameSize = width === image.width && height === image.height
    if (source === this._source && sameSize) return
    this._source = source
    this._image = image
    if (sameSize) this.repaint()
    else this._remeasure()
  }

  repaint(): void {
    this._texture = null
    this.queue_draw()
  }

  vfunc_map(): void {
    super.vfunc_map()
    const surface = this.get_native()?.get_surface()
    if (!surface) return
    const follow = () => {
      if (surface.get_scale() === this._scale) return
      this._scale = surface.get_scale()
      this._remeasure()
    }
    this._signals.connect(surface, 'notify::scale', follow)
    follow()
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  vfunc_measure(orientation: Gtk.Orientation): [number, number, number, number] {
    const across = orientation === Gtk.Orientation.HORIZONTAL
    const size = across ? this._image?.width : this._image?.height
    const natural = Math.ceil(((size ?? 0) * this._k) / this._scale)
    return [across || !this.min_height ? natural : Math.min(this.min_height, natural), natural, -1, -1]
  }

  vfunc_snapshot(snapshot: Gtk.Snapshot): void {
    this._texture ??= this._paint()
    const native = this.get_native()
    if (!this._texture || !native) return
    const scale = this._scale
    const { width, height } = this._texture
    const [, origin] = this.compute_point(native, new Graphene.Point({ x: 0, y: 0 }))
    const [left, top] = native.get_surface_transform()
    /** Device pixels from the widget's own origin to `at`, so that it ends on a whole one of the surface. */
    const whole = (at: number, offset: number) => Math.round(at + offset * scale) - offset * scale
    const rect = new Graphene.Rect()
    rect.init(
      whole((this.get_width() * scale - width) / 2, origin.x + left),
      whole(this.get_height() * scale - height, origin.y + top),
      width,
      height,
    )
    // In device pixels: a scaled texture is first drawn at one pixel per unit, which in logical units blurs it.
    snapshot.scale(1 / scale, 1 / scale)
    snapshot.append_scaled_texture(this._texture, Gsk.ScalingFilter.NEAREST, rect)
  }

  private get _k(): number {
    return Math.max(1, Math.floor(this._scale))
  }

  private _remeasure(): void {
    this.repaint()
    this.queue_resize()
  }

  private _paint(): Gdk.Texture | null {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!this._image || !ctx) return null
    canvas.width = this._image.width * this._k
    canvas.height = this._image.height * this._k
    this._image.paint(ctx, this._k)
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const bytes = new GLib.Bytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    return Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, bytes, width * 4)
  }
}

GObject.type_ensure(PixelPicture.$gtype)
