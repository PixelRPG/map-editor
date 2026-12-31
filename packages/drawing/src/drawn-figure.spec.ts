import { describe, expect, it } from '@gjsify/unit'

import { type ChangedPixel, changeBetween } from './change.ts'
import { type DrawnFigure, type DrawnSide, figurePictures, sidePictures } from './drawn-figure.ts'
import { drawing } from './drawing.ts'
import { DrawingProblem } from './drawing.error.ts'
import { emptyPicture } from './montage.ts'
import { drawingOf, type Picture, pictureOf } from './picture.ts'
import { refusalOf } from './refusal.fixture.ts'

const C = { a: '#ff0000', b: '#0000ff', c: '#00ff00', w: '#ffffff' }
const picture = (...rows: string[]) => pictureOf(drawing(rows, C))
const rowsOf = (one: Picture) => drawingOf(one, C).rows
const own = (first: ChangedPixel[], second: ChangedPixel[] = []): DrawnSide['own'] => [
  { cells: first },
  { cells: second },
]

const nothing: DrawnSide = { standing: emptyPicture({ width: 4, height: 4 }) }
const front: DrawnSide = { standing: picture('.aa.', '.ab.', '.bb.', '.a.b') }
const side: DrawnSide = { standing: picture('....', '.cb.', '.cc.', '.c.b') }
const back: DrawnSide = { standing: picture('....', '.ww.', '.ww.', '.w.w') }
const all = (figure: Partial<DrawnFigure>) =>
  figurePictures({ down: nothing, left: nothing, up: nothing, ...figure })?.map(rowsOf)
const three = (one: DrawnSide) => sidePictures(one).map(rowsOf)
const turned = (rows: readonly string[]) => rows.map((row) => [...row].reverse().join(''))

export default async () => {
  await describe('a figure drawn by hand', async () => {
    await it('has its steps made of the one that stands, also when it begins in the top row', async () => {
      expect(three(front)).toStrictEqual([
        ['.aa.', '.ab.', '.bb.', '.a.b'],
        ['.ab.', '.bb.', '.a..', '.a..'],
        ['.ab.', '.bb.', '...b', '...b'],
      ])
    })

    await it('keeps what was drawn and wiped on a step when the one that stands changes', async () => {
      const drawn = own([
        [3, 0, '#ffffff'],
        [1, 1, null],
      ])
      expect(three({ ...front, own: drawn })[1]).toStrictEqual(['.abw', '..b.', '.a..', '.a..'])
      const other = { standing: picture('.cc.', '.cc.', '.cc.', '.c.c'), own: drawn }
      expect(three(other)[1]).toStrictEqual(['.ccw', '..c.', '.c..', '.c..'])
      expect(three(other)[2]).toStrictEqual(['.cc.', '.cc.', '...c', '...c'])
    })

    await it('stands still in its steps where none can be made', async () => {
      const dot = picture('....', '.a..', '....', '....')
      expect(three({ standing: dot })).toStrictEqual([rowsOf(dot), rowsOf(dot), rowsOf(dot)])
      const data = Uint8Array.from({ length: 10 * 10 * 4 }, (_, at) => (at % 4 === 3 ? 255 : at % 4 === 0 ? at / 4 : 0))
      const colourful = { data, width: 10, height: 10 }
      const steps = sidePictures({ standing: colourful }).slice(1)
      expect(steps.map((step) => changeBetween(colourful, step).cells.length)).toStrictEqual([0, 0])
    })

    await it('has twelve pictures in the order of a sheet, the right side mirrored from the left', async () => {
      const left = three(side)
      const expected = [...three(back), ...three(front), ...left, ...left.map(turned)]
      expect(all({ down: front, left: side, up: back })).toStrictEqual(expected)
    })

    await it('shows the front where a side is empty, or whichever was drawn', async () => {
      const face = three({ ...front, own: own([[0, 0, '#ffffff']]) })
      const faces = [...face, ...face, ...face, ...face.map(turned)]
      expect(all({ down: { ...front, own: own([[0, 0, '#ffffff']]) } })).toStrictEqual(faces)
      // From behind one sees the face, not the side that somebody drew as well.
      expect(all({ down: front, left: side })?.slice(0, 3)).toStrictEqual(three(front))
      const [behind, sideways] = [three(back), three(side)]
      expect(all({ up: back })).toStrictEqual([...behind, ...behind, ...behind, ...behind.map(turned)])
      expect(all({ left: side, up: back })?.slice(3, 6)).toStrictEqual(sideways)
    })

    await it('never vanishes in the middle of a walk', async () => {
      const onStep = all({ down: { ...nothing, own: own([], [[1, 1, '#ffffff']]) } })
      const dot = ['....', '.w..', '....', '....']
      expect(onStep?.slice(3, 6)).toStrictEqual([dot, dot, dot])
      const wiped = [0, 1, 2, 3].flatMap((y) => [0, 1, 2, 3].map((x): ChangedPixel => [x, y, null]))
      expect(all({ down: { ...front, own: own(wiped) } })?.[4]).toStrictEqual(rowsOf(front.standing))
    })

    await it('is no figure while nothing is drawn, and has one size', async () => {
      expect(figurePictures({ down: nothing, left: nothing, up: nothing })).toBe(null)
      const small = { standing: emptyPicture({ width: 2, height: 4 }) }
      const refusal = refusalOf(() => figurePictures({ down: front, left: side, up: small }))
      expect(refusal?.problem).toBe(DrawingProblem.Size)
    })
  })
}
