import { describe, expect, it } from '@gjsify/unit'
import { MAX_FILE_BYTES } from '../services/received-file.ts'
import type { SoundEntry } from '../types/data/index.ts'
import { RunSounds } from './run-sounds.ts'

const entry = (path: string): SoundEntry => ({ id: path, name: path, path, kind: 'sfx' })
const ogg = (length = 100) => {
  const bytes = new Uint8Array(length)
  bytes.set([...'OggS'].map((letter) => letter.charCodeAt(0)))
  return bytes
}

/** The sounds of somebody who plays along, whose game came with `here`. */
async function guest(bank: string[], here: string[] = []) {
  const kept: string[] = []
  const cleared = { times: 0 }
  const sounds = new RunSounds({
    bank: () => bank.map(entry),
    pathOf: (path) => (here.includes(path) ? `/game/${path}` : null),
    assetRoot: () => undefined,
    settings: () => undefined,
    shelf: () => ({
      keep: (_, path) => `kept:${kept.push(path)}`,
      clear: () => void cleared.times++,
    }),
    changed: () => {},
  })
  await sounds.take()
  return { sounds, kept, cleared, bank }
}

export default async () => {
  await describe('the files of a run that another device leads', async () => {
    await it('are missing when they came neither with the game nor since, each once', async () => {
      const { sounds } = await guest(['a.ogg', 'b.ogg', 'b.ogg', 'builtin:chest'], ['a.ogg'])
      expect(sounds.missing()).toStrictEqual(['b.ogg'])
      await sounds.bring('b.ogg', ogg())
      expect(sounds.missing()).toStrictEqual([])
    })

    await it('are not asked for by a name no sound has', async () => {
      const names = ['run.sh', 'game-project.json', '../a.ogg', '/etc/a.ogg', 'https://x.org/a.ogg', 'a\\b.ogg']
      expect((await guest(names)).sounds.missing()).toStrictEqual([])
    })

    await it('are not taken when nobody lacks them, or when they are no sound', async () => {
      const { sounds, kept } = await guest(['a.ogg', 'b.ogg'], ['a.ogg'])
      await sounds.bring('a.ogg', ogg())
      await sounds.bring('c.ogg', ogg())
      await sounds.bring('b.ogg', new Uint8Array(100))
      await sounds.bring('b.ogg', ogg(MAX_FILE_BYTES.sound + 1))
      expect(kept).toStrictEqual([])
    })

    await it('go at the end, and are asked for anew in the next game', async () => {
      const { sounds, cleared } = await guest(['a.ogg'])
      await sounds.bring('a.ogg', ogg())
      await sounds.end()
      expect([cleared.times, sounds.missing()]).toStrictEqual([1, ['a.ogg']])
    })

    await it('may be 64 MiB together', async () => {
      const names = Array.from({ length: 9 }, (_, i) => `${i}.ogg`)
      const { sounds, kept } = await guest(names)
      for (const name of names) await sounds.bring(name, ogg(MAX_FILE_BYTES.sound))
      expect([kept.length, sounds.missing()]).toStrictEqual([7, []])
    })
  })
}
