/** What of a sheet that somebody draws on is told to those who play along, and how often. */

import { describe, expect, it } from '@gjsify/unit'
import { MAX_PICTURE_LENGTH } from '../play-line/game-words.ts'
import type { SpriteSetData } from '../types/data/index.ts'
import { base64ToBytes } from '../utils/base64.ts'
import { ChangedSheets, SHEET_GAP_MS } from './changed-sheets.ts'

const sheet = (name: string) => ({ id: 'coat', name, sprites: [] }) as unknown as SpriteSetData
const TOO_LARGE = new Uint8Array((MAX_PICTURE_LENGTH * 3) / 4 + 1)

function drawing({ isNew = false } = {}) {
  const files: Record<string, Uint8Array | null> = { coat: Uint8Array.of(0), hat: Uint8Array.of(0) }
  const data: Record<string, SpriteSetData> = { coat: sheet('Coat'), hat: sheet('Hat') }
  const before = isNew ? {} : { ...data }
  let largeOnes = 0
  let reads = 0
  const sheets = new ChangedSheets({
    before: (id) => (before as typeof data)[id],
    pictureOf: (id) => {
      reads++
      return files[id]
    },
    tooLarge: () => void largeOnes++,
  })
  /** What a word brings, in short. */
  const next = (atMs: number) => {
    const word = sheets.next(atMs)
    if (!word) return null
    const picture = word.picture === undefined ? '' : ` picture ${base64ToBytes(word.picture)[0]}`
    return `${word.id}${word.data ? ` "${word.data.name}"` : ''}${picture}`
  }
  return {
    sheets,
    next,
    data,
    draw(id: string, pixels: number | Uint8Array | null) {
      files[id] = typeof pixels === 'number' ? Uint8Array.of(pixels) : pixels
      sheets.note(id, () => data[id])
    },
    counts: () => ({ largeOnes, reads }),
  }
}

export default async () => {
  await describe('a sheet somebody draws on while friends play', async () => {
    await it('crosses at the end of a stroke, and only as its picture', async () => {
      const { draw, next } = drawing()
      draw('coat', 1)
      expect([next(0), next(SHEET_GAP_MS)]).toStrictEqual(['coat picture 1', null])
    })

    await it('crosses at most twice in a second, each time as it is by then, and the last stroke always', async () => {
      const { draw, next } = drawing()
      const told: unknown[] = []
      // A stroke each 50 ms, for two seconds.
      for (let stroke = 1; stroke <= 40; stroke++) {
        draw('coat', stroke)
        told.push(next(stroke * 50))
      }
      for (let atMs = 2050; atMs < 4000; atMs += 50) told.push(next(atMs))
      expect(told.filter(Boolean)).toStrictEqual([1, 11, 21, 31, 40].map((stroke) => `coat picture ${stroke}`))
    })

    await it('shares those two with every other sheet, and the one that waits longest is next', async () => {
      const { draw, next } = drawing()
      const told: unknown[] = []
      for (let i = 0; i < 4; i++) {
        draw('coat', 10 + i)
        if (i === 1) draw('hat', 20)
        told.push(next(i * SHEET_GAP_MS))
      }
      expect(told).toStrictEqual(['coat picture 10', 'coat picture 11', 'hat picture 20', 'coat picture 13'])
    })

    await it('says what was changed beside the picture, and leaves the picture out when that is the same', async () => {
      const { draw, next, data } = drawing()
      draw('coat', 1)
      next(0)
      data.coat = sheet('Long coat')
      draw('coat', 1)
      expect(next(1000)).toBe('coat "Long coat"')
      draw('coat', 2)
      expect(next(2000)).toBe('coat picture 2')
    })

    await it('is whole when the others have never heard of it', async () => {
      const { draw, next } = drawing({ isNew: true })
      draw('coat', 1)
      expect(next(0)).toBe('coat "Coat" picture 1')
    })

    await it('says nothing of a stroke that was taken back before its turn came', async () => {
      const { draw, next } = drawing()
      draw('coat', 1)
      next(0)
      draw('coat', 2)
      draw('coat', 1)
      expect(next(1000)).toBe(null)
      // One that had crossed is taken back there as well.
      draw('coat', 2)
      next(1000)
      draw('coat', 1)
      expect(next(2000)).toBe('coat picture 1')
    })

    await it('stays here when its picture is too large, and what is said about it crosses', async () => {
      const { draw, next, data, sheets, counts } = drawing()
      data.coat = sheet('Long coat')
      draw('coat', TOO_LARGE)
      expect([next(0), counts().largeOnes, sheets.pictureNow('coat')?.mark]).toStrictEqual([
        'coat "Long coat"',
        1,
        null,
      ])
      // Made smaller again it is like any other.
      draw('coat', 3)
      expect(next(1000)).toBe('coat picture 3')
    })

    await it('reads its picture once for each change, however often a scene asks', async () => {
      const { draw, next, sheets, counts } = drawing()
      draw('coat', 1)
      sheets.pictureNow('coat')
      sheets.pictureNow('coat')
      next(0)
      expect(counts().reads).toBe(1)
      draw('coat', null)
      expect([next(1000), sheets.pictureNow('coat')?.mark, sheets.pictureNow('hat')]).toStrictEqual([
        null,
        null,
        undefined,
      ])
    })
  })
}
