/**
 * Copying, deleting and forgetting a game, on a real directory that stands in
 * for Documents — a new one per case, never the user's, and never the real bin.
 * GJS only: the node target stubs `gi`.
 */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { emptySaveRecord, type SaveFile, SaveWrite } from '@pixelrpg/engine'
import { EarlierDays } from './earlier-days.ts'
import { FileSaveStore } from './file-save-store.ts'
import { type Bin, binnedGames, binsFor, takeOutOfBin } from './game-bin.ts'
import { GameShelf } from './game-shelf.ts'
import { KeptGames } from './kept-games.ts'
import { binGame, captionOf, gameCopyName, isOwnGame, readGameFacts } from './own-game-files.ts'
import { type RecentProject, withRecentAt } from './recent-projects.ts'
import type { UndoOffer } from './undo-toasts.ts'

const exists = (path: string): boolean => GLib.file_test(path, GLib.FileTest.EXISTS)
const read = (path: string): string => new TextDecoder().decode(GLib.file_get_contents(path)[1])

function makeGame(dir: string, name: string, id = 'forest'): string {
  GLib.mkdir_with_parents(`${dir}/maps`, 0o755)
  const path = `${dir}/game-project.json`
  GLib.file_set_contents(path, JSON.stringify({ id, name, properties: { gameTitle: name, description: 'mine' } }))
  GLib.file_set_contents(`${dir}/maps/one.json`, '{"id":"one"}')
  return path
}

/** Puts a folder into `bin` as GIO does it, with a name that is free there. */
function throwInto({ dir, top }: Bin, projectPath: string, date = '2026-12-26T18:24:57'): boolean {
  const game = GLib.path_get_dirname(projectPath)
  for (const part of ['files', 'info']) GLib.mkdir_with_parents(`${dir}/${part}`, 0o700)
  let name = GLib.path_get_basename(game)
  while (exists(`${dir}/files/${name}`)) name += '.0'
  const from = GLib.uri_escape_string(top ? game.slice(top.length + 1) : game, '/', true)
  GLib.file_set_contents(`${dir}/info/${name}.trashinfo`, `[Trash Info]\nPath=${from}\nDeletionDate=${date}\n`)
  return GLib.rename(game, `${dir}/files/${name}`) === 0
}

