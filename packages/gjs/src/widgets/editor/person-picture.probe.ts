/** The widget half of `person-picture.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until, watched } from '@pixelrpg/engine/until'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import type { ThingChoice } from './thing-picker.model.ts'
import { personPickerRow } from './person-picker-row.ts'

/** What the row "Who" asks for in width and height, before and after a drawing of `width` × `height` px is in it. */
export async function personRowSize(width: number, height: number): Promise<number[][]> {
  Adw.init()
  const pixels = new GLib.Bytes(new Uint8Array(width * height * 4).fill(200))
  const texture = Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, pixels, width * 4)
  const sprites = [{ id: 0, col: 0, row: 0 }]
  const image = { id: 'main', path: 'drawing.png', type: 'image' }
  const data = {
    version: '1.0.0',
    name: 'Drawing',
    image,
    id: 'drawing',
    columns: 1,
    rows: 1,
    spriteWidth: width,
    spriteHeight: height,
    sprites,
  }
  const folder = GLib.Dir.make_tmp('person-XXXXXX')
  texture.save_to_png(`${folder}/drawing.png`)
  GLib.file_set_contents(`${folder}/drawing.json`, JSON.stringify(data))
  const sheet = await GdkSpriteSetResource.fromPath(`${folder}/drawing.json`)
  for (const file of ['drawing.png', 'drawing.json']) GLib.unlink(`${folder}/${file}`)
  GLib.rmdir(folder)
  const visual = { type: 'visual', spriteSetId: 'drawing', spriteId: 0 }
  const placements = [{ entityId: 'mia', label: 'Mia', visual }] as unknown as ThingChoice[]
  const pictureSheet = watched(async () => sheet)
  const { row } = personPickerRow({ placements, pictureSheet }, 'talked-to', 'mia', () => {})
  const size = () => [Gtk.Orientation.HORIZONTAL, Gtk.Orientation.VERTICAL].map((way) => row.measure(way, -1)[0])
  const before = size()
  // Then the picture is in the row.
  await until(pictureSheet.isAnswered)
  if (!sheet.getSprite(0)) throw new Error('the drawing is not there')
  return [before, size()]
}
