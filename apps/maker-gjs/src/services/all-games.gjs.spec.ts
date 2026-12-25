/** The list of all games, on real folders in a new place per case. GJS only: the node target stubs `gi`. */

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { countAllGames, type GamePlaces, loadAllGames } from './all-games.ts'
import { writeTextFile } from './file-io.ts'
import { nameInTornFile } from './own-game-files.ts'
import type { RecentProjectEntry } from './recent-projects.ts'
import { SharedCopies } from './shared-copies.ts'

const DAY = 86_400

function person() {
  const home = GLib.dir_make_tmp('pixelrpg-all-games-XXXXXX')
  const shared = `${home}/shared`
  const at: GamePlaces = { documents: home, recents: [], copies: new SharedCopies(() => shared) }
  /** A game that was changed `days` ago. */
  const game = (dir: string, name: string, days = 1): string => {
    const path = `${dir}/game-project.json`
    writeTextFile(path, JSON.stringify({ name, maps: [] }))
    const when = Math.floor(Date.now() / 1000) - days * DAY
    Gio.File.new_for_path(path).set_attribute_uint64('time::modified', when, Gio.FileQueryInfoFlags.NONE, null)
    return path
  }
  return { home, games: `${home}/PixelRPG`, shared, at, game }
}

const opened = (path: string, more: Partial<RecentProjectEntry> = {}): RecentProjectEntry => ({
  path,
  name: 'Opened',
  caption: '',
  openedAt: 1,
  missing: false,
  shared: false,
  own: false,
  ...more,
})

const names = (at: GamePlaces) => loadAllGames(at).map(({ name }) => name)

