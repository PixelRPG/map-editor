import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import type { MapData, MapReference, SpriteSetData } from '@pixelrpg/engine'

import { deletedPartsDisk } from './deleted-parts.disk.ts'
import { DAY_MS, type DeletedMap, type DeletedPart, type DeletedSheet, partId } from './deleted-parts.ts'
import { KeptGames } from './kept-games.ts'

const DISK = deletedPartsDisk()

const newGame = () => {
  const game = `${GLib.dir_make_tmp('pixelrpg-deleted-XXXXXX')}/game-project.json`
  GLib.file_set_contents(game, JSON.stringify({ id: GLib.uuid_string_random(), name: 'Forest' }))
  return game
}

/** As they were filed before a game was known by more than its path. */
function fileByPath(game: string, { kind: _kind, ...map }: DeletedMap): void {
  const mark = (text: string) => GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, text, -1)?.slice(0, 16)
  const dir = `${GLib.get_user_data_dir()}/pixelrpg/deleted-maps/${mark(GLib.path_get_dirname(game))}`
  GLib.mkdir_with_parents(dir, 0o700)
  GLib.file_set_contents(`${dir}/${mark(map.reference.id)}.json`, JSON.stringify(map))
}

const deleted = (id: string, deletedAt = Date.now()): DeletedMap => ({
  kind: 'map',
  reference: { id, path: `./maps/${id}.json` } as MapReference,
  mapData: {
    id,
    name: id,
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 2,
    rows: 2,
    spriteSets: [],
    layers: [{ id: 'l', name: 'Ground', visible: true, sprites: [] }],
  } as unknown as MapData,
  followedBy: ['cave'],
  wasLedTo: true,
  deletedAt,
})

const PICTURE = new Uint8Array([0, 200, 13, 10, 255])

const sheet = (id: string, deletedAt = Date.now()): DeletedSheet => ({
  kind: 'sheet',
  sheet: { id, name: id, version: '1.0.0' } as unknown as SpriteSetData,
  onMaps: ['cave'],
  deletedAt,
})

/** The folder with what is kept of `game`. */
const folderOf = (game: string) => `${new KeptGames().find(game)}/deleted-maps`

const filesIn = (dir: string) => {
  const names: string[] = []
  if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return names
  const list = GLib.Dir.open(dir, 0)
  for (let name = list.read_name(); name; name = list.read_name()) names.push(name)
  list.close()
  return names
}

