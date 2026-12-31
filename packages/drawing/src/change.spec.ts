import { describe, expect, it } from '@gjsify/unit'

import { changeBetween, inOneChange, withChange } from './change.ts'
import { DrawingProblem } from './drawing.error.ts'
import { drawing } from './drawing.ts'
import { withBlock } from './edits.ts'
import { drawingOf, pictureOf } from './picture.ts'
import { refusalOf } from './refusal.fixture.ts'

const colours = { r: '#b32a45', g: '#4da843', s: '#14322846' }
const before = drawing(['rr.', 'rg.'], colours)
const after = withBlock(before, { row: 0, column: 1 }, ['.s', 'gr'])
const [old, now] = [before, after].map(pictureOf)

export default async () => {
  await describe('change', async () => {
    await it('is the pixels that are other ones now, in their colours', async () => {
      expect(changeBetween(old, now).cells).toStrictEqual([
        [1, 0, null],
        [2, 0, '#14322846'],
        [2, 1, '#b32a45'],
      ])
      expect(changeBetween(old, old).cells).toStrictEqual([])
    })

    await it('makes the new picture of the old one, and the old one again', async () => {
      const there = withChange(old, changeBetween(old, now))
      expect([...there.data]).toStrictEqual([...now.data])
      expect([...withChange(there, changeBetween(now, old)).data]).toStrictEqual([...old.data])
      expect(drawingOf(old, colours)).toStrictEqual(before)
    })

    await it('leaves alone what somebody else drew beside it', async () => {
      const theirs = withChange(old, { cells: [[0, 1, '#4da843']] })
      expect(drawingOf(withChange(theirs, changeBetween(old, now)), colours).rows).toStrictEqual(['r.s', 'ggr'])
    })

    await it('takes rows with bytes to spare, and does not see a colour that hides in a clear pixel', async () => {
      const padded = { data: new Uint8Array([1, 2, 3, 255, 9, 9, 9, 9, 1, 2, 3, 0, 9, 9, 9, 9]), width: 1, height: 2 }
      const plain = { data: new Uint8Array([1, 2, 3, 255, 0, 0, 0, 0]), width: 1, height: 2 }
      const read = { ...padded, stride: 8 }
      expect(changeBetween(read, plain).cells).toStrictEqual([])
      const changed = withChange(read, { cells: [[0, 0, '#040506']] })
      expect([...changed.data]).toStrictEqual([4, 5, 6, 255, 1, 2, 3, 0])
      expect(changed.stride).toBeUndefined()
      expect(padded.data[0]).toBe(1)
    })

    await it('refuses a pixel outside, and pictures of two sizes', async () => {
      const outside = refusalOf(() => withChange(old, { cells: [[3, 0, null]] }))
      expect(outside?.problem).toBe(DrawingProblem.Outside)
      expect(outside?.message).toBe('The pixel at row 0, column 3 is not inside the picture of 3x2.')
      const sizes = refusalOf(() => changeBetween(old, pictureOf(drawing(['r'], colours))))
      expect(sizes?.problem).toBe(DrawingProblem.Size)
      expect(sizes?.message).toBe('One picture is 3x2, the other one 1x1.')
    })

    await it('makes one of two, and the later counts', async () => {
      const first = {
        cells: [
          [0, 0, '#b32a45'],
          [1, 0, '#4da843'],
        ],
      } as const
      const then = {
        cells: [
          [1, 0, null],
          [2, 1, '#b32a45'],
        ],
      } as const
      expect(inOneChange(first, then)).toStrictEqual({
        cells: [
          [0, 0, '#b32a45'],
          [1, 0, null],
          [2, 1, '#b32a45'],
        ],
      })
    })
  })
}
