/** What is in a folder, without reading all of it again. GJS only: the node target stubs `gi`. */

import GLib from '@girs/glib-2.0'
import { describe, expect, it, on } from '@gjsify/unit'

import { deleteFile, writeBinaryFile, writeTextFile } from './file-io.ts'
import { FolderDigest } from './folder-digest.ts'

function folder() {
  const root = GLib.dir_make_tmp('pixelrpg-digest-XXXXXX')
  const at = (name: string) => `${root}/${name}`
  const write = (name: string, words: string) => void writeTextFile(at(name), words)
  write('game-project.json', '{}')
  write('maps/a.json', 'aaaa')
  write('maps/b.json', 'bbbb')
  return { root, at, write }
}

/** Longer than a disk takes for the next step of its clock. */
const settle = () => GLib.usleep(30_000)

export default async () => {
  await on('Gjs', async () => {
    await describe('what is in a folder', async () => {
      await it('is the same as read anew, whatever happened to the files', async () => {
        const { root, at, write } = folder()
        const digest = new FolderDigest()
        const seen = new Set<string | null>()
        const steps: (() => void)[] = [
          () => {},
          // As long as before, and at once.
          () => write('maps/a.json', 'cccc'),
          () => write('maps/a.json', 'dddd'),
          () => GLib.rename(at('maps/a.json'), at('maps/c.json')),
          () => write('sounds/new.ogg', 'la la'),
          () => void deleteFile(at('maps/b.json')),
          () => GLib.rename(at('sounds/new.ogg'), at('maps/b.json')),
        ]
        for (const waits of [false, true]) {
          for (const step of steps) {
            step()
            if (waits) settle()
            const now = digest.of(root)
            expect(now).toBe(new FolderDigest().of(root))
            expect(await digest.later(root)).toBe(now)
            seen.add(now)
          }
        }
        expect(seen.has(null)).toBe(false)
        expect(seen.size >= steps.length).toBe(true)
      })

      await it('reads only what changed', async () => {
        const { root, at, write } = folder()
        const digest = new FolderDigest()
        settle()
        digest.of(root)
        const { known } = digest as unknown as { known: Map<string, { hash: string }> }
        const [a, b] = ['maps/a.json', 'maps/b.json'].map((name) => known.get(at(name)))
        write('maps/a.json', 'cccc')
        settle()
        digest.of(root)
        const after = (digest as unknown as { known: typeof known }).known
        expect([
          after.get(at('maps/a.json'))?.hash === a?.hash,
          after.get(at('maps/b.json'))?.hash === b?.hash,
        ]).toStrictEqual([false, true])
        // What it remembers is what it goes by.
        const kept = after.get(at('maps/b.json'))
        if (kept) kept.hash = 'remembered'
        expect(digest.of(root)).not.toBe(new FolderDigest().of(root))
      })

      await it('does not say anything of a big file that changed before it was read', async () => {
        const { root, at } = folder()
        writeBinaryFile(at('sounds/long.ogg'), new Uint8Array(9_000_000))
        const digest = new FolderDigest()
        const reading = digest.later(root)
        writeBinaryFile(at('sounds/long.ogg'), new Uint8Array(9_000_000).fill(1))
        expect(await reading).toBeNull()
        expect(await digest.later(root)).toBe(new FolderDigest().of(root))
      })

      await it('is the folder of that moment, though a small file changed while a big one was read', async () => {
        const { root, at, write } = folder()
        writeBinaryFile(at('sounds/long.ogg'), new Uint8Array(9_000_000))
        const before = new FolderDigest().of(root)
        const reading = new FolderDigest().later(root)
        write('maps/a.json', 'cccc')
        expect(await reading).toBe(before)
      })
    })
  })
}
