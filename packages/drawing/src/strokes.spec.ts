import { describe, expect, it } from '@gjsify/unit'

import { clearDrawing, drawing } from './drawing.ts'
import { colourAt, type Picture, pictureOf } from './picture.ts'
import { putTogether, Strokes } from './strokes.ts'

const at = (row: number, column: number) => ({ row, column })
const RED = '#d2504f'
const BLUE = '#3a6fb0'

/** What is drawn, one letter for each pixel. */
const seen = (picture: Picture) =>
  Array.from({ length: picture.height }, (_, y) =>
    Array.from(
      { length: picture.width },
      (_x, x) => ({ [RED]: 'r', [BLUE]: 'b' })[colourAt(picture, x, y) ?? ''] ?? '.',
    ).join(''),
  )

export default async () => {
  await describe('the strokes of a picture', async () => {
    const empty = () => new Strokes(pictureOf(clearDrawing({ width: 3, height: 2 })))

    await it('are one step from coming down to letting go', async () => {
      const strokes = empty()
      strokes.paint([at(0, 0)], RED)
      strokes.paint([at(0, 1)], RED)
      expect(strokes.canUndo).toBe(false)
      expect(strokes.end()).toBe(true)
      expect(seen(strokes.picture)).toStrictEqual(['rr.', '...'])
      strokes.undo()
      expect(strokes.isClear).toBe(true)
      strokes.redo()
      expect(seen(strokes.picture)).toStrictEqual(['rr.', '...'])
    })

    await it('bring back what lay under them', async () => {
      const strokes = empty()
      strokes.paint([at(1, 2)], RED)
      strokes.end()
      strokes.paint([at(1, 2), at(1, 1)], BLUE)
      strokes.end()
      strokes.paint([at(1, 2)], null)
      strokes.end()
      expect(seen(strokes.picture)).toStrictEqual(['...', '.b.'])
      strokes.undo()
      strokes.undo()
      expect(seen(strokes.picture)).toStrictEqual(['...', '..r'])
    })

    await it('are no step when nothing looks different, and pass over what is outside', async () => {
      const strokes = empty()
      strokes.paint([at(0, 0)], null)
      strokes.paint([at(-1, 0), at(0, 3)], RED)
      expect(strokes.end()).toBe(false)
      expect(strokes.canUndo).toBe(false)
      expect(strokes.undo()).toBe(false)
    })

    await it('that are dropped leave the picture and the steps as they were', async () => {
      const strokes = empty()
      strokes.paint([at(0, 0)], RED)
      strokes.end()
      strokes.undo()
      strokes.paint([at(1, 1)], BLUE)
      strokes.drop()
      expect(strokes.isClear).toBe(true)
      expect(strokes.canRedo).toBe(true)
    })

    await it('after an undo take the place of what was undone', async () => {
      const strokes = empty()
      strokes.paint([at(0, 0)], RED)
      strokes.end()
      strokes.undo()
      strokes.paint([at(1, 1)], BLUE)
      strokes.end()
      expect(strokes.canRedo).toBe(false)
    })

    await it('on several pictures at once are one step, and what was drawn on one since stays', async () => {
      const [front, side, back] = [empty(), empty(), empty()]
      const red = pictureOf(drawing(['rr.', '...'], { r: RED }))
      expect(putTogether([front, side, back], [red, red, back.picture])).toBe(true)
      expect([front, side, back].map(({ canUndo }) => canUndo)).toStrictEqual([true, true, false])
      side.undo()
      expect([front.isClear, side.isClear]).toStrictEqual([true, true])
      front.redo()
      expect([front.isClear, side.isClear]).toStrictEqual([false, false])
      side.paint([at(1, 2)], BLUE)
      side.end()
      front.undo()
      expect([front.isClear, seen(side.picture)]).toStrictEqual([true, ['rr.', '..b']])
    })

    await it('make a whole other picture one step', async () => {
      const strokes = empty()
      expect(strokes.put(pictureOf(drawing(['rrr', 'rrr'], { r: RED })))).toBe(true)
      expect(seen(strokes.picture)).toStrictEqual(['rrr', 'rrr'])
      strokes.undo()
      expect(strokes.isClear).toBe(true)
    })
  })
}
