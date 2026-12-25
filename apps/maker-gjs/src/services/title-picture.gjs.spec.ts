import GdkPixbuf from '@girs/gdkpixbuf-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'
import { pngSize } from '@pixelrpg/engine'

import { titlePicture } from './title-picture.ts'

export default async () => {
  await describe('a picture for the title page', async () => {
    if (typeof (globalThis as { imports?: unknown }).imports === 'undefined') {
      await it.skip('needs GJS: read a picture file')
      return
    }
    const dir = GLib.dir_make_tmp('pixelrpg-title-XXXXXX')
    const save = (name: string, width: number, height: number, kind: string) => {
      const path = `${dir}/${name}`
      const picture = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, width, height)
      picture?.fill(0x336699ff)
      picture?.savev(path, kind, [], [])
      return path
    }

    await it('is a PNG no larger than a screen, whatever was chosen', async () => {
      const files = [save('small.png', 40, 30, 'png'), save('photo.jpg', 4000, 3000, 'jpeg')]
      const sizes = files.map((path) => pngSize(titlePicture(path) ?? new Uint8Array()))
      expect(sizes).toStrictEqual([
        { width: 40, height: 30 },
        { width: 1920, height: 1440 },
      ])
      for (const path of files) GLib.unlink(path)
    })

    await it('is nothing when the file holds none', async () => {
      const path = `${dir}/words.png`
      GLib.file_set_contents(path, 'no picture')
      expect(titlePicture(path)).toBeNull()
      GLib.unlink(path)
      GLib.rmdir(dir)
    })
  })
}
