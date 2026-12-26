import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import type { MapData, MapReference } from '@pixelrpg/engine'

import { DELETED_MAPS_DISK as DISK } from './deleted-maps.disk.ts'
import { DAY_MS, type DeletedMap } from './deleted-maps.ts'

const newGame = () => `${GLib.dir_make_tmp('pixelrpg-deleted-XXXXXX')}/game-project.json`

const deleted = (id: string, deletedAt = Date.now()): DeletedMap => ({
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
    await describe('deleted maps on disk', async () => {
      const idsOf = (game: string, now = Date.now()) => DISK.read(game, now).map(({ reference }) => reference.id)

      await it('are there the next time, for their own game only', async () => {
        const game = newGame()
        const forest = deleted('forest')
        DISK.write(game, forest)
        expect(DISK.read(game, Date.now())).toStrictEqual([forest])
        expect(idsOf(newGame())).toStrictEqual([])
        DISK.remove(game, 'forest')
        expect(idsOf(game)).toStrictEqual([])
      })

      await it('come back also when they have something of a newer app', async () => {
        const game = newGame()
        const forest = deleted('forest')
        const unread = [{ list: 'zones' as const, index: 0, entry: { id: 'pond', shape: 'circle' } }]
        DISK.write(game, { ...forest, mapData: { ...forest.mapData, unread } })
        expect(DISK.read(game, Date.now()).map(({ mapData }) => mapData.unread)).toStrictEqual([unread])
      })

      await it('go after a month, of every game', async () => {
        const game = newGame()
        DISK.write(game, deleted('forest'))
        expect(idsOf(newGame(), Date.now() + 31 * DAY_MS)).toStrictEqual([])
        expect(idsOf(game)).toStrictEqual([])
      })

      await it('are not those of a game that was in this folder before', async () => {
        const game = newGame()
        DISK.write(game, deleted('forest', Date.now() - DAY_MS))
        expect(idsOf(game)).toStrictEqual([])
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