function shelfWith(answers: { sure?: boolean; bin?: (path: string) => boolean } = {}) {
  const documents = GLib.dir_make_tmp('pixelrpg-shelf-XXXXXX')
  const kept = new KeptGames(() => `${documents}/kept`)
  const clock = { now: Date.now() }
  const days = new EarlierDays(kept, { now: () => clock.now, isOwn: () => true, later: (work) => work() })
  const path = makeGame(`${documents}/PixelRPG/Forest`, 'Forest')
  const bin: Bin = { dir: `${documents}/Trash`, top: null }
  const offers: UndoOffer[] = []
  let games: RecentProject[] = [{ path, name: 'Forest', caption: 'mine', sceneCount: 1, openedAt: 1 }]
  const notices: string[] = []
  const asked: string[] = []
  const binned: string[] = []
  let refreshed = 0
  const shelf = new GameShelf(
    {
      getWindow: () => null as never,
      showNotice: (message) => void notices.push(message),
      showDeleted: (message, offer) => {
        notices.push(message)
        offers.push(offer)
      },
      refresh: () => void refreshed++,
    },
    {
      documents: () => documents,
      games: () => games,
      record: (game) => {
        games = [{ ...game, openedAt: 2 }, ...games]
      },
      restore: (game, place) => {
        games = withRecentAt(games, game, place)
      },
      days,
      forget: (gone) => {
        games = games.filter((game) => game.path !== gone)
      },
      confirm: async (_parent, { body }) => {
        asked.push(body)
        return answers.sure ?? true
      },
      bin:
        answers.bin ??
        ((gone) => {
          binned.push(gone)
          return throwInto(bin, gone)
        }),
      binned: (at) => binnedGames(at, [bin]),
    },
  )
  return {
    shelf,
    documents,
    bin,
    offers,
    path,
    kept,
    days,
    /** Tomorrow somebody goes on building. */
    keepToday() {
      clock.now += 24 * 60 * 60 * 1000
      days.open(path)
      days.beforeSave()
    },
    notices,
    asked,
    binned,
    listed: () => games.map((g) => g.path),
    count: () => refreshed,
  }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('what the list of games says of one', async () => {
      await it('says the line under the name in the language it has it in', async () => {
        const properties = { description: 'A forest', 'description.de': 'Ein Wald' }
        expect(captionOf(properties, 'de')).toBe('Ein Wald')
        expect(captionOf(properties, 'fr')).toBe('A forest')
        expect(captionOf(undefined, 'de')).toBe('')
      })

      await it('counts the maps and takes the time of the last write, without opening the game', async () => {
        const path = makeGame(`${GLib.dir_make_tmp('pixelrpg-facts-XXXXXX')}/Forest`, 'Forest')
        const map = `${GLib.path_get_dirname(path)}/maps/two.json`
        GLib.file_set_contents(map, '{"id":"two"}')
        GLib.file_set_contents(
          path,
          JSON.stringify({ name: 'Forest', maps: [{ path: 'maps/one.json' }, { path: './maps/two.json' }] }),
        )
        const later = 2_000_000_000
        Gio.File.new_for_path(map).set_attribute_uint64('time::modified', later, Gio.FileQueryInfoFlags.NONE, null)

        expect(readGameFacts(path)).toStrictEqual({
          name: 'Forest',
          sceneCount: 2,
          caption: '',
          changedAt: later * 1000,
        })
        GLib.file_set_contents(path, '{ broken')
        expect(readGameFacts(path)).toBeNull()
      })
    })

    await describe('copying a game from the first screen', async () => {
      await it('makes a second whole game with a name of its own', async () => {
        const { shelf, documents, path, notices, listed, count } = shelfWith()
        const before = read(path)
        shelf.copy(path)
        const copy = `${documents}/PixelRPG/Copy of Forest/game-project.json`
        const project = JSON.parse(read(copy))
        expect([project.name, project.properties.gameTitle]).toStrictEqual(['Copy of Forest', 'Copy of Forest'])
        expect(read(`${documents}/PixelRPG/Copy of Forest/maps/one.json`)).toBe('{"id":"one"}')
        expect(read(path)).toBe(before)
        expect(listed()).toStrictEqual([copy, path])
        expect(notices).toStrictEqual(['The copy is called “Copy of Forest”'])
        expect(count()).toBe(1)
      })

      await it('files the saves of the copy apart from those of the original', async () => {
        const { shelf, documents, path } = shelfWith()
        const saves = GLib.dir_make_tmp('pixelrpg-shelf-saves-XXXXXX')
        const idOf = (file: string): string => JSON.parse(read(file)).id
        const play = async (id: string, mapName: string) => {
          const file: SaveFile = {
            projectId: id,
            projectName: 'Forest',
            savedAt: null,
            mapName,
            playTimeMs: 0,
            playerId: null,
            record: emptySaveRecord(),
          }
          return new FileSaveStore(id, saves).write('1', file)
        }
        await play(idOf(path), 'Far away')
        shelf.copy(path)
        const copy = idOf(`${documents}/PixelRPG/Copy of Forest/game-project.json`)
        expect(await new FileSaveStore(copy, saves).read('1')).toBeNull()
        expect(await play(copy, 'At the start')).toBe(SaveWrite.Written)
        const kept = await new FileSaveStore(idOf(path), saves).read('1')
        expect(kept && 'file' in kept ? kept.file.mapName : kept).toBe('Far away')
      })

      await it('writes into no folder that is there already', async () => {
        const { shelf, documents, path, listed } = shelfWith()
        const old = makeGame(`${documents}/PixelRPG/Copy of Forest`, 'Something else')
        const before = read(old)
        shelf.copy(path)
        expect(read(old)).toBe(before)
        expect(listed()[0]).toBe(`${documents}/PixelRPG/Copy of Forest 2/game-project.json`)
      })

      await it('leaves nothing behind when a file cannot be copied, and says so', async () => {
        const { shelf, documents, path, notices, listed } = shelfWith()
        // A link to nowhere: listed, but not copyable.
        Gio.File.new_for_path(`${documents}/PixelRPG/Forest/broken.png`).make_symbolic_link('/nowhere/at/all', null)
        shelf.copy(path)
        expect(notices).toStrictEqual(['“Forest” could not be copied'])
        expect(listed()).toStrictEqual([path])
        const enumerator = Gio.File.new_for_path(`${documents}/PixelRPG`).enumerate_children(
          'standard::name',
          Gio.FileQueryInfoFlags.NONE,
          null,
        )
        const names: string[] = []
        for (let info = enumerator.next_file(null); info; info = enumerator.next_file(null)) names.push(info.get_name())
        expect(names).toStrictEqual(['Forest'])
      })

      await it('numbers the copy of a copy', async () => {
        const taken = ['Forest', 'Copy of Forest']
        expect(gameCopyName('Copy of Forest', taken, 'Copy of %s')).toBe('Copy of Forest 2')
        expect(gameCopyName('Forest – Kopie', ['Forest – Kopie'], '%s – Kopie')).toBe('Forest – Kopie 2')
      })
    })

    await describe('deleting a game from the first screen', async () => {
      await it('asks once with the name, then moves the folder to the bin', async () => {
        const { shelf, path, asked, binned, listed, notices } = shelfWith()
        await shelf.delete(path)
        expect(asked).toStrictEqual([
          '“Forest” goes to the bin. Until somebody empties it, you can bring the game back.',
        ])
        expect(binned).toStrictEqual([path])
        expect(listed()).toStrictEqual([])
        expect(notices).toStrictEqual(['“Forest” is in the bin now'])
      })

      await it('does nothing when the answer is no', async () => {
        const { shelf, path, binned, listed } = shelfWith({ sure: false })
        await shelf.delete(path)
        expect(binned).toStrictEqual([])
        expect(listed()).toStrictEqual([path])
      })

      await it('keeps the game and says so when the bin does not work', async () => {
        const noBin = (path: string) =>
          binGame(path, () => {
            throw new Gio.IOErrorEnum({ code: Gio.IOErrorEnum.NOT_SUPPORTED, message: 'no bin' })
          })
        const { shelf, path, listed, notices } = shelfWith({ bin: noBin })
        await shelf.delete(path)
        expect(exists(path)).toBe(true)
        expect(listed()).toStrictEqual([path])
        expect(notices).toStrictEqual(['The bin does not work here. “Forest” is still there.'])
      })

      await it('hands the bin the folder of the game and nothing above it', async () => {
        const seen: (string | null)[] = []
        binGame('/documents/PixelRPG/Forest/game-project.json', (dir) => {
          seen.push(dir.get_path())
          return true
        })
        expect(seen).toStrictEqual(['/documents/PixelRPG/Forest'])
      })
    })

    await describe('a deleted game', async () => {
      await it('is back where it was with the Undo of the message, in its place on the list', async () => {
        const { shelf, documents, path, offers, listed, bin } = shelfWith()
        const map = `${GLib.path_get_dirname(path)}/maps/one.json`
        for (const name of ['Cave', 'Beach']) shelf.copy(makeGame(`${documents}/PixelRPG/${name}`, name))
        shelf.copy(path)
        const before = listed()
        await shelf.delete(path)
        const was = offers[0].left()
        expect([exists(path), listed().includes(path)]).toStrictEqual([false, false])
        offers[0].undo()
        expect(offers[0].left() === was).toBe(false)
        expect(read(map)).toBe('{"id":"one"}')
        expect(listed()).toStrictEqual(before)
        expect(binnedGames(documents, [bin])).toStrictEqual([])
        expect(exists(`${bin.dir}/info/Forest.trashinfo`)).toBe(false)
      })

      await it('gets a folder beside a new game that is in its place by now', async () => {
        const { shelf, documents, path, offers, listed } = shelfWith()
        await shelf.delete(path)
        makeGame(GLib.path_get_dirname(path), 'Another')
        const before = read(path)
        offers[0].undo()
        const back = `${documents}/PixelRPG/Forest 2/game-project.json`
        expect(read(path)).toBe(before)
        expect(JSON.parse(read(back)).name).toBe('Forest')
        expect(listed()).toStrictEqual([back])
      })

      await it('is said to be lost when the bin was emptied meanwhile', async () => {
        const { shelf, path, offers, notices, listed, bin } = shelfWith()
        await shelf.delete(path)
        GLib.rename(`${bin.dir}/files`, `${bin.dir}/emptied`)
        expect(offers[0].left()).toBe(false)
        offers[0].undo()
        expect(notices.at(-1)).toBe('“Forest” could not be brought back')
        expect(listed()).toStrictEqual([])
      })

      await it('comes back from the list, too, the last one deleted first', async () => {
        const { shelf, documents, path, bin, notices, listed } = shelfWith()
        const cave = makeGame(`${documents}/PixelRPG/The cave`, 'The cave')
        throwInto(bin, cave, '2026-12-27T08:00:00')
        await shelf.delete(path)
        expect(shelf.deleted().map(({ from }) => from)).toStrictEqual([cave, path])
        shelf.bringBack(shelf.deleted()[0])
        expect([exists(cave), listed(), notices.at(-1)]).toStrictEqual([true, [cave], '“The cave” is back'])
        expect(shelf.deleted().map(({ from }) => from)).toStrictEqual([path])
      })

      await it('is found among everything else that is in the bin', async () => {
        const { documents, path, bin } = shelfWith()
        const school = makeGame(`${documents}/School`, 'School')
        throwInto(bin, school)
        for (const [name, files] of [
          ['photo', null],
          ['no note', 'x'],
        ]) {
          GLib.mkdir_with_parents(`${bin.dir}/files/${name}`, 0o700)
          if (files) makeGame(`${bin.dir}/files/${name}`, 'x')
        }
        throwInto(bin, path)
        expect(binnedGames(documents, [bin]).map(({ from }) => from)).toStrictEqual([path])
      })

      await it('is found in the bin of another disk, whose paths begin at the disk', async () => {
        const { documents, path } = shelfWith()
        const bin: Bin = { dir: `${documents}/.Trash-1000`, top: documents }
        throwInto(bin, path)
        const [game] = binnedGames(documents, [bin])
        expect([game.from, takeOutOfBin(game)]).toStrictEqual([path, path])
      })

      await it('is looked for in the bin GIO uses', async () => {
        const { documents, path } = shelfWith()
        const [home] = binsFor(documents)
        expect(home).toStrictEqual({ dir: `${GLib.get_user_data_dir()}/Trash`, top: null })
        // Not every machine that runs this has the folder for tests and the one for data on one disk.
        if (!binGame(path)) return
        const [game] = binnedGames(documents)
        expect([game?.from, game && takeOutOfBin(game)]).toStrictEqual([path, path])
      })
    })

    await describe('a game as it used to be, from the first screen', async () => {
      await it('becomes a game of its own that carries the day in its name', async () => {
        const { shelf, documents, path, days, keepToday, listed, notices } = shelfWith()
        keepToday()
        GLib.file_set_contents(`${GLib.path_get_dirname(path)}/maps/one.json`, '{"id":"one","new":1}')
        const before = read(path)
        const copy = shelf.copyDay(path, days.list(path)[0], '25 December') ?? ''
        expect(copy).toBe(`${documents}/PixelRPG/Forest from 25 December/game-project.json`)
        expect(read(`${GLib.path_get_dirname(copy)}/maps/one.json`)).toBe('{"id":"one"}')
        const project = JSON.parse(read(copy))
        expect([project.name, project.id === 'forest']).toStrictEqual(['Forest from 25 December', false])
        expect(read(path)).toBe(before)
        expect(read(`${GLib.path_get_dirname(path)}/maps/one.json`)).toBe('{"id":"one","new":1}')
        expect(listed()).toStrictEqual([copy, path])
        expect(notices).toStrictEqual([])
        const next = shelf.copyDay(path, days.list(path)[0], '25 December') ?? ''
        expect(JSON.parse(read(next)).name).toBe('Forest from 25 December 2')
        // The copy is another game: nobody gets the days of the first with it.
        expect(days.list(copy)).toStrictEqual([])
      })

      await it('leaves nothing behind when a file of the day is damaged, and says so', async () => {
        const { shelf, documents, path, days, kept, keepToday, listed, notices } = shelfWith()
        keepToday()
        const [day] = days.list(path)
        for (const { mark } of day.files) GLib.unlink(`${kept.find(path)}/files/${mark}.gz`)
        expect(shelf.copyDay(path, day, '25 December')).toBeNull()
        expect(notices).toStrictEqual(['That day could not be opened. Try another one.'])
        expect(listed()).toStrictEqual([path])
        expect(exists(`${documents}/PixelRPG/Forest from 25 December`)).toBe(false)
      })

      await it('waits for a deleted game, and not for another one in its folder', async () => {
        const { shelf, path, days, offers, keepToday } = shelfWith()
        keepToday()
        await shelf.delete(path)
        makeGame(GLib.path_get_dirname(path), 'New', 'another-id')
        expect(days.list(path)).toStrictEqual([])
        offers[0].undo()
        expect(days.list(`${GLib.path_get_dirname(path)} 2/game-project.json`)).toHaveLength(1)
        expect(days.list(path)).toStrictEqual([])
      })

      await it('stays when the bin does not work', async () => {
        const { shelf, path, kept, keepToday } = shelfWith({ bin: () => false })
        keepToday()
        await shelf.delete(path)
        expect(kept.all()).toHaveLength(1)
      })

      await it('goes from the list with a game that is gone, and stays with one that is there', async () => {
        const { shelf, path, kept, keepToday } = shelfWith()
        keepToday()
        shelf.forget(path)
        expect(kept.all()).toHaveLength(1)
        GLib.unlink(path)
        shelf.forget(path)
        expect(kept.all()).toStrictEqual([])
      })
    })

    await describe('a folder the app did not make', async () => {
      await it('is neither copied nor deleted', async () => {
        const { shelf, documents, path, asked, binned } = shelfWith()
        const games = `${documents}/PixelRPG`
        const chosen = makeGame(`${documents}/School`, 'School')
        const deeper = makeGame(`${games}/Forest/inside`, 'Inside')
        const loose = makeGame(games, 'Loose')
        Gio.File.new_for_path(`${games}/Link`).make_symbolic_link(`${documents}/School`, null)
        const foreign = [
          chosen,
          deeper,
          loose,
          `${games}/Link/game-project.json`,
          `${games}/../School/game-project.json`,
        ]
        expect(foreign.filter((other) => isOwnGame(other, documents))).toStrictEqual([])
        expect(isOwnGame(path, documents)).toBe(true)
        for (const other of foreign) {
          shelf.copy(other)
          await shelf.delete(other)
        }
        expect(asked.length + binned.length).toBe(0)
      })

      await it('only leaves the list, its files stay', async () => {
        const { shelf, path, listed } = shelfWith()
        shelf.forget(path)
        expect(listed()).toStrictEqual([])
        expect(exists(path)).toBe(true)
      })
    })
  })
}
