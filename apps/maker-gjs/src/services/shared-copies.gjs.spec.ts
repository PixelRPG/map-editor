/** Coming back to somebody's game, on real folders in a new place per case. GJS only: the node target stubs `gi`. */

import { createHash } from 'node:crypto'

import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'
import { PROJECT_SNAPSHOT_VERSION, type ProjectSnapshot } from '@pixelrpg/engine'

import { fileExists, writeTextFile } from './file-io.ts'
import { gameIdOf } from './game-id.ts'
import { deleteRecursive } from './sandbox-path.ts'
import { SharedCopies } from './shared-copies.ts'

const snapshot = (gameId?: string, name = 'Meadow') =>
  ({
    version: PROJECT_SNAPSHOT_VERSION,
    projectFilename: 'game-project.json',
    project: {
      version: '1.0.0',
      id: 'g',
      name,
      maps: [{ id: 'm', type: 'map', name: 'M', path: 'm.json' }],
      spriteSets: [],
      startup: { initialMapId: 'm' },
    },
    maps: [],
    spriteSets: [],
    ...(gameId ? { gameId } : {}),
  }) as unknown as ProjectSnapshot

const tempDir = () => GLib.dir_make_tmp('pixelrpg-copies-XXXXXX')
const read = (path: string) => new TextDecoder().decode(GLib.file_get_contents(path)[1])
const MINE = 'a'.repeat(64)

