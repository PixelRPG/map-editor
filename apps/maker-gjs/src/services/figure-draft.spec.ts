import { describe, expect, it } from '@gjsify/unit'
import {
  type ChangedPixel,
  drawing,
  drawingOf,
  emptyPicture,
  type Picture,
  type PictureInGame,
} from '@pixelrpg/drawing'

import { FigureDraft, figureOfPage, pageOfFigure } from './figure-draft.ts'

const C = { a: '#ff0000', b: '#0000ff', w: '#ffffff' }
const SIZE = { width: 4, height: 4 }
const cells = (letter: keyof typeof C | null, ...places: [number, number][]): { cells: ChangedPixel[] } => ({
  cells: places.map(([x, y]) => [x, y, letter && C[letter]]),
})
const BODY: [number, number][] = [
  [1, 1],
  [2, 1],
  [1, 2],
  [2, 2],
  [1, 3],
  [2, 3],
]
const rowsOf = (picture: Picture | null) => picture && drawingOf(picture, C).rows
const rows = (game: PictureInGame) => rowsOf(game.read())
const EMPTY = drawing(['....', '....', '....', '....'], C).rows
const STEP = ['.aa.', '.aa.', '.a..', '.a..']

export default async () => {
  await describe('a figure somebody is drawing', async () => {
    await it('walks after each stroke, and tells of it', async () => {
      const draft = new FigureDraft(SIZE)
      const [standing, step] = [draft.paper('down', 0), draft.paper('down', 1)]
      let told = 0
      const stop = draft.follow(() => told++)
      expect(draft.shown('up')).toStrictEqual([])
      expect(standing.change(cells('a', ...BODY))).toBe(true)
      expect(rows(step)).toStrictEqual(STEP)
      // From behind one sees the face, and the small picture stays empty.
      expect(draft.shown('up').map(rowsOf)).toStrictEqual(draft.shown('down').map(rowsOf))
      expect(rows(draft.paper('up', 0))).toStrictEqual(EMPTY)
      expect([standing.undo(), standing.canUndo, standing.undo()]).toStrictEqual([true, false, false])
      expect([rows(step), draft.pictures]).toStrictEqual([EMPTY, null])
      expect([standing.redo(), standing.canRedo]).toStrictEqual([true, false])
      expect(told).toBe(3)
      stop()
      standing.undo()
      expect(told).toBe(3)
    })

    await it('keeps what is drawn on a step, with an Undo of its own', async () => {
      const draft = new FigureDraft(SIZE)
      const [standing, step, other] = [0, 1, 2].map((at) => draft.paper('left', at))
      standing.change(cells('a', ...BODY))
      step.change(cells('w', [0, 0]))
      step.change(cells(null, [1, 0]))
      // Both get the colour the hand drew there, and the next one is another again.
      standing.change(cells('b', [2, 1]))
      expect(rows(step)).toStrictEqual(['w.b.', '.aa.', '.a..', '.a..'])
      expect(rows(other)).toStrictEqual(['.ab.', '.aa.', '..a.', '..a.'])
      step.undo()
      expect(rows(step)).toStrictEqual(['wab.', '.aa.', '.a..', '.a..'])
      expect(rows(standing)?.[1]).toBe('.ab.')
    })

    await it('makes a step anew for whoever empties it', async () => {
      const draft = new FigureDraft(SIZE)
      const [standing, step] = [draft.paper('down', 0), draft.paper('down', 1)]
      standing.change(cells('a', ...BODY))
      step.change(cells('w', [0, 0]))
      const all = [0, 1, 2, 3].flatMap((y) => [0, 1, 2, 3].map((x): [number, number] => [x, y]))
      expect(step.change(cells(null, ...all))).toBe(true)
      expect(rows(step)).toStrictEqual(STEP)
      step.undo()
      expect(rows(step)?.[0]).toBe('waa.')
    })

    await it('is the same after it was a file, with what was wiped on a step', async () => {
      const draft = new FigureDraft(SIZE)
      draft.paper('down', 0).change(cells('a', ...BODY))
      draft.paper('down', 1).change(cells('w', [0, 0]))
      draft.paper('down', 1).change(cells(null, [1, 0]))
      draft.paper('up', 2).change(cells('b', [3, 3]))
      const saved = figureOfPage(pageOfFigure(draft.figure))
      expect(saved).not.toBe(null)
      const again = new FigureDraft(SIZE, saved ?? undefined)
      for (const way of ['down', 'left', 'up'] as const) {
        const both = [draft, again].map((one) => [0, 1, 2].map((at) => rows(one.paper(way, at))))
        expect(both[1]).toStrictEqual(both[0])
      }
      // The step still follows the one that stands, where nobody drew on it.
      again.paper('down', 0).change(cells('b', [1, 1], [2, 1]))
      expect(rows(again.paper('down', 1))?.[0]).toBe('w.b.')
      expect(figureOfPage(emptyPicture({ width: 16, height: 16 }))).toBe(null)
    })
  })
}
