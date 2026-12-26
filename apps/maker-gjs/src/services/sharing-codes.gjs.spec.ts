/** The code of a shared game over the end of the app, on real folders. GJS only: the node target stubs `gi`. */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { fileExists, writeTextFile } from './file-io.ts'
import { SharingCodes } from './sharing-codes.ts'

function computer() {
  const root = GLib.dir_make_tmp('pixelrpg-codes-XXXXXX')
  const file = `${root}/data/sharing-codes.json`
  const game = (name: string) => {
    GLib.mkdir_with_parents(`${root}/${name}`, 0o755)
    return `${root}/${name}/game-project.json`
  }
  /** What the app finds each time it starts. */
  const start = () => new SharingCodes(() => file)
  return { file, game, start }
}

export default async () => {
  await on('Gjs', async () => {
    await describe('the code of a shared game', async () => {
      await it('is the same after the app was closed', async () => {
        const { game, start } = computer()
        const code = start().codeFor(game('meadow'), true)
        expect(code.length).toBe(8)
        expect(start().codeFor(game('meadow'), true)).toBe(code)
      })

      await it('belongs to one game', async () => {
        const { game, start } = computer()
        const meadow = start().codeFor(game('meadow'), true)
        const cave = start().codeFor(game('cave'), true)
        expect(cave).not.toBe(meadow)
        expect(start().codeFor(game('meadow'), true)).toBe(meadow)
      })

      await it('is another one once somebody stopped sharing', async () => {
        const { game, start } = computer()
        const [meadow, cave] = [start().codeFor(game('meadow'), true), start().codeFor(game('cave'), true)]
        start().forget(game('meadow'))
        expect(start().codeFor(game('meadow'), true)).not.toBe(meadow)
        expect(start().codeFor(game('cave'), true)).toBe(cave)
      })

      await it('is another one for a hidden game when everybody could read the old one', async () => {
        const { game, start } = computer()
        const listed = start().codeFor(game('meadow'), true)
        const hidden = start().codeFor(game('meadow'), false)
        expect(hidden).not.toBe(listed)
        expect(start().codeFor(game('meadow'), false)).toBe(hidden)
        start().shown(game('meadow'))
        expect(start().codeFor(game('meadow'), true)).toBe(hidden)
        expect(start().codeFor(game('meadow'), false)).not.toBe(hidden)
      })

      await it('remembers who was in the game until somebody stops sharing, and says it once', async () => {
        const { game, start } = computer()
        const code = start().codeFor(game('meadow'), true)
        start().codeFor(game('cave'), true)
        start().withFriends(game('meadow'), ['Ben', 'Ida'])
        expect(start().codeFor(game('cave'), true).length).toBe(8)
        expect(start().takeFriends(game('cave'))).toStrictEqual([])
        expect(start().takeFriends(game('meadow'))).toStrictEqual(['Ben', 'Ida'])
        expect(start().takeFriends(game('meadow'))).toStrictEqual([])
        expect(start().codeFor(game('meadow'), true)).toBe(code)
        start().withFriends(game('meadow'), ['Ben'])
        start().forget(game('meadow'))
        expect(start().takeFriends(game('meadow'))).toStrictEqual([])
      })

      await it('is a new one where the list is damaged', async () => {
        const { file, game, start } = computer()
        for (const text of ['{', '{}', '[["x"]]', '[["x", "../../etc"]]']) {
          writeTextFile(file, text)
          expect(start().codeFor(game('meadow'), true).length).toBe(8)
        }
        expect(fileExists(file)).toBe(true)
      })
    })
  })
}
