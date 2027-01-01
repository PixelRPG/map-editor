/** The days of a game on real folders. GJS only: the node target stubs `gi`. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { type EarlierDay, EarlierDays, keepingDays } from './earlier-days.ts'
import { filesIn, putWhole, sizesIn } from './earlier-days.files.ts'
import { KeptGames } from './kept-games.ts'
import { removeTree, scaffoldProjectFrom } from './project-scaffold.ts'
import { DEFAULT_PROJECT_STORE_IO } from './project-store-persistence.ts'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
/** Five in the afternoon of the `n`th day. */
const at = (n: number) => new Date(2026, 11, n, 17).getTime()

const read = (path: string) => new TextDecoder().decode(GLib.file_get_contents(path)[1])

type Parts = NonNullable<ConstructorParameters<typeof EarlierDays>[1]>

/** A game with two maps and a picture, first built on the 1st. */
function world(parts: Partial<Parts> = {}) {
  const base = GLib.dir_make_tmp('pixelrpg-days-XXXXXX')
  const root = `${base}/kept`
  const clock = { now: at(1) }
  const openDays = (more: Partial<Parts> = {}, from = root) =>
    new EarlierDays(new KeptGames(() => from), {
      now: () => clock.now,
      isOwn: () => true,
      later: (work) => work(),
      ...parts,
      ...more,
    })
  const date = (path: string) =>
    Gio.File.new_for_path(path).set_attribute_uint64(
      'time::modified',
      clock.now / 1000,
      Gio.FileQueryInfoFlags.NONE,
      null,
    )
  const write = (game: string, file: string, text: string) => {
    const path = `${base}/${game}/${file}`
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o700)
    GLib.file_set_contents(path, text)
    date(path)
  }
  const make = (game: string, id = game) => {
    const maps = ['meadow', 'cave'].map((map) => ({ id: map, path: `./maps/${map}.json` }))
    const spriteSets = [{ id: 'tiles', path: './spritesets/tiles.json' }]
    write(game, 'maps/meadow.json', '{"id":"meadow","v":0}')
    write(game, 'maps/cave.json', '{"id":"cave","v":0}')
    write(game, 'spritesets/tiles.json', '{"id":"tiles"}')
    write(game, 'spritesets/tiles.png', `picture of ${game}`)
    write(game, 'game-project.json', JSON.stringify({ id, name: game, maps, spriteSets }))
    return `${base}/${game}/game-project.json`
  }
  let days = openDays()
  return {
    base,
    root,
    clock,
    make,
    write,
    openDays,
    get days() {
      return days
    },
    /** The app is started anew on the `n`th, and `file` is saved. */
    build(game: string, n: number, text: string, file = 'maps/meadow.json') {
      clock.now = at(n)
      days = openDays()
      days.open(`${base}/${game}/game-project.json`)
      days.beforeSave()
      write(game, file, text)
    },
  }
}

const when = (days: readonly EarlierDay[]) => days.map(({ changedAt }) => new Date(changedAt).getDate())

const meadowOf = (days: EarlierDays, game: string, day: EarlierDay) => {
  const folder = GLib.dir_make_tmp('pixelrpg-day-XXXXXX')
  return days.writeTo(game, day, folder) ? read(`${folder}/maps/meadow.json`) : null
}

