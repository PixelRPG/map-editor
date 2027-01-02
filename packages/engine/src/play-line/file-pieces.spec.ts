import { describe, expect, it } from '@gjsify/unit'
import type { LineMessage } from '../sync/device-line.ts'
import {
  ASKED_BYTES,
  FileGiver,
  FileTaker,
  fileWantIn,
  MAX_SENT_FILE_BYTES,
  PIECE_BYTES,
  PIECE_MS,
} from './file-pieces.ts'
import { fileMark } from './marks.ts'

const bytesOf = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 7) % 251)
/** Asked for three times. */
const SONG = bytesOf(2 * ASKED_BYTES + 5000)
type Piece = { path: string; from: number; size: number; mark: string; data: string }
const read = () => new Promise((done) => setTimeout(done, 0))

/** Both ends, with a clock that is turned by hand. */
function rig(files: Record<string, Uint8Array> = { song: SONG }) {
  const taker = new FileTaker()
  const tooLarge: string[] = []
  const reads: string[] = []
  const giver = new FileGiver({
    fileOf: async (path) => {
      reads.push(path)
      return files[path] ?? null
    },
    tooLarge: () => void tooLarge.push('!'),
  })
  const clock = { now: 0 }
  const asked: { path: string; from: number }[] = []
  /** What the guest asks for now. */
  const ask = () => {
    const word = taker.next()
    if (word) asked.push(word.payload as (typeof asked)[number])
    return word?.payload
  }
  /** What the leader answers, piece by piece. */
  const answer = async (want: unknown): Promise<Piece[]> => {
    const words: LineMessage[] = []
    const send = (word: LineMessage) => void words.push(word)
    giver.hear(send, want)
    for (let quiet = 0, before = 0; quiet < 3; quiet = words.length === before ? quiet + 1 : 0) {
      before = words.length
      clock.now += PIECE_MS
      giver.tick(clock.now)
      await read()
    }
    return words.map(({ payload }) => payload as Piece)
  }
  const take = (pieces: readonly object[]) => pieces.flatMap((piece) => taker.take(piece) ?? [])
  const bring = async () => {
    const got: { path: string; bytes: Uint8Array }[] = []
    for (let want = ask(); want; want = ask()) got.push(...take(await answer(want)))
    return got
  }
  return { taker, giver, clock, ask, answer, take, bring, asked, tooLarge, reads }
}