function guest() {
  const root = tempDir()
  const copies = new SharedCopies(
    () => root,
    (folder) => deleteRecursive(Gio.File.new_for_path(folder)),
  )
  const join = async (roomId: string, gameId?: string) => {
    const path = await copies.place(snapshot(gameId), roomId)
    return { path, earlier: copies.settle(path) }
  }
  return { root, copies, join }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('coming back to a shared game', async () => {
      await it('leaves one copy when nothing was changed since', async () => {
        const { copies, join } = guest()
        const first = await join('abc', MINE)
        // What both built together.
        writeTextFile(first.path, 'together')
        copies.sameAsHost(first.path)
        const second = await join('abc', MINE)
        expect(second.earlier).toStrictEqual({ gone: [first.path], own: null })
        expect(fileExists(GLib.path_get_dirname(first.path))).toBe(false)
        expect(fileExists(second.path)).toBe(true)
      })

      await it('knows it as well when it was noted while both went on building, and writes the list only then', async () => {
        const { root, copies, join } = guest()
        const first = await join('abc', MINE)
        writeTextFile(first.path, 'together')
        await copies.sameAsHostNow(first.path)
        writeTextFile(`${root}/copies.json`, `${read(`${root}/copies.json`)} `)
        await copies.sameAsHostNow(first.path)
        expect(read(`${root}/copies.json`).endsWith(' ')).toBe(true)
        expect((await join('abc', MINE)).earlier.gone).toStrictEqual([first.path])
      })

      await it('goes by the last word when the one before is still being read', async () => {
        const { copies, join } = guest()
        const first = await join('abc', MINE)
        writeTextFile(`${GLib.path_get_dirname(first.path)}/long.ogg`, 'la'.repeat(4_000_000))
        const reading = copies.sameAsHostNow(first.path)
        writeTextFile(first.path, 'together')
        copies.sameAsHost(first.path)
        await reading
        expect((await join('abc', MINE)).earlier.gone).toStrictEqual([first.path])
      })

      await it('leaves one copy also where an older app wrote the list', async () => {
        const { root, join } = guest()
        const first = await join('abc', MINE)
        const [entry] = JSON.parse(read(`${root}/copies.json`)) as { dir: string; digest: string }[]
        const hash = createHash('sha256')
        const folder = GLib.path_get_dirname(first.path)
        const names = new TextDecoder().decode(
          GLib.spawn_sync(folder, ['find', '-type', 'f'], null, 4, null)[1] ?? undefined,
        )
        for (const name of names
          .trim()
          .split('\n')
          .map((line) => line.slice(2))
          .sort()) {
          const [, bytes] = GLib.file_get_contents(`${folder}/${name}`)
          hash.update(JSON.stringify([name, bytes.length])).update(bytes)
        }
        writeTextFile(`${root}/copies.json`, JSON.stringify([{ ...entry, digest: hash.digest('hex') }]))
        expect((await join('abc', MINE)).earlier.gone).toStrictEqual([first.path])
      })

      await it('finds the game again when it has another code', async () => {
        const { join } = guest()
        const first = await join('abc', MINE)
        expect((await join('xyz', MINE)).earlier.gone).toStrictEqual([first.path])
      })

      await it('writes nothing over a version the person went on with, and numbers it', async () => {
        const { copies, join } = guest()
        const first = await join('abc', MINE)
        copies.sameAsHost(first.path)
        writeTextFile(first.path, 'alone')
        const second = await join('abc', MINE)
        expect(second.earlier).toStrictEqual({ gone: [], own: { path: first.path, name: 'Meadow', version: 1 } })
        expect(read(first.path)).toBe('alone')
        writeTextFile(second.path, 'alone again')
        const third = await join('xyz', MINE)
        expect(third.earlier.own).toStrictEqual({ path: second.path, name: 'Meadow', version: 2 })
        expect([first.path, second.path, third.path].map((path) => copies.ownVersion(path))).toStrictEqual([1, 2, null])
        expect(read(second.path)).toBe('alone again')
      })

      await it('calls a version of their own what the game is called now', async () => {
        const { join } = guest()
        const first = await join('abc', MINE)
        writeTextFile(first.path, JSON.stringify({ name: 'Dragon isle' }))
        expect((await join('abc', MINE)).earlier.own?.name).toBe('Dragon isle')
      })

      await it('keeps a version of their own although the next copy is dropped', async () => {
        const { join } = guest()
        const first = await join('abc', MINE)
        writeTextFile(first.path, 'alone')
        const second = await join('abc', MINE)
        const third = await join('abc', MINE)
        expect(third.earlier).toStrictEqual({ gone: [second.path], own: null })
        expect(read(first.path)).toBe('alone')
      })

      await it('leaves the copy of another game alone', async () => {
        const { join } = guest()
        const first = await join('abc', MINE)
        expect((await join('xyz', 'b'.repeat(64))).earlier).toStrictEqual({ gone: [], own: null })
        expect((await join('uvw')).earlier).toStrictEqual({ gone: [], own: null })
        expect(fileExists(first.path)).toBe(true)
      })

      await it('deletes nothing outside its folder, whatever its list says', async () => {
        const { root, join } = guest()
        const outside = `${root}-other/game-project.json`
        writeTextFile(outside, 'mine')
        const dir = `../${GLib.path_get_basename(root)}-other`
        writeTextFile(
          `${root}/copies.json`,
          JSON.stringify([{ dir, file: 'game-project.json', roomId: 'abc', name: 'x', digest: '' }]),
        )
        expect((await join('abc')).earlier).toStrictEqual({ gone: [], own: null })
        expect(read(outside)).toBe('mine')
      })
    })

    await describe('the way back out of a copy', async () => {
      await it('has the code, the friend and the name the game has now', async () => {
        const { copies, join } = guest()
        const { path } = await join('abc', MINE)
        expect(copies.wayBack(path)).toStrictEqual({ code: 'abc', who: null, game: 'Meadow', alone: false })
        copies.joined(path, 'Mia')
        writeTextFile(path, JSON.stringify({ name: 'Dragon isle' }))
        expect(copies.wayBack(path)).toStrictEqual({ code: 'abc', who: 'Mia', game: 'Dragon isle', alone: false })
        expect(copies.builtWith(path)).toBe('Mia')
        expect(copies.all()).toStrictEqual([{ path, builtWith: 'Mia' }])
        expect(copies.wayBack('/elsewhere/game-project.json')).toBeNull()
      })

      await it('remembers who goes on alone, until they are back in', async () => {
        const { copies, join } = guest()
        const { path } = await join('abc', MINE)
        copies.goAlone(path)
        expect(copies.wayBack(path)?.alone).toBe(true)
        copies.joined(path, null)
        expect(copies.wayBack(path)?.alone).toBe(false)
      })

      await it('is over for a version of the person’s own', async () => {
        const { copies, join } = guest()
        const first = await join('abc', MINE)
        writeTextFile(first.path, 'alone')
        await join('abc', MINE)
        expect(copies.wayBack(first.path)).toBeNull()
      })
    })

    await describe('gameIdOf', async () => {
      await it('is the same for one folder every time and another for the next', async () => {
        const folder = tempDir()
        const id = gameIdOf(folder)
        expect(gameIdOf(folder)).toBe(id)
        // A disk that keeps no birthdays gives none, which is allowed.
        if (id) expect(gameIdOf(tempDir()) === id).toBe(false)
      })
    })
  })
}
