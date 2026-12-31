/** The games of others in a folder on the disk, among them a whole one of ours. GJS only: the node target stubs `gi`. */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { type LaterFile, sealed, unpackGame } from '@pixelrpg/home-line'
import { listed, smallGame, sound } from '@pixelrpg/home-line/game-over-line.fixture'

import { fileExists, writeTextFile } from './file-io.ts'
import { sourceOf } from './open-game.ts'
import { PlayedGames } from './played-games.ts'
import { loadProjectAsAtlas } from './project-loader.ts'

const DAY = 24 * 60 * 60 * 1000
const text = (path: string) => new TextDecoder().decode(GLib.file_get_contents(path)[1])

function cache() {
  const root = GLib.dir_make_tmp('pixelrpg-played-XXXXXX')
  const clock = { now: 100 * DAY }
  const games = new PlayedGames(
    () => `${root}/played`,
    () => clock.now,
  )
  const place = async (words: string, files = new Map<string, Uint8Array>()) => {
    const { bytes, mark } = sealed(smallGame(files, words), listed(files))
    return { mark, path: await games.place(mark, unpackGame(bytes, mark)) }
  }
  return { root: `${root}/played`, clock, games, place }
}

const harvest = async () =>
  (await loadProjectAsAtlas(GLib.canonicalize_filename('../../games/harvest/game-project.json', null))).resource

export default async () => {
  await on('Gjs', async () => {
    await describe('the games of others that are kept', async () => {
      await it('finds exactly the one that was placed', async () => {
        const { games, place, root } = cache()
        const { mark, path } = await place('Meadow')
        expect(games.find(mark)).toBe(path)
        expect(JSON.parse(text(path)).name).toBe('Meadow')
        expect(games.find('0'.repeat(64))).toBeNull()
        // One that lies beside the cache is none, though all of it is there.
        GLib.file_set_contents(`${root}/../outside.json`, text(`${root}/${mark}.json`))
        GLib.mkdir(`${root}/../outside`, 0o755)
        GLib.file_set_contents(`${root}/../outside/game-project.json`, '{}')
        expect(games.find('../outside')).toBeNull()
      })

      await it('knows which later files are missing, and stores each once', async () => {
        const { games, place, root } = cache()
        const files = new Map([
          ['sounds/a.ogg', sound(10)],
          ['sounds/b.ogg', sound(20, 2)],
        ])
        const { mark } = await place('Meadow', files)
        expect(games.missing(mark).map(({ path, at }) => [path, at])).toStrictEqual([
          ['sounds/a.ogg', 0],
          ['sounds/b.ogg', 1],
        ])
        expect(games.add(mark, listed(files)[0], sound(10))).toBe(true)
        expect(games.missing(mark).map(({ at }) => at)).toStrictEqual([1])
        // Neither over what is there nor anywhere else.
        expect(games.add(mark, { path: 'game-project.json' } as LaterFile, sound(10))).toBe(false)
        expect(games.add(mark, { path: '../x.ogg' } as LaterFile, sound(10))).toBe(false)
        expect(fileExists(`${root}/x.ogg`)).toBe(false)
      })

      await it('one of which a part is gone, or whose note is damaged, is fetched again', async () => {
        const { games, place, root } = cache()
        const one = await place('Meadow')
        GLib.unlink(one.path)
        expect(games.find(one.mark)).toBeNull()
        expect((await place('Meadow')).path).toBe(one.path)
        expect(games.find(one.mark)).toBe(one.path)
        writeTextFile(`${root}/${one.mark}.json`, '{')
        expect(games.find(one.mark)).toBeNull()
        await place('Meadow')
        expect(games.find(one.mark)).toBe(one.path)
      })

      await it('one with a note of another maker is fetched again', async () => {
        const { games, place, root } = cache()
        const { mark, path } = await place('Meadow')
        const file = `${root}/${mark}.json`
        const note = JSON.parse(text(file))
        for (const other of [{ parts: undefined }, { parts: [1] }, { later: [{ path: 'a.ogg' }] }, { project: 3 }]) {
          writeTextFile(file, JSON.stringify({ ...note, ...other }))
          expect([games.find(mark), games.missing(mark)]).toStrictEqual([null, []])
        }
        for (const other of ['null', '[]', '7']) {
          writeTextFile(file, other)
          expect(games.find(mark)).toBeNull()
        }
        expect((await place('Meadow')).path).toBe(path)
        expect(games.find(mark)).toBe(path)
      })

      await it('keeps the three that were played last', async () => {
        const { games, place, clock } = cache()
        const placed: string[] = []
        for (const words of ['a', 'b', 'c']) {
          placed.push((await place(words)).mark)
          clock.now += DAY
        }
        // The oldest is played once more, so the second one goes.
        games.find(placed[0])
        clock.now += DAY
        placed.push((await place('d')).mark)
        expect(placed.map((mark) => games.find(mark) !== null)).toStrictEqual([true, false, true, true])
      })

      await it('clears away what an app left that ended in the middle', async () => {
        const { games, place, root } = cache()
        const { mark } = await place('a')
        writeTextFile(`${root}/${'1'.repeat(64)}.new/game-project.json`, '{}')
        writeTextFile(`${root}/${'2'.repeat(64)}/game-project.json`, '{}')
        games.tidy()
        const left = [`${'1'.repeat(64)}.new`, '2'.repeat(64), mark].map((name) => fileExists(`${root}/${name}`))
        expect(left).toStrictEqual([false, false, true])
      })

      await it('lets go of one nobody played for a month', async () => {
        const { games, place, clock, root } = cache()
        const { mark } = await place('a')
        clock.now += 29 * DAY
        games.tidy()
        expect(fileExists(`${root}/${mark}`)).toBe(true)
        clock.now += DAY
        games.tidy()
        expect([fileExists(`${root}/${mark}`), fileExists(`${root}/${mark}.json`)]).toStrictEqual([false, false])
      })
    })

    await describe('a whole game', async () => {
      await it('is the same for the run on both devices, with its title picture', async () => {
        const resource = await harvest()
        const pack = await sourceOf(resource).pack()
        const { games, root } = cache()
        const path = await games.place(pack.mark, unpackGame(pack.bytes, pack.mark))
        const later = games.missing(pack.mark)
        expect(later.map(({ path }) => path)).toContain(resource.data.startup?.title?.image?.path)
        for (const file of later) games.add(pack.mark, file, sourceOf(resource).read(file) ?? sound(1))
        expect(games.missing(pack.mark)).toStrictEqual([])
        const { resource: there } = await loadProjectAsAtlas(path)
        // Packed there again it is the same, so nothing was lost or changed on the way.
        expect((await sourceOf(there).pack()).mark).toBe(pack.mark)
        expect(path.startsWith(root)).toBe(true)
      })

      await it('takes nothing along of who built what', async () => {
        const resource = await harvest()
        const { bytes, mark } = await sourceOf(resource).pack()
        const { game } = unpackGame(bytes, mark)
        expect(game.maps.length).toBeGreaterThan(3)
        for (const map of game.maps) expect(Object.keys(map).sort()).toStrictEqual(['data', 'path'])
      })
    })
  })
}
