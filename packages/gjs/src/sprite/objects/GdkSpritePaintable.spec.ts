import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'
import { describe, expect, it } from '@gjsify/unit'

import { GdkSpritePaintable } from './GdkSpritePaintable.ts'

function texture(): Gdk.Texture {
  const bytes = new GLib.Bytes(new Uint8Array(4 * 4 * 4))
  return Gdk.MemoryTexture.new(4, 4, Gdk.MemoryFormat.R8G8B8A8, bytes, 16)
}

/** Two cells of 2 × 2 beside each other: 10 20 and 30 40 in red, from left to right. */
function twoCells(): Gdk.Texture {
  const row = [10, 20, 30, 40].flatMap((red) => [red, 0, 0, 255])
  return Gdk.MemoryTexture.new(4, 2, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(new Uint8Array([...row, ...row])), 16)
}

/** The red of the upper row when `paintable` is drawn `width` wide and 2 high. */
function drawnRow(paintable: GdkSpritePaintable, width: number): number[] {
  const snapshot = Gtk.Snapshot.new()
  paintable.snapshot(snapshot, width, 2)
  const node = snapshot.to_node()
  if (!node) return []
  const renderer = Gsk.CairoRenderer.new()
  renderer.realize(null)
  const area = new Graphene.Rect()
  area.init(0, 0, width, 2)
  const downloader = Gdk.TextureDownloader.new(renderer.render_texture(node, area))
  downloader.set_format(Gdk.MemoryFormat.R8G8B8A8)
  const [bytes] = downloader.download_bytes()
  renderer.unrealize()
  const data = bytes.get_data() ?? new Uint8Array()
  return Array.from({ length: width }, (_, x) => data[x * 4])
}

export default async () => {
  await describe('GdkSpritePaintable, turned round', async () => {
    await it('draws its own cell from right to left, in the same place', async () => {
      const options = { keepAspectRatio: true }
      const drawn = new GdkSpritePaintable(twoCells(), 2, 0, 2, 2, options)
      expect(drawnRow(drawn, 2)).toStrictEqual([30, 40])
      const turned = new GdkSpritePaintable(twoCells(), 2, 0, 2, 2, { ...options, mirrored: true })
      expect(drawnRow(turned, 2)).toStrictEqual([40, 30])
      expect(drawnRow(turned, 4)).toStrictEqual([0, 40, 30, 0])
    })

    await it('turns round with the next frame', async () => {
      const sheet = twoCells()
      const paintable = new GdkSpritePaintable(sheet, 0, 0, 2, 2)
      paintable.setSource(sheet, 0, 0, 2, 2, true)
      expect(paintable.contentChanges).toBe(1)
      expect(drawnRow(paintable, 2)).toStrictEqual([20, 10])
    })
  })

  await describe('GdkSpritePaintable.setSource', async () => {
    await it('re-points one instance and invalidates its contents', async () => {
      const sheet = texture()
      const paintable = new GdkSpritePaintable(sheet, 0, 0, 2, 2, { keepAspectRatio: true })
      let invalidations = 0
      GObject.signal_connect(paintable, 'invalidate-contents', () => invalidations++)
      paintable.setSource(sheet, 2, 0, 2, 2)
      expect(invalidations).toBe(1)
      expect(paintable.contentChanges).toBe(1)
      expect(paintable.get_intrinsic_width()).toBe(2)
    })

    await it('does nothing when the source is unchanged', async () => {
      const sheet = texture()
      const paintable = new GdkSpritePaintable(sheet, 0, 0, 2, 2)
      paintable.setSource(sheet, 0, 0, 2, 2)
      expect(paintable.contentChanges).toBe(0)
    })

    await it('reports a size change', async () => {
      const sheet = texture()
      const paintable = new GdkSpritePaintable(sheet, 0, 0, 2, 2)
      let sizes = 0
      GObject.signal_connect(paintable, 'invalidate-size', () => sizes++)
      paintable.setSource(sheet, 0, 0, 2, 4)
      expect(sizes).toBe(1)
      expect(paintable.get_intrinsic_height()).toBe(4)
    })
  })
}