export default async () => {
  await describe('a file in pieces', async () => {
    await it('is whole again at the other end, and was read once', async () => {
      const { taker, bring, asked, reads } = rig()
      taker.need(['song'])
      const got = await bring()
      expect(got.map(({ path }) => path)).toStrictEqual(['song'])
      expect([...got[0].bytes]).toStrictEqual([...SONG])
      expect([asked.length, reads.length]).toStrictEqual([3, 1])
    })

    await it('is the only one that is not whole, however many are missing', async () => {
      const files = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`s${i}`, bytesOf(ASKED_BYTES + 10)]))
      const { taker, ask, bring, asked } = rig(files)
      taker.need(Object.keys(files))
      ask()
      // Nothing else is asked for before the answer.
      expect(ask()).toBe(undefined)
      taker.need([])
      taker.need(Object.keys(files))
      asked.length = 0
      expect((await bring()).length).toBe(50)
      const names = asked.map(({ path }) => path)
      expect(names.every((name, i) => name === names[i - 1] || !names.slice(0, i).includes(name))).toBe(true)
    })

    await it('is forgotten when it is not needed any more', async () => {
      const { taker, ask, answer, take } = rig({ song: SONG, bell: bytesOf(10) })
      taker.need(['song'])
      take(await answer(ask()))
      const second = await answer(ask())
      taker.need(['bell'])
      expect(take(second)).toStrictEqual([])
      expect(ask()).toStrictEqual({ path: 'bell', from: 0 })
    })

    await it('goes on where it was when another one is needed as well', async () => {
      const { taker, ask, answer, take } = rig({ song: SONG, bell: bytesOf(10) })
      taker.need(['song'])
      take(await answer(ask()))
      taker.need(['bell', 'song'])
      expect(ask()).toStrictEqual({ path: 'song', from: ASKED_BYTES })
    })
  })

  await describe('a piece', async () => {
    await it('nobody asked for changes nothing', async () => {
      const { taker, ask, answer, take, bring } = rig()
      const [good] = await answer({ path: 'song', from: 0 })
      expect(taker.take(good)).toBe(null)
      taker.need(['song'])
      const want = ask()
      for (const foreign of [{ ...good, path: 'other' }, { ...good, from: PIECE_BYTES }, null, 'x', [], { path: 7 }])
        expect(taker.take(foreign)).toBe(null)
      expect(take(await answer(want))).toStrictEqual([])
      // The same one again.
      expect(taker.take(good)).toBe(null)
      expect([...(await bring())[0].bytes]).toStrictEqual([...SONG])
    })

    await it('that is broken leaves that file out, and the next one comes', async () => {
      const [good] = await rig().answer({ path: 'song', from: 0 })
      const broken: object[] = [
        { data: '' },
        { data: 7 },
        { data: good.data.slice(4) },
        { data: `${good.data}AAAA` },
        { data: `!${good.data.slice(1)}` },
        { size: 0 },
        { size: -1 },
        { size: 1.5 },
        { size: 'many' },
        { size: MAX_SENT_FILE_BYTES + 1 },
        { mark: '' },
        { mark: 7 },
      ]
      for (const part of broken) {
        const { taker, ask, bring } = rig({ bell: bytesOf(10) })
        taker.need(['song', 'bell'])
        ask()
        expect(taker.take({ ...good, ...part })).toBe(null)
        expect((await bring()).map(({ path }) => path)).toStrictEqual(['bell'])
      }
    })

    await it('of a file that is suddenly another one leaves it out', async () => {
      for (const part of [{ size: SONG.length + 1 }, { mark: fileMark(bytesOf(9)) }]) {
        const { taker, ask, answer, take } = rig()
        taker.need(['song', 'bell'])
        take(await answer(ask()))
        const [next] = await answer(ask())
        expect(taker.take({ ...next, ...part })).toBe(null)
        expect(ask()).toStrictEqual({ path: 'bell', from: 0 })
      }
    })

    await it('with one letter changed leaves the file out at its end', async () => {
      const { taker, ask, answer } = rig({ song: bytesOf(300) })
      taker.need(['song'])
      const [piece] = await answer(ask())
      expect(taker.take({ ...piece, data: `${piece.data[0] === 'B' ? 'C' : 'B'}${piece.data.slice(1)}` })).toBe(null)
      expect(ask()).toBe(undefined)
    })
  })

  await describe('the leader', async () => {
    await it('gives one piece at a time for the whole run, to each in turn', async () => {
      const { giver } = rig()
      const got: string[] = []
      for (const name of ['one', 'two', 'three'])
        giver.hear((_: LineMessage) => void got.push(name), { path: 'song', from: 0 })
      giver.tick(1000)
      await read()
      giver.tick(1000)
      giver.tick(1000 + PIECE_MS - 1)
      expect(got).toStrictEqual(['one'])
      for (let i = 1; i < 5; i++) giver.tick(1000 + i * PIECE_MS)
      expect(got).toStrictEqual(['one', 'two', 'three', 'one', 'two'])
    })

    await it('goes on with what somebody asked for last', async () => {
      const { giver, clock } = rig({ song: SONG, bell: bytesOf(10) })
      const got: string[] = []
      const send = ({ payload }: LineMessage) => void got.push((payload as Piece).path)
      const ticks = async (times: number) => {
        for (let i = 0; i < times; i++) {
          clock.now += PIECE_MS
          giver.tick(clock.now)
          await read()
        }
      }
      giver.hear(send, { path: 'song', from: 0 })
      await ticks(2)
      giver.hear(send, { path: 'bell', from: 0 })
      await ticks(5)
      expect(got).toStrictEqual(['song', 'bell'])
      // Also while the one before is still being read.
      giver.hear(send, { path: 'other', from: 0 })
      clock.now += PIECE_MS
      giver.tick(clock.now)
      giver.hear(send, { path: 'bell', from: 0 })
      await ticks(5)
      expect(got).toStrictEqual(['song', 'bell', 'bell'])
    })

    await it('says so of a file that is gone, empty, too large or at its end', async () => {
      const nothing = { size: 0, mark: '', data: '' }
      const large = new Uint8Array(MAX_SENT_FILE_BYTES + 1)
      const { answer, tooLarge } = rig({ empty: new Uint8Array(), large, bell: bytesOf(10) })
      for (const path of ['gone', 'empty', 'large'])
        expect(await answer({ path, from: 0 })).toStrictEqual([{ path, from: 0, ...nothing }])
      expect(tooLarge.length).toBe(1)
      const end = { path: 'bell', from: ASKED_BYTES }
      expect(await answer(end)).toStrictEqual([{ ...end, ...nothing }])
    })

    await it('tells nobody who is gone', async () => {
      const { giver } = rig()
      const got: LineMessage[] = []
      const guest = (word: LineMessage) => void got.push(word)
      giver.hear(guest, { path: 'song', from: 0 })
      giver.tick(1000)
      giver.forget(guest)
      await read()
      giver.tick(2000)
      expect(got).toStrictEqual([])
    })

    await it('hears nothing in a wish that is none', async () => {
      const broken = [null, 'song', {}, { path: 'song' }, { path: '', from: 0 }, { path: 'song', from: 1 }]
      for (const wish of [...broken, { path: 'song', from: PIECE_BYTES }, { path: 'song', from: -ASKED_BYTES }])
        expect(fileWantIn(wish)).toBe(null)
    })
  })
}
