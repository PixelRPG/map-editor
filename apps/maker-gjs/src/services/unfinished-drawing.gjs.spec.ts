/** A drawing that is kept while somebody draws, on real folders. GJS only: the node target stubs `gi`. */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import type { Picture } from '@pixelrpg/drawing'

import { KeptGames } from './kept-games.ts'
import { sheetOfDrawings } from './own-drawings.ts'
import { UnfinishedDrawing } from './unfinished-drawing.ts'

const SIZE = { width: 4, height: 3 }

function drawing(red: number): Picture {
  const data = new Uint8Array(SIZE.width * SIZE.height * 4)
  data.set([red, 20, 30, 255], 4)
  return { data, ...SIZE }
}

/** The app as it is after each start: it knows only what is on the disk. */
function world() {
  const base = GLib.dir_make_tmp('pixelrpg-drawing-XXXXXX')
  const project = `${base}/game/game-project.json`
  GLib.mkdir_with_parents(`${base}/game`, 0o700)
  GLib.file_set_contents(project, JSON.stringify({ id: 'game-1', name: 'Game', maps: [] }))
  return (...purpose: string[]) => new UnfinishedDrawing(project, purpose, new KeptGames(() => `${base}/kept`))
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a drawing nobody finished', async () => {
      await it('is there again after the app went away, with every dot as it was', async () => {
        const start = world()
        const first = start()
        first.write(drawing(200))
        first.write(drawing(210))
        const back = start().read(SIZE)
        expect([...(back?.data ?? [])]).toStrictEqual([...drawing(210).data])
      })

      await it('comes back only for what it was drawn for', async () => {
        const start = world()
        start('hat', 'Child', 'Front').write(drawing(200))
        expect(start('hat', 'Child', 'Front').read(SIZE)?.data[4]).toBe(200)
        for (const other of [[], ['boots', 'Child', 'Front'], ['hat', 'Child', 'Back']]) {
          expect(start(...other).read(SIZE)).toBeNull()
        }
      })

      await it('is not taken for a picture of another size', async () => {
        const start = world()
        start().write(drawing(200))
        expect(start().read({ width: 4, height: 4 })).toBeNull()
      })

      await it('keeps what was written along with it, and forgets both together', async () => {
        const start = world()
        start('new-figure').write(drawing(200), '16')
        expect([start('new-figure').note, start().note]).toStrictEqual(['16', ''])
        start('new-figure').write(null)
        start('new-figure').write(drawing(200))
        expect(start('new-figure').note).toBe('')
      })

      await it('is put back only while nothing newer lies there', async () => {
        const start = world()
        start().putBack(drawing(200), '16')
        expect([start().read(SIZE)?.data[4], start().note]).toStrictEqual([200, '16'])
        start().write(drawing(210), '8')
        start().putBack(drawing(200), '16')
        expect([start().read(SIZE)?.data[4], start().note]).toStrictEqual([210, '8'])
      })

      await it('is gone when it is finished, or when nothing is left on it', async () => {
        const start = world()
        start().write(drawing(200))
        start().forget()
        expect(start().read(SIZE)).toBeNull()
        start().write(drawing(200))
        start().write(null)
        expect(start().read(SIZE)).toBeNull()
      })
    })

    await describe('the sheet of the drawings', async () => {
      await it('is the one with pictures of this size, whatever its name is now', async () => {
        const sheet = { id: 'own-drawings', kind: 'tileset' as const, spriteWidth: 4, spriteHeight: 3 }
        const large = { ...sheet, id: 'own-drawings-2', spriteWidth: 16, spriteHeight: 16 }
        const other = { ...sheet, id: 'meadow' }
        expect(sheetOfDrawings([other, large, undefined, sheet], SIZE)).toBe(sheet)
        expect(sheetOfDrawings([other, large], { width: 16, height: 16 })).toBe(large)
        expect(sheetOfDrawings([other], SIZE)).toBeNull()
      })
    })
  })
}
