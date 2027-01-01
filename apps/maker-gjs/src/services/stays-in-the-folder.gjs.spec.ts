/**
 * A game from somebody else whose folders and files are links: nothing they
 * lead to is written or deleted. On a real disk. GJS only: the node target
 * stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { afterEach, describe, expect, it, on } from '@gjsify/unit'
import type { SpriteSetData } from '@pixelrpg/engine'

import { putLeftOversAway } from './left-over-files.ts'
import { bytes, contentsOf, gameWithLinks, join, NEVER_USED, put, removeGames, sheet } from './linked-game.test-data.ts'
import { asPng } from './png-file.ts'

const isLink = (path: string) => GLib.file_test(path, GLib.FileTest.IS_SYMLINK)
const LONG_AGO = 40 * 24 * 60 * 60

type Game = Awaited<ReturnType<typeof gameWithLinks>>

const importSheet = async ({ store, root, png }: Game) => {
  put(join(root, 'pack', 'new.png'), png)
  put(join(root, 'pack', 'LICENSE.txt'), 'free')
  const data = { ...sheet('new'), properties: { licenseFile: 'LICENSE.txt' } } as SpriteSetData
  put(join(root, 'pack', 'new.json'), data)
  await store.comingSheets.addPack(
    { id: 'new', name: 'New', credit: { id: 'new', name: 'New' } } as never,
    join(root, 'pack', 'new.json'),
    null,
  )
}

/** Not the picture that is there. */
const THEIRS = 'R0lGODlhAQABAIAAAP8AAAAAACwAAAAAAQABAAACAkQBADs='

const theirSheet = ({ store }: Game, id: string) => {
  const imageBase64 = GLib.base64_encode(asPng(GLib.base64_decode(THEIRS)))
  return store.comingSheets.receive({ data: { ...sheet(id), name: 'From Tom' }, imageBase64 } as never)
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
    edit: ({ store }) => [
      store.maps.renameMap('room', 'Hall'),
      store.maps.createMap('Cave', { columns: 4, rows: 4 } as never),
    ],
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
        removeGames()
      })

      for (const { name, linked, edit, says } of EDITS) {
        for (const path of linked) {
          await it(`keeps ${name} inside, with a link at ${path}`, async () => {
            const of = await gameWithLinks({ linked: [path] })
            await edit(of)
            expect(contentsOf(of.outside)).toStrictEqual(of.before)
            if (says) expect(of.notices).toContain(says)
          })
        }
      }

      await it('is saved as ever when only the whole folder is behind a link', async () => {
        const of = await gameWithLinks({ throughLink: true })
        const { store, dir } = of
        store.sheets.renameSpriteSet('tiles', 'Ground')
        store.maps.renameMap('room', 'Hall')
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
          'spritesets/tiles.txt',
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
