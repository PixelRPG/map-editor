import { describe, expect, it } from '@gjsify/unit'

import { type PixelChange, withChange } from './change.ts'
import { clearDrawing, drawing } from './drawing.ts'
import { colourAt, type Picture, pictureOf } from './picture.ts'
import { type PictureInGame, StrokesInGame } from './strokes-in-game.ts'

const at = (row: number, column: number) => ({ row, column })
const RED = '#d2504f'
const BLUE = '#3a6fb0'

const seen = ({ picture }: { picture: Picture }) =>
  Array.from({ length: picture.height }, (_, y) =>
    Array.from(
      { length: picture.width },
      (_x, x) => ({ [RED]: 'r', [BLUE]: 'b' })[colourAt(picture, x, y) ?? ''] ?? '.',
    ).join(''),
  )

/** A picture three wide and two high in a game that keeps all states of it. */
function game({ isFull = false } = {}) {
  const states: Picture[] = [pictureOf(clearDrawing({ width: 3, height: 2 }))]
  const strokes: PixelChange[] = []
  const host: PictureInGame & { friend(change: PixelChange): void; lose(): void } = {
    read: () => states.at(-1) ?? null,
    change(change) {
      if (isFull) return false
      strokes.push(change)
      states.push(withChange(states[states.length - 1], change))
      steps.readAgain()
      return true
    },
    undo: () => states.length > 1 && !!states.pop(),
    redo: () => false,
    get canUndo() {
      return states.length > 1
    },
    canRedo: false,
    friend(change) {
      states.push(withChange(states[states.length - 1], change))
      steps.readAgain()
    },
    lose: () => states.splice(0),
  }
  const steps: StrokesInGame = new StrokesInGame(host, states[0])
  return { host, strokes, steps }
}

export default async () => {
  await describe('the strokes of a picture that is in the game', async () => {
    await it('go there when they are done, with the pixels they changed and no more', async () => {
      const { steps, strokes } = game()
      steps.paint([at(0, 0), at(0, 1), at(9, 9), at(0, -1)], RED)
      steps.paint([at(0, 1)], BLUE)
      expect(strokes.length).toBe(0)
      expect(seen(steps)).toStrictEqual(['rb.', '...'])
      expect(steps.end()).toBe(true)
      expect(strokes).toStrictEqual([
        {
          cells: [
            [0, 0, RED],
            [1, 0, BLUE],
          ],
        },
      ])
      steps.paint([at(0, 0)], RED)
      expect(steps.end()).toBe(false)
      expect(strokes.length).toBe(1)
    })

    await it('are taken back where they are kept', async () => {
      const { steps } = game()
      expect(steps.undo()).toBe(false)
      steps.paint([at(1, 1)], RED)
      steps.end()
      expect(steps.canUndo).toBe(true)
      expect(steps.undo()).toBe(true)
      expect(steps.isClear).toBe(true)
    })

    await it('stay on top of what a friend draws meanwhile, and take nothing of it away', async () => {
      const { steps, host, strokes } = game()
      steps.paint([at(0, 0)], RED)
      host.friend({
        cells: [
          [0, 0, BLUE],
          [2, 1, BLUE],
        ],
      })
      expect(seen(steps)).toStrictEqual(['r..', '..b'])
      steps.end()
      expect(strokes).toStrictEqual([{ cells: [[0, 0, RED]] }])
      expect(seen(steps)).toStrictEqual(['r..', '..b'])
    })

    await it('are gone with the finger that was no stroke, and what the friend drew stays', async () => {
      const { steps, host } = game()
      steps.paint([at(0, 0)], RED)
      host.friend({ cells: [[2, 1, BLUE]] })
      steps.drop()
      expect(seen(steps)).toStrictEqual(['...', '..b'])
      host.friend({ cells: [[1, 1, BLUE]] })
      expect(seen(steps)).toStrictEqual(['...', '.bb'])
    })

    await it('are not on the page either when the game could not take them', async () => {
      const { steps } = game({ isFull: true })
      steps.paint([at(0, 0)], RED)
      expect(steps.end()).toBe(false)
      expect(steps.isClear).toBe(true)
    })

    await it('put a whole picture there as one step', async () => {
      const { steps, strokes } = game()
      expect(steps.put(pictureOf(drawing(['rr.', '..b'], { r: RED, b: BLUE })))).toBe(true)
      expect(strokes[0].cells.length).toBe(3)
      expect(steps.undo()).toBe(true)
      expect(steps.isClear).toBe(true)
    })

    await it('leave the page as it was when the picture is gone', async () => {
      const { steps, host } = game()
      steps.paint([at(0, 0)], RED)
      steps.end()
      host.lose()
      steps.readAgain()
      expect(seen(steps)).toStrictEqual(['r..', '...'])
    })
  })
}
