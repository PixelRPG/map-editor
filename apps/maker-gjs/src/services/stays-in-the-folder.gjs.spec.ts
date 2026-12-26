/**
 * A game from somebody else whose folders and files are links: nothing they
 * lead to is written or deleted. On a real disk. GJS only: the node target
 * stubs `gi`.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { afterEach, describe, expect, it, on } from '@gjsify/unit'
import { GameProjectResource, type SpriteSetData } from '@pixelrpg/engine'

import { putLeftOversAway } from './left-over-files.ts'
import { asPng } from './png-file.ts'
import type { LoadedProject } from './project-loader.ts'
import { removeTree } from './project-scaffold.ts'
import { ProjectStore } from './project-store.ts'

const join = (...parts: string[]) => GLib.build_filenamev(parts)
const isLink = (path: string) => GLib.file_test(path, GLib.FileTest.IS_SYMLINK)
const bytes = (text: string) => new TextEncoder().encode(text)
const put = (path: string, contents: object | Uint8Array | string) => {
  GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700)
  const isRaw = typeof contents === 'string' || contents instanceof Uint8Array
  GLib.file_set_contents(path, isRaw ? contents : JSON.stringify(contents))
}

const sheet = (id: string): SpriteSetData =>
  ({
    version: '1.0.0',
    id,
    name: id,
    image: { id: 'main', path: `${id}.png`, type: 'image' },
    ...{ spriteWidth: 1, spriteHeight: 1, columns: 1, rows: 1, sprites: [{ id: 0, col: 0, row: 0 }] },
  }) as SpriteSetData

const NEVER_USED = 'skin-0123456789abcdef.png'
const LONG_AGO = 40 * 24 * 60 * 60

/** Every file below `dir` and what is in it. */
function contentsOf(dir: string, below = ''): Record<string, string> {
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

let roots: string[] = []

/** A game in `game`; what `linked` names lies in `outside` instead, with a link in its place. */
async function game({ linked = [] as readonly string[], throughLink = false } = {}) {
  const root = GLib.Dir.make_tmp('stays-in-folder-XXXXXX')
  roots.push(root)
  const [dir, outside] = [join(root, 'game'), join(root, 'outside')]
  const png = asPng(GLib.base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'))
  const map = { formatVersion: 1, id: 'room', name: 'Room', columns: 1, rows: 1, tileWidth: 1, tileHeight: 1 }
  put(join(dir, 'maps', 'room.json'), { ...map, version: '1.0.0', layers: [], spriteSets: [] })
  put(join(dir, 'spritesets', 'tiles.json'), sheet('tiles'))
  put(join(dir, 'spritesets', 'tiles.png'), png)
  put(join(dir, 'sounds', 'mine.txt'), 'mine')
  put(join(dir, 'ui', NEVER_USED), png)
  put(join(dir, 'game-project.json'), {
    version: '1.0.0',
    id: 'theirs',
    name: 'Theirs',
    startup: { initialMapId: 'room' },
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

type Game = Awaited<ReturnType<typeof game>>

const importSheet = async ({ store, root, png }: Game) => {
  put(join(root, 'pack', 'new.png'), png)
  put(join(root, 'pack', 'LICENSE.txt'), 'free')
  const data = { ...sheet('new'), properties: { licenseFile: 'LICENSE.txt' } } as SpriteSetData
  put(join(root, 'pack', 'new.json'), data)
  await store.addStarterPack(
    { id: 'new', name: 'New', credit: { id: 'new', name: 'New' } } as never,
    join(root, 'pack', 'new.json'),
    null,
  )
}

/** Not the picture that is there. */
const THEIRS = 'R0lGODlhAQABAIAAAP8AAAAAACwAAAAAAQABAAACAkQBADs='

const theirSheet = ({ store }: Game, id: string) => {
  const imageBase64 = GLib.base64_encode(asPng(GLib.base64_decode(THEIRS)))
  return store.applyRemoteSpriteSetAdd({ data: { ...sheet(id), name: 'From Tom' }, imageBase64 } as never)
}

/** What the person does, by its name, and what the app says when it was refused. */
const EDITS: ReadonlyArray<{
  readonly name: string
  readonly linked: readonly string[]
  readonly edit: (of: Game) => unknown
  readonly says?: string
}> = [
  {
    name: 'a sheet that is renamed',
    linked: ['spritesets', 'spritesets/tiles.json'],
    edit: ({ store }) => store.sheets.renameSpriteSet('tiles', 'Ground'),
    says: 'sprite-set-save-failed',
  },
  { name: 'a sheet that is brought in', linked: ['spritesets'], edit: importSheet, says: 'image-copy-failed' },
  {
    name: 'a sheet that is deleted',
    linked: ['spritesets', 'spritesets/tiles.json', 'spritesets/tiles.png'],
    edit: ({ store }) => store.deleteSpriteSet('tiles'),
  },
  {
    name: 'a sheet that comes back',
    linked: ['spritesets', 'spritesets/tiles.png'],
    edit: ({ store }) => store.deleteSpriteSet('tiles')?.undo(),
  },
  {
    name: 'the picture of a sheet',
    linked: ['spritesets', 'spritesets/tiles.png'],
    edit: ({ store }) => store.sheets.putPictureBack('tiles', bytes('another')),
  },
  {
    name: 'a sheet from a friend',
    linked: ['spritesets', 'spritesets/tiles.json', 'spritesets/tiles.png'],
    edit: (of) => [theirSheet(of, 'tiles'), theirSheet(of, 'from-tom')],
    says: 'sprite-set-save-failed',
  },
  {
    name: 'a sound',
    linked: ['sounds'],
    edit: ({ store }) => store.addSound('sfx', 'bell.ogg', bytes('OggS bell')),
    says: 'sound-copy-failed',
  },
  {
    name: 'a window picture',
    linked: ['ui'],
    edit: ({ store, png }) => store.addSkinPicture(png),
  },
  {
    name: 'a title picture',
    linked: ['title'],
    edit: ({ store, png }) => store.addTitlePicture('Title', png),
  },
  {
    name: 'a map',
    linked: ['maps', 'maps/room.json'],
    edit: ({ store }) => [store.renameMap('room', 'Hall'), store.createMap('Cave', { columns: 4, rows: 4 } as never)],
  },
  {
    name: 'the project',
    linked: ['game-project.json'],
    edit: ({ store }) => store.renameProject('Mine'),
    says: 'project-save-failed',
  },
  {
    name: 'a file nothing uses',
    linked: ['ui', `ui/${NEVER_USED}`],
    edit: ({ dir }) => putLeftOversAway(dir, Date.now() / 1000 + LONG_AGO),
  },
]

export default async () => {
  await on('Gjs', async () => {
    await describe('a game with links that lead out of its folder', async () => {
      afterEach(() => {
        for (const root of roots) removeTree(root)
        roots = []
      })

      for (const { name, linked, edit, says } of EDITS) {
        for (const path of linked) {
          await it(`keeps ${name} inside, with a link at ${path}`, async () => {
            const of = await game({ linked: path === 'title' ? [] : [path] })
            if (path === 'title') Gio.File.new_for_path(join(of.dir, path)).make_symbolic_link(of.outside, null)
            await edit(of)
            expect(contentsOf(of.outside)).toStrictEqual(of.before)
            if (says) expect(of.notices).toContain(says)
          })
        }
      }

      await it('is saved as ever when only the whole folder is behind a link', async () => {
        const of = await game({ throughLink: true })
        const { store, dir } = of
        store.sheets.renameSpriteSet('tiles', 'Ground')
        store.renameMap('room', 'Hall')
        store.renameProject('Mine')
        expect(store.addSound('sfx', 'bell.ogg', bytes('OggS bell')) === null).toBe(false)
        await importSheet(of)
        store.deleteSpriteSet('new')
        expect(of.notices.filter((kind) => kind.endsWith('failed'))).toStrictEqual([])
        const files = Object.keys(contentsOf(dir))
        expect(files.filter((path) => path.startsWith('sounds/bell-')).length).toBe(1)
        expect(files.filter((path) => path.startsWith('spritesets/')).sort()).toStrictEqual([
          'spritesets/LICENSE.txt',
          'spritesets/tiles.json',
          'spritesets/tiles.png',
        ])
        const read = (path: string) => new TextDecoder().decode(GLib.file_get_contents(join(dir, path))[1])
        expect(JSON.parse(read('spritesets/tiles.json')).name).toBe('Ground')
        expect(JSON.parse(read('maps/room.json')).name).toBe('Hall')
        expect(JSON.parse(read('game-project.json')).name).toBe('Mine')
        expect(isLink(join(of.root, 'way'))).toBe(true)
      })
    })
  })
}
