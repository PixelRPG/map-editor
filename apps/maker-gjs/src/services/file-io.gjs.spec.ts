/** The project folder on a real disk, with links in it. GJS only: the node target stubs `gi`. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { pngSize } from '@pixelrpg/engine'

import { addFileInFolder, pathInFolder, readFileInFolder } from './file-io.ts'
import { asPng } from './png-file.ts'
import { DEFAULT_PROJECT_STORE_IO, deleteMapFile, mapPaths, writeMapData } from './project-store-persistence.ts'

const join = (...parts: string[]) => GLib.build_filenamev(parts)
const bytes = (text: string) => new TextEncoder().encode(text)
const put = (path: string, text: string) => {
  GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700)
  GLib.file_set_contents(path, text)
}
const link = (at: string, target: string) => Gio.File.new_for_path(at).make_symbolic_link(target, null)

/** `private.ogg` lies beside the game; `sounds/link.ogg` and the folder `away` lead there. */
function folders() {
  const root = GLib.Dir.make_tmp('files-in-folder-XXXXXX')
  const game = join(root, 'game')
  put(join(root, 'private.ogg'), 'private')
  put(join(game, 'sounds', 'own.ogg'), 'own')
  link(join(game, 'sounds', 'link.ogg'), join(root, 'private.ogg'))
  link(join(game, 'away'), root)
  return { root, game }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a picture for somebody else', async () => {
      await it('goes as a PNG, whatever kind was imported', async () => {
        const gif = GLib.base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
        const png = asPng(gif)
        expect(pngSize(png)).toStrictEqual({ width: 1, height: 1 })
        expect(asPng(png) === png).toBe(true)
        expect(asPng(bytes('no picture'))).toStrictEqual(bytes('no picture'))
      })
    })

    await describe('a file in the project folder', async () => {
      await it('is read when it lies there itself', async () => {
        const { root, game } = folders()
        expect(readFileInFolder(game, 'sounds/own.ogg', 100)).toStrictEqual(bytes('own'))
        expect(readFileInFolder(game, './sounds/own.ogg', 3)).toStrictEqual(bytes('own'))
        // The folder itself may be reached through a link.
        link(join(root, 'shortcut'), game)
        expect(readFileInFolder(join(root, 'shortcut'), 'sounds/own.ogg', 100)).toStrictEqual(bytes('own'))
      })

      await it('is not read through a link, from outside, when it is too large or no file', async () => {
        const { root, game } = folders()
        const paths = [
          'sounds/link.ogg',
          'away/private.ogg',
          '../private.ogg',
          join(root, 'private.ogg'),
          'sounds',
          'no',
        ]
        for (const path of paths) expect(readFileInFolder(game, path, 100)).toBeNull()
        expect(readFileInFolder(game, 'sounds/own.ogg', 2)).toBeNull()
        expect(pathInFolder(game, 'away/new.ogg')).toBeNull()
      })

      await it('of a map is neither written nor deleted behind a link, or as no map', async () => {
        const { root, game } = folders()
        const project = join(game, 'game-project.json')
        put(project, 'the game')
        put(join(root, 'private.json'), 'private')
        link(join(game, 'link.json'), join(root, 'private.json'))
        const map = {
          formatVersion: 1,
          id: 'm',
          name: 'M',
          tileWidth: 16,
          tileHeight: 16,
          columns: 1,
          rows: 1,
          layers: [],
        }
        const named = ['away/private.json', 'link.json', '../private.json', 'game-project.json', 'sounds/own.ogg']
        for (const path of named) {
          const paths = mapPaths(project, 'm', path)
          expect(writeMapData(DEFAULT_PROJECT_STORE_IO, project, paths.file, map as never)).toBe(false)
          deleteMapFile(DEFAULT_PROJECT_STORE_IO, paths)
        }
        expect(readFileInFolder(root, 'private.json', 100)).toStrictEqual(bytes('private'))
        expect(readFileInFolder(game, 'game-project.json', 100)).toStrictEqual(bytes('the game'))
        expect(readFileInFolder(game, 'sounds/own.ogg', 100)).toStrictEqual(bytes('own'))
      })

      await it('is added, but not through a link and never over another one', async () => {
        const { root, game } = folders()
        expect(addFileInFolder(game, 'ui/title.png', bytes('new'))).toBe(true)
        expect(readFileInFolder(game, 'ui/title.png', 100)).toStrictEqual(bytes('new'))
        for (const path of ['sounds/own.ogg', 'sounds/link.ogg', 'away/new.ogg', '../new.ogg']) {
          expect(addFileInFolder(game, path, bytes('evil'))).toBe(false)
        }
        expect(readFileInFolder(game, 'sounds/own.ogg', 100)).toStrictEqual(bytes('own'))
        expect(readFileInFolder(root, 'private.ogg', 100)).toStrictEqual(bytes('private'))
        expect(GLib.file_test(join(root, 'new.ogg'), GLib.FileTest.EXISTS)).toBe(false)
      })
    })
  })
}