export default async () => {
  await on('Gjs', async () => {
    await describe('all games of a person', async () => {
      await it('are those of the games folder, the last one changed first, by their name and not the folder’s', async () => {
        const { games, at, game } = person()
        game(`${games}/New game`, 'Pirates', 9)
        game(`${games}/New game 2`, 'Dragon island', 2)
        game(`${games}/New game 3`, 'Cat town', 5)
        expect(names(at)).toStrictEqual(['Dragon island', 'Cat town', 'Pirates'])
        expect(loadAllGames(at).every(({ own, missing, shared }) => own && !missing && !shared)).toBe(true)
        expect(countAllGames(at)).toBe(3)
      })

      await it('are none, without a fuss, when there is no games folder yet', async () => {
        const { at } = person()
        expect(loadAllGames(at)).toStrictEqual([])
      })

      await it('have the versions a guest made alone among them, and nothing else that lies there', async () => {
        const { shared, at, game } = person()
        const entry = (dir: string, own?: number) => ({
          ...{ dir, file: 'game-project.json', roomId: dir, name: 'Meadow', digest: 'x' },
          ...(own ? { own } : {}),
        })
        game(`${shared}/abc`, 'Meadow', 3)
        game(`${shared}/def`, 'Meadow', 1)
        game(`${shared}/ghi`, 'Never opened', 2)
        writeTextFile(`${shared}/copies.json`, JSON.stringify([entry('abc', 1), entry('def')]))
        const seen = loadAllGames(at).map(({ shared, own, ownVersion }) => [shared, own, ownVersion])
        expect(seen).toStrictEqual([
          [true, false, undefined],
          [true, false, 1],
        ])
      })

      await it('lose no shared copy when the list of them is damaged, nor when it is written again', async () => {
        const { home, shared, at, game } = person()
        game(`${shared}/abc`, 'Meadow', 3)
        writeTextFile(`${shared}/copies.json`, '[{"dir": "ab')
        expect(names(at)).toStrictEqual(['Meadow'])
        const copies = new SharedCopies(() => shared)
        copies.sameAsHost(`${home}/shared/abc/game-project.json`)
        expect(names(at)).toStrictEqual(['Meadow'])
      })

      await it('keep what was opened from somewhere else, and at the end what cannot be found now', async () => {
        const { home, games, at, game } = person()
        game(`${games}/New game`, 'Mine', 4)
        const elsewhere = opened(game(`${home}/usb/Castle`, 'Castle'), { name: 'Castle', changedAt: Date.now() })
        const gone = opened('/nowhere/game-project.json', { name: 'Gone', missing: true, openedAt: Date.now() })
        const all = { ...at, recents: [gone, elsewhere] }
        expect(names(all)).toStrictEqual(['Castle', 'Mine', 'Gone'])
        expect(countAllGames(all)).toBe(2)
      })

      await it('have no game twice, by whatever way it was found', async () => {
        const { home, games, at, game } = person()
        const path = game(`${games}/New game`, 'Pirates')
        const link = (from: string, to: string) => Gio.File.new_for_path(from).make_symbolic_link(to, null)
        link(`${games}/A link`, `${games}/New game`)
        link(`${home}/way`, games)
        expect(loadAllGames(at).map((found) => [found.path, found.own])).toStrictEqual([[path, true]])
        const byLink = { ...at, recents: [opened(`${home}/way/New game/game-project.json`)] }
        expect(names(byLink)).toStrictEqual(['Opened'])
        expect(countAllGames(byLink)).toBe(1)
      })

      await it('leave out what is no game: other folders, copies under way, files without sense, what may not be read', async () => {
        const { games, at, game } = person()
        writeTextFile(`${games}/notes/shopping.txt`, 'milk')
        writeTextFile(`${games}/a file`, '')
        game(`${games}/.New game.partial-1`, 'Half')
        for (const [dir, text] of Object.entries({
          empty: '',
          nul: 'null',
          list: '[]',
          other: '{"name":"Not a game"}',
        }))
          writeTextFile(`${games}/${dir}/game-project.json`, text)
        GLib.mkdir_with_parents(`${games}/folder/game-project.json`, 0o755)
        // Holds for root as well, to whom nothing is forbidden: links that lead nowhere.
        const link = (from: string) => Gio.File.new_for_path(from).make_symbolic_link(`${games}/gone`, null)
        link(`${games}/a link`)
        GLib.mkdir_with_parents(`${games}/half`, 0o755)
        link(`${games}/half/game-project.json`)
        expect(names(at)).toStrictEqual([])
        expect(countAllGames(at)).toBe(0)
        const locked = `${games}/locked`
        game(locked, 'Locked')
        GLib.chmod(locked, 0)
        try {
          const allowed = GLib.file_test(`${locked}/game-project.json`, GLib.FileTest.EXISTS)
          expect(names(at)).toStrictEqual(allowed ? ['Locked'] : [])
          expect(countAllGames(at)).toBe(allowed ? 1 : 0)
        } finally {
          GLib.chmod(locked, 0o755)
        }
      })

      await it('keep a game whose file is damaged as long as its name is in it', async () => {
        const { games, at } = person()
        writeTextFile(`${games}/New game/game-project.json`, '{ "id": "x", "name": "Ghost \\"house\\"", "maps": [{')
        expect(names(at)).toStrictEqual(['Ghost "house"'])
        expect(nameInTornFile('{ "name": "Gho')).toBe(undefined)
      })

      await it('are read once, and again only when their file changed', async () => {
        const { games, at, game } = person()
        game(`${games}/New game`, 'One')
        const second = game(`${games}/New game 2`, 'Two')
        const parse = JSON.parse
        let parsed = 0
        const looking = (look: () => unknown) => {
          parsed = 0
          JSON.parse = ((...args: Parameters<typeof parse>) => {
            parsed++
            return parse(...args)
          }) as typeof parse
          try {
            look()
          } finally {
            JSON.parse = parse
          }
          return parsed
        }
        expect(looking(() => countAllGames(at))).toBe(2)
        expect(looking(() => loadAllGames(at))).toBe(0)
        game(second.replace('/game-project.json', ''), 'Two and more')
        expect(looking(() => loadAllGames(at))).toBe(1)
        expect([...names(at)].sort()).toStrictEqual(['One', 'Two and more'])
      })
    })
  })
}
