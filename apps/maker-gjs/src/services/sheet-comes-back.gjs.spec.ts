/**
 * A deleted sheet and its picture on a real disk, through the end of the app.
 * GJS only: the node target stubs `gi`.
 */

import GLib from '@girs/glib-2.0'
import { afterEach, describe, expect, it, on } from '@gjsify/unit'
import { GameProjectResource, type MapData, type SpriteSetData } from '@pixelrpg/engine'

import { deletedPartsDisk } from './deleted-parts.disk.ts'
import { DeletedParts, partId } from './deleted-parts.ts'
import { deletedOn, deletedPartName } from './deleted-pages.ts'
import { asPng } from './png-file.ts'
import type { LoadedProject } from './project-loader.ts'
import { removeTree } from './project-scaffold.ts'
import { ProjectStore } from './project-store.ts'
import { bringItsSheetsBack } from './sheet-comes-back.ts'

const join = (...parts: string[]) => GLib.build_filenamev(parts)
const put = (path: string, contents: object | Uint8Array) => {
  GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700)
  GLib.file_set_contents(path, contents instanceof Uint8Array ? contents : JSON.stringify(contents))
}
const PNG = () => asPng(GLib.base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'))

const sheet = (id: string): SpriteSetData =>
  ({
    version: '1.0.0',
    id,
    name: 'Trees',
    image: { id: 'main', path: `${id}.png`, type: 'image' },
    ...{ spriteWidth: 1, spriteHeight: 1, columns: 1, rows: 1, sprites: [{ id: 0, col: 0, row: 0 }] },
  }) as SpriteSetData

let roots: string[] = []

/** Two maps have the sheet; only the cave has a tile of it. */
function newGame(): string {
  const dir = GLib.Dir.make_tmp('sheet-comes-back-XXXXXX')
  roots.push(dir)
  const spriteSets = [{ id: 'trees', path: '../spritesets/trees.json', type: 'spriteset', firstGid: 1 }]
  const map = { version: '1.0.0', formatVersion: 1, columns: 1, rows: 1, tileWidth: 1, tileHeight: 1, spriteSets }
  const ground = { id: 'ground', name: 'Ground', visible: true, sprites: [] as object[] }
  put(join(dir, 'maps', 'room.json'), { ...map, id: 'room', name: 'Room', layers: [ground] })
  const tile = { x: 0, y: 0, spriteSetId: 'trees', spriteId: 0 }
  put(join(dir, 'maps', 'cave.json'), { ...map, id: 'cave', name: 'Cave', layers: [{ ...ground, sprites: [tile] }] })
  put(join(dir, 'spritesets', 'trees.json'), sheet('trees'))
  put(join(dir, 'spritesets', 'trees.png'), PNG())
  put(join(dir, 'game-project.json'), {
    version: '1.0.0',
    id: GLib.uuid_string_random(),
    name: 'Wood',
    startup: { initialMapId: 'room' },
    maps: ['room', 'cave'].map((id) => ({ id, name: id, path: `./maps/${id}.json`, type: 'map' })),
    spriteSets: [{ id: 'trees', path: './spritesets/trees.json', type: 'spriteset', firstGid: 1 }],
  })
  return dir
}

/** The game as the app has it after a start. */
async function open(dir: string) {
  const resource = new GameProjectResource(join(dir, 'game-project.json'), { preloadAllMaps: true })
  await resource.load()
  const store = new ProjectStore(undefined, new DeletedParts(deletedPartsDisk()))
  store.setProject({ resource, projectPath: resource.path } as unknown as LoadedProject)
  return store
}

const offered = (store: ProjectStore) => deletedOn(store, 'graphics').map(partId)
const sheets = (store: ProjectStore) => store.data?.spriteSets?.map(({ id }) => id)
const theMap = (store: ProjectStore, id: string) => store.mapDatas().find((map) => map.id === id) as MapData
const sheetsOf = (store: ProjectStore, id: string) => theMap(store, id).spriteSets?.map((ref) => ref.id)
const pictureIn = (dir: string, id: string) => {
  const path = join(dir, 'spritesets', `${id}.png`)
  return GLib.file_test(path, GLib.FileTest.EXISTS) ? [...GLib.file_get_contents(path)[1]] : null
}

/** The cave and then the sheet are deleted, and the app is closed. */
async function deleted() {
  const dir = newGame()
  const store = await open(dir)
  store.maps.removeMap('cave')
  store.deleteSpriteSet('trees')
  return dir
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a deleted sheet', async () => {
      afterEach(() => {
        for (const root of roots) removeTree(root)
        roots = []
      })

      await it('comes back with its picture and on its map, after the app was closed', async () => {
        const dir = await deleted()
        expect(pictureIn(dir, 'trees')).toBe(null)
        const store = await open(dir)
        expect(offered(store)).toStrictEqual(['trees'])
        expect(await store.comingSheets.bringBack('trees')).toBe('trees')
        expect(pictureIn(dir, 'trees')).toStrictEqual([...PNG()])
        expect(store.resource?.spriteSets.get('trees')?.data.name).toBe('Trees')
        const again = await open(dir)
        for (const now of [store, again]) {
          expect([offered(now), sheets(now), sheetsOf(now, 'room')]).toStrictEqual([[], ['trees'], ['trees']])
        }
        expect(await store.comingSheets.bringBack('trees')).toBe(null)
      })

      await it('is not listed any more once the message took it back', async () => {
        const dir = newGame()
        const store = await open(dir)
        store.maps.removeMap('cave')
        const offer = store.deleteSpriteSet('trees')
        expect(offered(store)).toStrictEqual(['trees'])
        offer?.undo()
        expect([store.deleted.list('sheet').length, offered(await open(dir))]).toStrictEqual([0, []])
      })

      await it('is not kept when only "Add" was taken back', async () => {
        const store = await open(newGame())
        store.maps.removeMap('cave')
        expect(store.deleteSpriteSet('trees', { isUndo: true })).not.toBe(null)
        expect(offered(store)).toStrictEqual([])
      })

      await it('leaves its id to no other, for a map that is deleted still names it', async () => {
        const store = await open(await deleted())
        const added = await store.comingSheets.import({ data: sheet('trees'), sourcePath: '', image: PNG() } as never)
        expect(added?.id).toBe('trees-2')
      })

      await it('comes back beside a pack that has its id by now, and can be told from it', async () => {
        const dir = await deleted()
        const store = await open(dir)
        const data = { ...sheet('trees'), columns: 1, author: 'Somebody' } as SpriteSetData
        await store.comingSheets.import({ data, sourcePath: '', image: PNG() } as never, { isPack: true })
        expect(await store.comingSheets.bringBack('trees')).toBe('trees-2')
        expect(sheets(store)).toStrictEqual(['trees', 'trees-2'])
        const names = ['trees', 'trees-2'].map((id) => store.resource?.spriteSets.get(id)?.data.name)
        expect(names).toStrictEqual(['Trees', 'Trees 2'])
        expect(pictureIn(dir, 'trees-2')).toStrictEqual([...PNG()])
        expect(offered(await open(dir))).toStrictEqual([])
      })

      await it('stays in the list when it cannot be written', async () => {
        const dir = await deleted()
        const store = await open(dir)
        removeTree(join(dir, 'spritesets'))
        // A file where the folder should be.
        put(join(dir, 'spritesets'), new Uint8Array([1]))
        const notices: string[] = []
        store.on('notice', ({ kind }) => notices.push(kind))
        expect(await store.comingSheets.bringBack('trees')).toBe(null)
        expect([offered(store), sheets(store), notices]).toStrictEqual([['trees'], [], ['sprite-set-save-failed']])
      })

      await it('comes along with the map that is full of it', async () => {
        const dir = await deleted()
        const store = await open(dir)
        const [cave] = deletedOn(store, 'maps')
        expect(deletedPartName(deletedOn(store, 'graphics')[0], store)).toBe('Trees')
        expect(await bringItsSheetsBack(store, cave)).toBe(true)
        expect(store.maps.bringMapBack('cave')?.tiles).toBe(0)
        const again = await open(dir)
        expect([sheets(again), sheetsOf(again, 'cave'), offered(again)]).toStrictEqual([['trees'], ['trees'], []])
        expect(theMap(again, 'cave').layers[0].sprites?.length).toBe(1)
      })

      await it('stays away when the map only had it in its list', async () => {
        const store = await open(await deleted())
        const [cave] = deletedOn(store, 'maps')
        if (cave.kind !== 'map') throw new Error('no map')
        const mapData = { ...cave.mapData, layers: [] }
        await bringItsSheetsBack(store, { ...cave, mapData })
        expect(sheets(store)).toStrictEqual([])
      })
    })
  })
}
