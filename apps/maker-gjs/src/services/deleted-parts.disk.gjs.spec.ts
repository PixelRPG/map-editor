import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import type { MapData, MapReference } from '@pixelrpg/engine'

import { deletedPartsDisk } from './deleted-parts.disk.ts'
import { DAY_MS, type DeletedMap, type DeletedPart, partId } from './deleted-parts.ts'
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

      await it('one that is broken does not hide the others, and no name leads out of the folder', async () => {
        const game = newGame()
        DISK.write(game, deleted('../../../../forest'))
        DISK.write(game, { ...deleted('cave'), mapData: {} as MapData })
        expect(idsOf(game)).toStrictEqual(['../../../../forest'])
      })
    })
  })
}
