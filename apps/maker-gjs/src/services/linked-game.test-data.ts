/** A game on a real disk with links in it, for the specs of what may be written there and what may be sent. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { GameProjectResource, type SpriteSetData } from '@pixelrpg/engine'
import { textureOf } from '@pixelrpg/gjs/drawing-picture'

import { asPng } from './png-file.ts'
import type { LoadedProject } from './project-loader.ts'
import { removeTree } from './project-scaffold.ts'
import { ProjectStore } from './project-store.ts'

export const join = (...parts: string[]) => GLib.build_filenamev(parts)
export const bytes = (text: string) => new TextEncoder().encode(text)
/** A file with the folders above it. */
export const put = (path: string, contents: object | Uint8Array | string) => {
  GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700)
  const isRaw = typeof contents === 'string' || contents instanceof Uint8Array
  GLib.file_set_contents(path, isRaw ? contents : JSON.stringify(contents))
}

/** A picture like no other of its size. */
function picture(width: number, height: number): Uint8Array {
  const data = Uint8Array.from({ length: width * height * 4 }, (_, at) => (at % 4 === 3 ? 255 : (at * width) % 256))
  return textureOf({ data, width, height }).save_to_png_bytes().get_data() as Uint8Array
}

/** A sheet with one tile. */
export const sheet = (id: string): SpriteSetData =>
  ({
    version: '1.0.0',
    id,
    name: id,
    image: { id: 'main', path: `${id}.png`, type: 'image' },
    ...{ spriteWidth: 1, spriteHeight: 1, columns: 1, rows: 1, sprites: [{ id: 0, col: 0, row: 0 }] },
  }) as SpriteSetData

/** A file of the app that nothing names. */
export const NEVER_USED = 'skin-0123456789abcdef.png'

/** Every file below `dir` and what is in it. */
export function contentsOf(dir: string, below = ''): Record<string, string> {
  const list = Gio.File.new_for_path(join(dir, below)).enumerate_children(
    'standard::name,standard::type',
    Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
    null,
  )
  const found: Record<string, string> = {}
  for (let info = list.next_file(null); info; info = list.next_file(null)) {
    const path = join(below, info.get_name())
    if (info.get_file_type() === Gio.FileType.DIRECTORY) Object.assign(found, contentsOf(dir, path))
    else found[path] = GLib.base64_encode(GLib.file_get_contents(join(dir, path))[1])
  }
  list.close(null)
  return found
}

const roots: string[] = []

/** Delete every {@link gameWithLinks} there was. */
export function removeGames(): void {
  for (const root of roots.splice(0)) removeTree(root)
}

/** A game in `game`; what `linked` names lies in `outside` instead, with a link in its place. */
export async function gameWithLinks({ linked = [] as readonly string[], throughLink = false } = {}) {
  const root = GLib.Dir.make_tmp('stays-in-folder-XXXXXX')
  roots.push(root)
  const [dir, outside] = [join(root, 'game'), join(root, 'outside')]
  const png = asPng(GLib.base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'))
  put(join(dir, 'spritesets', 'tiles.txt'), 'who drew the tiles')
  put(join(dir, 'sounds', 'bell.ogg'), 'OggS bell')
  put(join(dir, 'title', 'title.png'), picture(3, 2))
  put(join(dir, 'ui', 'windows.png'), picture(144, 40))
  const map = { formatVersion: 1, id: 'room', name: 'Room', columns: 1, rows: 1, tileWidth: 1, tileHeight: 1 }
  put(join(dir, 'maps', 'room.json'), { ...map, version: '1.0.0', layers: [], spriteSets: [] })
  put(join(dir, 'spritesets', 'tiles.json'), { ...sheet('tiles'), properties: { licenseFile: 'tiles.txt' } })
  put(join(dir, 'spritesets', 'tiles.png'), png)
  put(join(dir, 'sounds', 'mine.txt'), 'mine')
  put(join(dir, 'ui', NEVER_USED), png)
  put(join(dir, 'game-project.json'), {
    version: '1.0.0',
    id: 'theirs',
    name: 'Theirs',
    startup: { initialMapId: 'room', title: { image: { id: 'title', type: 'image', path: 'title/title.png' } } },
    sounds: [{ id: 'bell', name: 'Bell', kind: 'sfx', path: 'sounds/bell.ogg' }],
    ui: { skin: { base: 'plain', image: { id: 'windows', type: 'image', path: 'ui/windows.png' } } },
    maps: [{ id: 'room', name: 'Room', path: './maps/room.json', type: 'map' }],
    spriteSets: [{ id: 'tiles', path: './spritesets/tiles.json', type: 'spriteset', firstGid: 1 }],
  })
  GLib.mkdir_with_parents(outside, 0o700)
  for (const path of linked) {
    const target = join(outside, path.replaceAll('/', '-'))
    Gio.File.new_for_path(join(dir, path)).move(Gio.File.new_for_path(target), Gio.FileCopyFlags.NONE, null, null)
    Gio.File.new_for_path(join(dir, path)).make_symbolic_link(target, null)
  }
  const way = join(root, 'way')
  if (throughLink) Gio.File.new_for_path(way).make_symbolic_link(dir, null)
  const opened = throughLink ? way : dir
  const resource = new GameProjectResource(join(opened, 'game-project.json'), { preloadAllMaps: true })
  await resource.load()
  const store = new ProjectStore()
  store.setProject({ resource, projectPath: resource.path } as unknown as LoadedProject)
  const notices: string[] = []
  store.on('notice', ({ kind }) => notices.push(kind))
  return { root, dir, outside, store, png, notices, before: contentsOf(outside) }
}
