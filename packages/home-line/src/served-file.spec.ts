import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it } from '@gjsify/unit'

import { readPage, servedFile } from './served-file.ts'

const bytesOf = (text: string) => new TextEncoder().encode(text)

export default async () => {
  await describe('a file that is served', async () => {
    await it('says what it is by its name, packed or not', async () => {
      expect(servedFile('main.js.gz', bytesOf('x')).type).toBe('text/javascript; charset=utf-8')
      expect(servedFile('main.js.gz', bytesOf('x')).isGzip).toBe(true)
      expect(servedFile('maps/A.JSON', bytesOf('x')).type).toBe('application/json')
      expect(servedFile('maps/A.JSON', bytesOf('x')).isGzip).toBe(false)
    })

    await it('is never taken for a page when nobody knows what it is', async () => {
      expect(servedFile('sounds/a.xhtml', bytesOf('x')).type).toBe('application/octet-stream')
    })
  })

  await describe('the page of an app', async () => {
    await it('is every file in its folder, by the name a browser asks for', async () => {
      const folder = GLib.Dir.make_tmp('page-XXXXXX')
      const write = (path: string) => {
        const file = Gio.File.new_for_path(GLib.build_filenamev([folder, path]))
        GLib.mkdir_with_parents(file.get_parent()?.get_path() ?? '', 0o700)
        file.replace_contents(bytesOf(path), null, false, Gio.FileCreateFlags.NONE, null)
      }
      for (const path of ['index.html.gz', 'sounds/step.ogg']) write(path)
      const page = readPage(folder)
      expect([...page.keys()].sort().join()).toBe('index.html,sounds/step.ogg')
      expect(new TextDecoder().decode(page.get('sounds/step.ogg')?.bytes.toArray())).toBe('sounds/step.ogg')
    })
  })
}