export default async () => {
  await on('Gjs', async () => {
    await describe('what was deleted, on disk', async () => {
      const idsOf = (game: string, now = Date.now()) => DISK.read(game, now).map(partId)

      await it('are there the next time, for their own game only', async () => {
        const game = newGame()
        const forest = deleted('forest')
        DISK.write(game, forest)
        expect(DISK.read(game, Date.now())).toStrictEqual([forest])
        expect(idsOf(newGame())).toStrictEqual([])
        DISK.remove(game, 'map', 'forest')
        expect(idsOf(game)).toStrictEqual([])
      })

      await it('come back also when they have something of a newer app', async () => {
        const game = newGame()
        const forest = deleted('forest')
        const unread = [{ list: 'zones' as const, index: 0, entry: { id: 'pond', shape: 'circle' } }]
        DISK.write(game, { ...forest, mapData: { ...forest.mapData, unread } })
        expect(DISK.read(game, Date.now()).map((part) => part.kind === 'map' && part.mapData.unread)).toStrictEqual([
          unread,
        ])
      })

      await it('go after a month, of every game', async () => {
        const game = newGame()
        DISK.write(game, deleted('forest'))
        expect(idsOf(newGame(), Date.now() + 31 * DAY_MS)).toStrictEqual([])
        expect(idsOf(game)).toStrictEqual([])
      })

      await it('are not those of a game that was in this folder before', async () => {
        const game = newGame()
        DISK.write(game, deleted('forest'))
        GLib.file_set_contents(game, JSON.stringify({ id: 'another', name: 'Forest' }))
        expect(idsOf(game)).toStrictEqual([])
      })

      await it('are there after the folder of the game was renamed', async () => {
        const game = newGame()
        DISK.write(game, deleted('forest'))
        const dir = GLib.path_get_dirname(game)
        GLib.rename(dir, `${dir}-renamed`)
        expect(idsOf(`${dir}-renamed/game-project.json`)).toStrictEqual(['forest'])
      })

      await it('are found where they were filed by the path of the game, and move', async () => {
        const game = newGame()
        fileByPath(game, deleted('forest', Date.now() + 1000))
        fileByPath(game, deleted('of the game before', Date.now() - DAY_MS))
        expect(idsOf(game)).toStrictEqual(['forest'])
        const dir = GLib.path_get_dirname(game)
        GLib.rename(dir, `${dir}-renamed`)
        expect(idsOf(`${dir}-renamed/game-project.json`)).toStrictEqual(['forest'])
      })

      await it('has people and items beside the maps, also with the same id', async () => {
        const game = newGame()
        const flag: DeletedPart = {
          kind: 'flag',
          flag: { id: 'forest', name: 'Lit', kind: 'yes-no', initial: false, scope: 'game' },
          deletedAt: Date.now(),
        }
        DISK.write(game, flag)
        DISK.write(game, deleted('forest'))
        DISK.remove(game, 'map', 'forest')
        expect(DISK.read(game, Date.now())).toStrictEqual([flag])
      })

      await it('does not grow for ever: the oldest go, and never the last one', async () => {
        const game = newGame()
        const size = JSON.stringify(deleted('a')).length
        const disk = deletedPartsDisk(new KeptGames(), { maxBytes: size * 2 + 10 })
        for (const id of ['a', 'b', 'c']) {
          disk.write(game, deleted(id))
          // Their files are told apart by their time.
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        expect(idsOf(game).sort()).toStrictEqual(['b', 'c'])
        deletedPartsDisk(new KeptGames(), { maxBytes: 1 }).write(game, deleted('d'))
        expect(idsOf(game)).toStrictEqual(['d'])
      })

      await it('a sheet has its picture beside it, and both go together', async () => {
        const game = newGame()
        DISK.write(game, sheet('trees'), PICTURE)
        expect(DISK.read(game, Date.now()).map(partId)).toStrictEqual(['trees'])
        expect([...(DISK.readPicture(game, 'sheet', 'trees') ?? [])]).toStrictEqual([...PICTURE])
        expect(filesIn(folderOf(game)).length).toBe(2)
        DISK.remove(game, 'sheet', 'trees')
        expect(filesIn(folderOf(game))).toStrictEqual([])
        DISK.write(game, sheet('trees'), PICTURE)
        const dir = folderOf(game)
        DISK.read(newGame(), Date.now() + 31 * DAY_MS)
        expect(filesIn(dir)).toStrictEqual([])
      })

      await it('a part written again goes when its delete is old, not when it was written', async () => {
        const game = newGame()
        const now = Date.now()
        DISK.write(game, sheet('trees', now - 20 * DAY_MS), PICTURE)
        const dir = folderOf(game)
        DISK.read(newGame(), now + 9 * DAY_MS)
        expect(filesIn(dir).length).toBe(2)
        DISK.read(newGame(), now + 11 * DAY_MS)
        expect(filesIn(dir)).toStrictEqual([])
      })

      await it('a sheet without its picture is not offered, nor a picture alone', async () => {
        const game = newGame()
        for (const id of ['trees', 'rocks']) DISK.write(game, sheet(id), PICTURE)
        const dir = folderOf(game)
        const [picture] = filesIn(dir).filter((name) => name.endsWith('.picture'))
        const [other] = filesIn(dir).filter((name) => name.endsWith('.json') && !name.startsWith(picture.slice(0, 16)))
        for (const name of [picture, other]) GLib.unlink(`${dir}/${name}`)
        expect(idsOf(game)).toStrictEqual([])
      })

      await it('pictures count, too, for what one game may take', async () => {
        const game = newGame()
        const picture = new Uint8Array(4000)
        const disk = deletedPartsDisk(new KeptGames(), { maxBytes: 9000 })
        disk.write(game, deleted('forest'))
        for (const id of ['a', 'b', 'c']) {
          // Their files are told apart by their time.
          await new Promise((resolve) => setTimeout(resolve, 20))
          disk.write(game, sheet(id), picture)
        }
        expect(idsOf(game).sort()).toStrictEqual(['b', 'c'])
        expect(filesIn(folderOf(game)).length).toBe(4)
      })

      await it('one that is broken does not hide the others, and no name leads out of the folder', async () => {
        const game = newGame()
        DISK.write(game, deleted('../../../../forest'))
        DISK.write(game, { ...deleted('cave'), mapData: {} as MapData })
        expect(idsOf(game)).toStrictEqual(['../../../../forest'])
      })
    })
  })
}
