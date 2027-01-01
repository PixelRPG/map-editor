/** Which game is which, on real folders. GJS only: the node target stubs `gi`. */

import { writeFileSync } from 'node:fs'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { DRAWN_ON, KeptGames } from './kept-games.ts'
import { readGameId } from './own-game-files.ts'
import { removeTree, scaffoldProjectFrom } from './project-scaffold.ts'

function world() {
  const base = GLib.dir_make_tmp('pixelrpg-kept-XXXXXX')
  const kept = new KeptGames(() => `${base}/kept`)
  const file = (name: string) => `${base}/${name}/game-project.json`
  return {
    kept,
    file,
    make(name: string, id = 'game-1'): string {
      GLib.mkdir_with_parents(`${base}/${name}`, 0o700)
      GLib.file_set_contents(file(name), JSON.stringify({ id, name, maps: [] }))
      return file(name)
    },
    move: (from: string, to: string) => GLib.rename(`${base}/${from}`, `${base}/${to}`),
    copy: (from: string, to: string) => scaffoldProjectFrom(`${base}/${from}`, `${base}/${to}`),
    remove: (name: string) => removeTree(`${base}/${name}`),
    /** Something is kept: an empty folder is tidied away. */
    claim(path: string): string {
      const dir = kept.claim(path) ?? ''
      GLib.file_set_contents(`${dir}/something`, 'x')
      return dir
    },
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('what the app keeps of a game', async () => {
      await it('is found again after the folder was renamed or moved, and nothing is made by looking', async () => {
        const { kept, make, move, claim, file } = world()
        const game = make('Berta')
        expect(kept.find(game)).toBe(null)
        expect(kept.all()).toStrictEqual([])
        const dir = claim(game)
        expect(kept.find(game)).toBe(dir)
        move('Berta', 'Berta and the gate')
        expect(kept.find(file('Berta and the gate'))).toBe(dir)
        GLib.mkdir_with_parents(GLib.path_get_dirname(GLib.path_get_dirname(file('else/x'))), 0o700)
        move('Berta and the gate', 'else/x')
        expect(kept.find(file('else/x'))).toBe(dir)
      })

      await it('is found on another disk, where the folder is a new one', async () => {
        const { kept, make, copy, remove, claim, file } = world()
        const dir = claim(make('Berta'))
        copy('Berta', 'Stick')
        remove('Berta')
        expect(kept.find(file('Stick'))).toBe(dir)
      })

      await it('is not that of a folder copied by hand, whichever is opened first', async () => {
        const { kept, make, copy, claim, file } = world()
        const dir = claim(make('Berta'))
        copy('Berta', 'Berta (copy)')
        expect(kept.find(file('Berta (copy)'))).toBe(null)
        const other = claim(file('Berta (copy)'))
        expect(other === dir).toBe(false)
        expect(kept.find(file('Berta'))).toBe(dir)
        expect(kept.find(file('Berta (copy)'))).toBe(other)
      })

      await it('stays with the renamed game when a copy lies where it was', async () => {
        const { kept, make, move, copy, claim, file } = world()
        const dir = claim(make('Berta'))
        move('Berta', 'Berta 2')
        copy('Berta 2', 'Berta')
        expect(kept.find(file('Berta'))).toBe(null)
        expect(kept.find(file('Berta 2'))).toBe(dir)
      })

      await it('is not that of another game in the same folder', async () => {
        const { kept, make, remove, claim } = world()
        claim(make('Berta'))
        remove('Berta')
        expect(kept.find(make('Berta', 'game-2'))).toBe(null)
      })

      await it('is not mixed up when a project file is replaced within the same moment', async () => {
        const { make, claim, file } = world()
        claim(make('Berta'))
        const state = Gio.File.new_for_path(file('Berta')).query_info(
          'time::modified,time::modified-usec,time::modified-nsec',
          Gio.FileQueryInfoFlags.NONE,
          null,
        )
        // In its place, as long as before and written at the same time: only its words are different.
        writeFileSync(file('Berta'), JSON.stringify({ id: 'game-2', name: 'Berta', maps: [] }))
        Gio.File.new_for_path(file('Berta')).set_attributes_from_info(state, Gio.FileQueryInfoFlags.NONE, null)
        expect(readGameId(file('Berta'))).toBe('game-2')
      })

      await it('is found for a game whose file is torn or gone, and none is made for it', async () => {
        const { kept, make, claim, file } = world()
        const dir = claim(make('Berta'))
        GLib.file_set_contents(file('Berta'), '{ "id": "game-1", "na')
        expect(kept.find(file('Berta'))).toBe(dir)
        GLib.unlink(file('Berta'))
        expect(kept.find(file('Berta'))).toBe(dir)
        GLib.mkdir_with_parents(GLib.path_get_dirname(file('Torn')), 0o700)
        GLib.file_set_contents(file('Torn'), '{')
        expect(kept.claim(file('Torn'))).toBe(null)
      })

      await it('goes when there is nothing in it, or when its deletion was cut off', async () => {
        const { kept, make, claim } = world()
        const full = claim(make('Berta'))
        const cutOff = claim(make('Eule', 'game-2'))
        kept.claim(make('Empty', 'game-3'))
        GLib.unlink(`${cutOff}/game.json`)
        kept.tidy()
        expect(kept.all()).toStrictEqual([full])
      })

      await it('has the note of what was drawn on as long as the game is there', async () => {
        const { kept, make, remove } = world()
        const dir = kept.claim(make('Berta')) ?? ''
        GLib.file_set_contents(`${dir}/${DRAWN_ON}`, '{}')
        kept.tidy()
        expect(kept.all()).toStrictEqual([dir])
        remove('Berta')
        kept.tidy()
        expect(kept.all()).toStrictEqual([])
      })
    })
  })
}
