import { describe, expect, it } from '@gjsify/unit'

/** GJS is the only target with GTK; a node build stubs `gi://` and must never evaluate the widget. */
const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'

export default async () => {
  await describe('more tiles for a map', async () => {
    const probe = isGjs ? await import('./add-graphics-dialog.probe.ts') : null
    if (!probe?.hasDisplay()) {
      await it.skip('needs GJS + a display: the sheets of the game to choose from')
      return
    }

    await it('offers the sheets of the game, and a pack that is on the map already to paint with', async () => {
      expect(probe.tapsForMap(['castle', 'boat'])).toStrictEqual({
        isShelfShown: true,
        asked: ['sheet castle', 'sheet boat', 'pack pack'],
      })
    })

    await it('takes a sheet off the map, or leads to the tiles that keep it there', async () => {
      const sheet = (id: string, tiles: number, isFloor = false) => ({ id, name: id, tiles, isFloor })
      expect(probe.tapsForMap([], [sheet('grass', 12), sheet('boat', 0), sheet('stone', 0, true)])).toStrictEqual({
        rows: ['grass: 12 tiles', 'boat: Not used', 'stone: The floor of this map'],
        asked: ['pack pack', 'show grass', 'off boat'],
      })
    })

    await it('says why a sheet stays that somebody painted with in the meantime, and shows the tiles', async () => {
      const sheet = (id: string, tiles: number) => ({ id, name: id, tiles, isFloor: false })
      const before = [sheet('grass', 12), sheet('shells', 0)]
      expect(probe.removeInUse('shells', before, [sheet('grass', 12), sheet('shells', 6)])).toStrictEqual({
        isOpen: true,
        focused: 'Show me',
        rows: [
          'grass: 12 tiles [Show me]',
          'shells: 6 tiles\n“shells” stays: somebody has just painted with it. [Show me]',
        ],
      })
    })

    await it('has no empty shelf when every sheet is on the map', async () => {
      expect(probe.tapsForMap([])).toStrictEqual({ isShelfShown: false, asked: ['pack pack'] })
    })
  })
}