export default async () => {
  await on('Gjs', async () => {
    await describe('a game as it was on earlier days', async () => {
      await it('is what it was when the work of a day ended', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 1, '{"v":1}')
        expect(w.days.list(game)).toStrictEqual([])
        expect(w.days.hasAny(game)).toBe(false)
        w.build('Berta', 2, '{"v":2}')
        w.clock.now += HOUR
        w.days.beforeSave()
        w.write('Berta', 'maps/meadow.json', '{"v":3}')
        w.build('Berta', 5, '{"v":4}', 'maps/cave.json')
        w.build('Berta', 6, '{"v":5}')
        const list = w.days.list(game)
        expect(when(list)).toStrictEqual([5, 2, 1])
        expect(w.days.hasAny(game)).toBe(true)
        expect(list.map((day) => meadowOf(w.days, game, day))).toStrictEqual(['{"v":3}', '{"v":3}', '{"v":1}'])
        expect(list.map(({ mapId, mapCount }) => [mapId, mapCount])).toStrictEqual([
          ['cave', 2],
          ['meadow', 2],
          ['meadow', 2],
        ])
      })

      await it('is all of it, file for file', async () => {
        const w = world()
        const game = w.make('Berta')
        const before = filesIn(`${w.base}/Berta`).map(({ path }) => [path, read(`${w.base}/Berta/${path}`)])
        w.build('Berta', 2, '{"v":2}')
        const [day] = w.days.list(game)
        const folder = GLib.dir_make_tmp('pixelrpg-day-XXXXXX')
        expect(w.days.writeTo(game, day, folder)).toBe(true)
        const after = filesIn(folder).map(({ path }) => [path, read(`${folder}/${path}`)])
        expect(after.sort()).toStrictEqual(before.sort())
      })

      await it('has the end of the day also when the app stays open over night', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        w.clock.now += DAY
        w.days.beforeSave()
        w.write('Berta', 'maps/meadow.json', '{"v":3}')
        expect(when(w.days.list(game))).toStrictEqual([2, 1])
        expect(meadowOf(w.days, game, w.days.list(game)[0])).toBe('{"v":2}')
      })

      await it('keeps a content once, and no day on which nothing is different', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        const dir = w.openDays() && new KeptGames(() => w.root).find(game)
        expect(sizesIn(`${dir}/files`).size).toBe(5)
        w.build('Berta', 3, '{"v":3}')
        expect(sizesIn(`${dir}/files`).size).toBe(6)
        // Written anew on the 3rd and on the 4th with what was in it already.
        w.write('Berta', 'maps/meadow.json', '{"v":2}')
        w.build('Berta', 4, '{"v":2}')
        w.build('Berta', 5, '{"v":2}')
        expect(when(w.days.list(game))).toStrictEqual([2, 1])
      })

      await it('is not kept with something unsaved, and is again once that is written', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 1, '{"v":1}')
        w.days.saved('cave', false)
        w.clock.now += DAY
        w.days.beforeSave()
        expect(w.days.list(game)).toStrictEqual([])
        w.write('Berta', 'maps/meadow.json', '{"v":2}')
        w.days.saved('cave', true)
        w.clock.now += DAY
        w.days.beforeSave()
        expect(when(w.days.list(game))).toStrictEqual([2])
      })

      await it('is not kept when it would not open, and pushes no good day out', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        for (const [n, damage] of [
          [3, () => w.write('Berta', 'maps/cave.json', '{"v":')],
          [4, () => GLib.unlink(`${w.base}/Berta/maps/cave.json`)],
          [5, () => w.write('Berta', 'game-project.json', '{"id":"Berta","ma')],
        ] as const) {
          damage()
          w.build('Berta', n, `{"v":${n}}`)
          expect(when(w.days.list(game))).toStrictEqual([1])
          expect(meadowOf(w.days, game, w.days.list(game)[0])).toBe('{"id":"meadow","v":0}')
        }
      })

      await it('is for games in folders of the app only', async () => {
        const w = world({ isOwn: () => false })
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        expect(w.days.list(game)).toStrictEqual([])
        expect(new KeptGames(() => w.root).all()).toStrictEqual([])
      })

      await it('a program killed at any moment leaves the days before whole', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        w.write('Berta', 'maps/cave.json', '{"v":22}')
        w.clock.now = at(3)
        // The folder as it is on the disk after every step, and with the next file half there.
        const moments: string[] = []
        const moment = (torn?: string) => {
          const there = `${w.base}/moment-${moments.length}`
          scaffoldProjectFrom(w.root, there)
          if (torn) GLib.file_set_contents(`${torn.replace(w.root, there)}.X7K2QZ`, '{"v')
          moments.push(there)
        }
        const days = w.openDays({
          put: (path, bytes) => {
            moment(path)
            putWhole(path, bytes)
            moment()
          },
          remove: (path) => {
            moment()
            GLib.unlink(path)
            moment()
          },
        })
        days.open(game)
        days.beforeSave()
        const whileKept = moments.length
        // And while the days of a month ago go, one step after the other.
        const now = w.clock.now
        w.clock.now = now + 29.5 * DAY
        days.tidy()
        expect(moments.length > 10).toBe(true)
        w.clock.now = now
        let whole = 0
        for (const [n, there] of moments.entries()) {
          const next = w.openDays({}, there)
          const list = next.list(game)
          if (n < whileKept) expect(when(list)).toContain(1)
          for (const day of list)
            expect(meadowOf(next, game, day)).toBe(when([day])[0] === 1 ? '{"id":"meadow","v":0}' : '{"v":2}')
          whole += list.length
          // The next start goes on as if nothing had been.
          next.open(game)
          next.beforeSave()
          expect(when(next.list(game))).toContain(2)
          expect(
            [...sizesIn(`${new KeptGames(() => there).find(game)}/files`).keys()].filter((n) => n.includes('.X')),
          ).toStrictEqual([])
        }
        expect(whole >= moments.length).toBe(true)
      })

      await it('a full disk costs the day, never the save or a day before', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        w.write('Berta', 'maps/cave.json', '{"v":2}')
        w.clock.now = at(3)
        const files = () => [...sizesIn(`${new KeptGames(() => w.root).find(game)}/files`).keys()].sort()
        const before = files()
        let puts = 0
        const full = w.openDays({
          put: (path, bytes) => {
            if (puts++ > 0) throw new Error('No space left on device')
            putWhole(path, bytes)
          },
        })
        const io = keepingDays(DEFAULT_PROJECT_STORE_IO, full)
        full.open(game)
        expect(io.writeText(`${w.base}/Berta/maps/meadow.json`, '{"v":3}')).toBe(true)
        expect(puts).toBe(2)
        expect(read(`${w.base}/Berta/maps/meadow.json`)).toBe('{"v":3}')
        expect(when(full.list(game))).toStrictEqual([1])
        expect(files()).toStrictEqual(before)
      })

      await it('leaves room on a disk that is nearly full', async () => {
        const w = world({ freeBytes: () => 50 * 1024 * 1024 })
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        expect(w.days.list(game)).toStrictEqual([])
      })

      await it('goes on where nothing can be written', async () => {
        const w = world()
        const game = w.make('Berta')
        GLib.file_set_contents(w.root, 'a file where the folder should be')
        w.build('Berta', 2, '{"v":2}')
        expect(w.days.list(game)).toStrictEqual([])
      })

      await it('goes after a month, counted from when it was put away', async () => {
        const w = world()
        const game = w.make('Berta')
        // Built on the 1st, and not again before the 20th.
        w.build('Berta', 20, '{"v":2}')
        w.clock.now = at(20) + 29 * DAY
        w.days.tidy()
        expect(when(w.days.list(game))).toStrictEqual([1])
        w.clock.now = at(20) + 31 * DAY
        expect(w.days.hasAny(game)).toBe(false)
        w.days.tidy()
        expect(new KeptGames(() => w.root).all()).toStrictEqual([])
      })

      await it('goes earlier when all games take too much, the oldest first and never the last of a game', async () => {
        const w = world({ mostBytes: 2600 })
        const [berta, eule] = [w.make('Berta'), w.make('Eule')]
        const noise = (n: number) =>
          Array.from({ length: 400 }, (_, i) => String.fromCharCode(33 + ((i * i * n) % 90))).join('')
        w.build('Eule', 2, '{"v":2}')
        for (let n = 2; n < 9; n++) w.build('Berta', n, noise(n), 'sounds/tune.ogg')
        const left = when(w.days.list(berta))
        expect(left[0]).toBe(7)
        expect(left.length < 7 && left.length > 0).toBe(true)
        expect(when(w.days.list(eule))).toStrictEqual([1])
      })

      await it('goes with its game, and never lies in the folder of the game', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        expect(filesIn(`${w.base}/Berta`).length).toBe(5)
        const forget = w.days.forgetting(game)
        removeTree(`${w.base}/Berta`)
        forget()
        expect(new KeptGames(() => w.root).all()).toStrictEqual([])
      })

      await it('is not offered with a file missing, and not opened with a damaged one', async () => {
        const w = world()
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        const dir = `${new KeptGames(() => w.root).find(game)}/files`
        const [day] = w.days.list(game)
        const picture = day.files.find(({ path }) => path.endsWith('.png'))
        const kept = `${dir}/${picture?.mark}`
        GLib.file_set_contents(kept, 'PICTURE of Berta')
        expect(meadowOf(w.days, game, day)).toBe(null)
        Gio.File.new_for_path(kept).delete(null)
        expect(w.days.list(game)).toStrictEqual([])
        // The next day brings back what is missing.
        w.build('Berta', 3, '{"v":3}')
        expect(when(w.days.list(game))).toStrictEqual([2, 1])
      })

      const SHEET = ['spritesets/tiles.json', 'spritesets/tiles.png']
      const filesOf = (w: ReturnType<typeof world>, game: string) =>
        sizesIn(`${new KeptGames(() => w.root).find(game)}/files`).size

      await it('has a sheet as it was before somebody drew on it, for a month', async () => {
        const w = world()
        const game = w.make('Berta')
        w.clock.now = at(2)
        expect(w.days.keepSheet(game, 'tiles', SHEET)).toBe(true)
        w.write('Berta', SHEET[1], 'another picture')
        w.clock.now += HOUR
        expect(w.days.keepSheet(game, 'tiles', SHEET)).toBe(true)
        const sheets = w.days.sheets(game, 'tiles')
        const pictures = sheets.map(({ files }) => new TextDecoder().decode(w.days.read(game, files[1]) ?? undefined))
        expect(pictures).toStrictEqual(['another picture', 'picture of Berta'])
        expect(w.days.sheets(game, 'ground')).toStrictEqual([])
        // The descriptor is the same, and there once.
        expect(filesOf(w, game)).toBe(3)
        // Tidying up knows that they are needed, and lets them go in time.
        w.days.tidy()
        expect([w.days.sheets(game, 'tiles').length, filesOf(w, game)]).toStrictEqual([2, 3])
        w.clock.now = at(2) + 30 * DAY + HOUR / 2
        expect(w.days.sheets(game, 'tiles').length).toBe(1)
        w.days.tidy()
        expect(filesOf(w, game)).toBe(2)
        w.clock.now += DAY
        w.days.tidy()
        expect(new KeptGames(() => w.root).all()).toStrictEqual([])
      })

      await it('lets the oldest sheets go when all games take too much', async () => {
        const w = world({ mostBytes: 3000 })
        const game = w.make('Berta')
        w.build('Berta', 2, '{"v":2}')
        const noise = (n: number) => Array.from({ length: 700 }, (_, i) => String.fromCharCode(33 + ((i * i * n) % 90)))
        for (let n = 3; n < 12; n++) {
          w.clock.now = at(n)
          w.write('Berta', SHEET[1], noise(n).join(''))
          w.days.keepSheet(game, 'tiles', SHEET)
        }
        w.days.tidy()
        const left = w.days.sheets(game, 'tiles').map(({ keptAt }) => new Date(keptAt).getDate())
        expect([left[0], left.length > 0 && left.length < 5]).toStrictEqual([11, true])
        // The last day a game has stays.
        expect(w.days.list(game).length).toBe(1)
      })

      await it('keeps no sheet of a game that is not in a folder of the app, or on a full disk', async () => {
        for (const parts of [{ isOwn: () => false }, { freeBytes: () => 1000 }]) {
          const w = world(parts)
          expect(w.days.keepSheet(w.make('Berta'), 'tiles', SHEET)).toBe(false)
        }
      })
    })
  })
}
