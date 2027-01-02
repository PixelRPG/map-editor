/** Somebody gives the game other sounds while a friend plays on another device. */

import { describe, expect, it } from '@gjsify/unit'
import { FILE_PIECE_KIND, FILE_WANT_KIND, MAX_SENT_FILE_BYTES, PIECE_BYTES } from '../play-line/file-pieces.ts'
import type { Weather } from '../play-line/made-up-line.fixture.ts'
import { EDIT_KIND, PLACES_KIND } from '../play-line/messages.ts'
import { opusOf } from '../services/sound-files.fixture.ts'
import type { SoundEntry } from '../types/data/index.ts'
import { DOM_AVAILABLE } from './played-project.ts'
import { oggOf, sound, soundsForTwo } from './sounds-rig.ts'

const BELL = sound('bell')
const FROG = sound('frog')
const SONG = sound('song', { kind: 'music' })
const TUNE = sound('tune', { kind: 'music' })
const FILES = {
  'sounds/bell.ogg': oggOf(3000),
  'sounds/frog.ogg': oggOf(60_000),
  'sounds/song.ogg': oggOf(5000),
  'sounds/tune.ogg': oggOf(7000),
}

type Rig = Awaited<ReturnType<typeof soundsForTwo>>

/** One case, with the real sound put back behind it. */
async function withSounds(
  bank: readonly SoundEntry[],
  run: (rig: Rig) => Promise<void>,
  files: Record<string, Uint8Array> = FILES,
  weather?: Weather,
): Promise<void> {
  const rig = await soundsForTwo(files, bank, weather && { weather })
  try {
    await run(rig)
  } finally {
    rig.end()
  }
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a sound that is new in a run', async () => {
    await it('is heard by the friend as soon as its file is there, and not before', async () => {
      await withSounds([BELL], async (rig) => {
        await rig.give(BELL, FROG)
        expect(await rig.hear('frog')).toStrictEqual([])
        await rig.pass(1500)
        expect(await rig.hear('frog')).toStrictEqual(['kept:1'])
        expect([...rig.kept[0]]).toStrictEqual([...FILES['sounds/frog.ogg']])
        expect(rig.along.problem).toBe(null)
      })
    })

    await it('comes also in a game that had none', async () => {
      await withSounds([], async (rig) => {
        await rig.give(BELL)
        await rig.pass(1000)
        expect(await rig.hear('bell')).toStrictEqual(['kept:1'])
      })
    })

    await it('needs no file when it is one of the app', async () => {
      await withSounds([BELL], async (rig) => {
        await rig.give(BELL, sound('chest', { path: 'builtin:chest' }))
        await rig.pass(1000)
        expect([rig.said, rig.along.problem]).toStrictEqual([[], null])
      })
    })

    await it('is asked for by a friend who was away, and once', async () => {
      await withSounds([BELL], async (rig) => {
        rig.leave()
        await rig.pass(300)
        await rig.give(BELL, FROG)
        const line = rig.newLine()
        rig.listen(line)
        rig.engine.together.lead(line.host, { name: 'Fox', place: 1 })
        const along = rig.guest.game.engine.together.playAlong(line.guest)
        await rig.pass(3000)
        expect([(await rig.hear('frog'))[0], along.problem]).toStrictEqual(['kept:1', null])
        await rig.goTo('cave')
        await rig.goTo('room')
        expect([rig.kept.length, rig.said.filter(({ kind }) => kind === FILE_PIECE_KIND).length]).toStrictEqual([
          1,
          Math.ceil(60_000 / PIECE_BYTES),
        ])
      })
    })

    await it('is the one it is now for a friend who was away when it got another file', async () => {
      await withSounds([BELL], async (rig) => {
        rig.leave()
        await rig.pass(300)
        await rig.give({ ...BELL, path: 'sounds/frog.ogg' })
        const line = rig.newLine()
        rig.engine.together.lead(line.host, { name: 'Fox', place: 1 })
        rig.guest.game.engine.together.playAlong(line.guest)
        await rig.pass(3000)
        expect((await rig.hear('bell'))[0]).toBe('kept:1')
      })
    })

    await it('comes whole over the next line when the first one breaks in the middle', async () => {
      await withSounds([BELL], async (rig) => {
        await rig.give(BELL, FROG)
        rig.line.hangUp()
        await rig.pass(300)
        const line = rig.newLine()
        rig.engine.together.lead(line.host, { name: 'Fox', place: 1, isBack: true })
        rig.guest.game.engine.together.playAlong(line.guest)
        await rig.pass(3000)
        expect(rig.kept.map((bytes) => bytes.length)).toStrictEqual([60_000])
      })
    })
  })

  await describe('a sound that is deleted in a run', async () => {
    await it('is silent from its next start on', async () => {
      await withSounds([BELL, FROG], async (rig) => {
        expect((await rig.hear('bell')).length).toBe(1)
        await rig.give(FROG)
        expect([await rig.hear('bell'), (await rig.hear('frog')).length]).toStrictEqual([[], 1])
      })
    })

    await it('is forgotten when half of its file is there', async () => {
      await withSounds([BELL], async (rig) => {
        await rig.give(BELL, FROG)
        await rig.give(BELL)
        rig.said.length = 0
        await rig.pass(2000)
        expect([rig.kept.length, rig.said.filter(({ kind }) => kind === FILE_PIECE_KIND).length <= 1]).toStrictEqual([
          0,
          true,
        ])
      })
    })
  })

  await describe('music in a run', async () => {
    await it('of a new sound begins when it is there, and nothing plays until then', async () => {
      await withSounds([SONG], async (rig) => {
        await rig.music('song')
        expect(rig.playing()).toBe('song')
        rig.holdFiles(true)
        await rig.give(SONG, TUNE)
        await rig.music('tune')
        expect(rig.playing()).toBe(null)
        rig.holdFiles(false)
        await rig.pass(1000)
        expect([rig.playing(), rig.streams.at(-1)]).toStrictEqual(['tune', 'kept:1'])
      })
    })

    await it('that is deleted ends, and one with another file changes over', async () => {
      await withSounds([SONG, TUNE], async (rig) => {
        await rig.music('song')
        await rig.give({ ...SONG, path: 'sounds/bell.ogg' }, TUNE)
        await rig.pass(1000)
        expect([rig.playing(), rig.streams.at(-1), rig.streams.length]).toStrictEqual(['song', 'kept:1', 2])
        await rig.give(TUNE)
        await rig.pass(100)
        expect(rig.playing()).toBe(null)
      })
    })
  })

  await describe('a long sound on a narrow line', async () => {
    /** So late is what everybody does, and an edit of the map, while the friend walks up and down for six seconds. */
    const delays = async (isLong: boolean) => {
      const late: { places: number[]; edits: number[] } = { places: [], edits: [] }
      const files = { 'sounds/long.ogg': oggOf(MAX_SENT_FILE_BYTES) }
      const run = async (rig: Rig) => {
        const now = () => Math.max(rig.leader.lastMs, rig.guest.lastMs)
        const { host, guest } = rig.line
        const sent: number[] = []
        const { sendFast } = host
        host.sendFast = (word) => {
          const payload = { ...(word.payload as object), sentAs: sent.length }
          sendFast(word.kind === PLACES_KIND ? { ...word, payload } : word)
          if (word.kind === PLACES_KIND) sent.push(now())
        }
        guest.events.on('fast-message', ({ kind, payload }) => {
          if (kind === PLACES_KIND) late.places.push(now() - sent[(payload as { sentAs: number }).sentAs])
        })
        let editedAt = 0
        guest.events.on('message', ({ kind }) => void (kind === EDIT_KIND && late.edits.push(now() - editedAt)))
        if (isLong) await rig.give(sound('long'))
        rig.said.length = 0
        for (let second = 0; second < 6; second++) {
          rig.guest.wish = { moveX: second % 2 ? 1 : -1 }
          editedAt = now()
          rig.engine.mapAirChanged('room')
          await rig.pass(1000)
        }
        const pieces = rig.said.filter(({ kind }) => kind === FILE_PIECE_KIND).length
        expect([pieces > 60, rig.along.problem]).toStrictEqual([isLong, null])
      }
      await withSounds([], run, files, { delayMs: 50, jitterMs: 12, kbitPerSecond: 2000, seed: 5 })
      const inOrder = late.places.sort((a, b) => a - b)
      return { mostPlaces: inOrder[Math.floor(inOrder.length * 0.95)], edit: Math.max(...late.edits) }
    }

    await it('hardly delays what everybody does, nor an edit', async () => {
      const [alone, beside] = [await delays(false), await delays(true)]
      expect([beside.mostPlaces - alone.mostPlaces < 50, beside.edit - alone.edit < 70]).toStrictEqual([true, true])
    })
  })

  await describe('a file that is not as it should be', async () => {
    await it('stays at the leader when it is too large, who hears that once in a run', async () => {
      const files = {
        ...FILES,
        'sounds/bell.ogg': oggOf(MAX_SENT_FILE_BYTES + 1),
        'sounds/song.ogg': oggOf(MAX_SENT_FILE_BYTES + 1),
      }
      await withSounds(
        [],
        async (rig) => {
          await rig.give(BELL, SONG, FROG)
          await rig.pass(3000)
          expect([rig.tooLarge, rig.kept.length, rig.along.problem]).toStrictEqual([['sound'], 1, null])
        },
        files,
      )
    })

    await it('is silent as a noise when it is longer than one may be, and plays as music', async () => {
      const files = { ...FILES, 'sounds/hours.ogg': opusOf(600), 'sounds/song.ogg': opusOf(600) }
      const song = sound('song', { kind: 'music' })
      await withSounds(
        [],
        async (rig) => {
          await rig.give(sound('hours'), song, BELL)
          await rig.pass(4000)
          expect([await rig.hear('hours'), await rig.hear('bell')]).toStrictEqual([[], ['kept:3']])
          await rig.music('song')
          expect([rig.playing(), rig.along.problem]).toStrictEqual(['song', null])
          // Somebody makes a noise of it, whose file is here already.
          await rig.give({ ...song, kind: 'sfx' }, BELL)
          await rig.pass(1000)
          expect([await rig.hear('song'), rig.kept.length]).toStrictEqual([[], 3])
        },
        files,
      )
    })

    await it('stays silent when it is no sound, was changed on its way or is missing', async () => {
      await withSounds(
        [],
        async (rig) => {
          const { send } = rig.line.host
          rig.line.host.send = (word) => {
            const piece = word.payload as { path?: string; from?: number; data?: string }
            const isBent =
              word.kind === FILE_PIECE_KIND && piece.path === 'sounds/frog.ogg' && piece.from === PIECE_BYTES
            send(isBent ? { ...word, payload: { ...piece, data: `AAAA${piece.data?.slice(4)}` } } : word)
          }
          await rig.give(sound('text'), FROG, sound('nowhere'), BELL)
          await rig.pass(4000)
          expect([rig.kept.map((bytes) => bytes.length), rig.along.problem]).toStrictEqual([[3000], null])
          expect(await rig.hear('bell')).toStrictEqual(['kept:1'])
        },
        { ...FILES, 'sounds/text.ogg': new Uint8Array(100) },
      )
    })

    await it('is given to nobody any more once its sound is deleted', async () => {
      await withSounds([BELL, FROG], async (rig) => {
        const want = { kind: FILE_WANT_KIND, payload: { path: 'sounds/bell.ogg', from: 0 } }
        rig.line.guest.send(want)
        await rig.pass(300)
        await rig.give(FROG)
        rig.line.guest.send(want)
        await rig.pass(300)
        const answers = rig.said.filter(({ kind }) => kind === FILE_PIECE_KIND)
        expect(answers.map(({ payload }) => (payload as { size: number }).size)).toStrictEqual([3000, 0])
      })
    })

    await it('gives nothing away that is no sound of the game', async () => {
      // Somebody who builds along may have named these. An address is read otherwise than a name.
      const named = ['game-project.json', 'sounds/a%2f..%2f..%2fb.ogg', 'sounds/notes.txt?a.ogg', 'notes.txt#a.ogg']
      const bank = [BELL, sound('text'), ...named.map((path, i) => sound(`n${i}`, { path }))]
      const files = { ...FILES, 'sounds/text.ogg': new Uint8Array(100) }
      const run = async (rig: Rig) => {
        rig.reads.length = 0
        const asked = ['../secret.ogg', 'sounds/frog.ogg', 'builtin:chest', 'sounds/text.ogg', ...named]
        for (const path of asked) {
          rig.line.guest.send({ kind: FILE_WANT_KIND, payload: { path, from: 0 } })
          await rig.pass(300)
        }
        const answers = rig.said.filter(({ kind }) => kind === FILE_PIECE_KIND)
        expect([rig.reads, answers.map(({ payload }) => (payload as { size: number }).size)]).toStrictEqual([
          ['sounds/text.ogg'],
          asked.map(() => 0),
        ])
      }
      await withSounds(bank, run, files)
    })
  })
}
