import { describe, expect, it } from '@gjsify/unit'

import { type Remark, RemarkKind, remarksOn, remarksOnTop, seamRemarks, walkRemarks } from './checks.ts'
import { drawing } from './drawing.ts'
import { withRows } from './edits.ts'

const C = { o: '#27305e', b: '#5a8ad6', w: '#ffffff', p: '#5a8ad8' }
const ball = drawing(
  ['..oooo..', '.obbbbo.', 'obbbbbbo', 'obbbbbbo', 'obbbbbbo', 'obbbbbbo', '.obbbbo.', '..oooo..'],
  C,
)
const texts = (remarks: readonly Remark[]) => remarks.map(({ text }) => text)

export default async () => {
  await describe('checks', async () => {
    await it('says nothing about a picture that is in order', async () => {
      expect(remarksOn(ball)).toStrictEqual([])
      expect(remarksOn(drawing(['...', '...'], {}))).toStrictEqual([])
    })

    await it('names a pixel that is all alone, but not a pair of eyes or a pattern', async () => {
      const speck = remarksOn(withRows(ball, { 3: 'obbwbbbo' }))
      expect(texts(speck)).toStrictEqual(['1 pixel all alone among others: row 3, column 3.'])
      expect(speck[0].places).toStrictEqual([{ row: 3, column: 3 }])
      expect(remarksOn(withRows(ball, { 3: 'obwbbwbo' }))).toStrictEqual([])
      expect(remarksOn(withRows(ball, { 2: 'obbwbbbo', 4: 'obbbbwbo', 5: 'obbwbbbo' }))).toStrictEqual([])
    })

    await it('names the hole in an outline', async () => {
      const [hole] = remarksOn(withRows(ball, { 1: '.bbbbbo.' }))
      expect(hole.kind).toBe(RemarkKind.OpenOutline)
      expect(hole.text).toBe('The outline is open at row 1, column 1.')
    })

    await it('leaves a picture without any outline alone', async () => {
      expect(remarksOn(drawing(['.bb.', 'bbbb', 'bbbb', '.bb.'], C))).toStrictEqual([])
    })

    await it('names a bump on one side, but not one that both sides have', async () => {
      const rows = ['.oooooo.', ...Array<string>(6).fill('.obbbbo.'), '.oooooo.']
      const box = drawing(rows, C)
      expect(texts(remarksOn(withRows(box, { 4: '.obbbbbo' })))).toStrictEqual([
        'The edge has a bump of one pixel at row 4, column 7.',
      ])
      expect(remarksOn(withRows(box, { 4: 'obbbbbbo' }))).toStrictEqual([])
    })

    await it('names two colours that look like one, and too many of them', async () => {
      expect(texts(remarksOn(withRows(ball, { 3: 'obppbbbo' })))).toStrictEqual([
        'b and p look like one colour: #5a8ad6 and #5a8ad8.',
      ])
      const letters = [...'abcdefghijklmnopq']
      const greys = Object.fromEntries(
        letters.map((letter, i) => [letter, `#${(i * 15).toString(16).padStart(2, '0').repeat(3)}`]),
      )
      const many = remarksOn(drawing([letters.join('')], greys))
      expect(many.map(({ kind }) => kind)).toStrictEqual([RemarkKind.ManyColours])
    })

    await it('tells only what the last change brought', async () => {
      const speck = withRows(ball, { 3: 'obbwbbbo' })
      expect(remarksOn(speck, speck)).toStrictEqual([])
      const second = remarksOn(withRows(speck, { 5: 'obbpbbbo' }), speck)
      expect(texts(second)).toStrictEqual([
        '1 pixel all alone among others: row 5, column 3.',
        'b and p look like one colour: #5a8ad6 and #5a8ad8.',
      ])
      expect(remarksOn(ball, speck)).toStrictEqual([])
    })

    await it('names a colour that vanishes on what lies underneath, only where the two meet', async () => {
      const dress = drawing(['rrrr', 'rrrr', 'rrrr', 'rrrr'], { r: '#c03040' })
      const ribbon = drawing(['....', '.xx.', '....', '....'], { x: '#cc3a44', w: '#ffffff' })
      expect(texts(remarksOnTop(ribbon, dress))).toStrictEqual([
        'x is hard to see on what lies underneath: row 1, column 1; row 1, column 2.',
      ])
      expect(remarksOnTop(withRows(ribbon, { 1: '.ww.' }), dress)).toStrictEqual([])
      const framed = withRows(ribbon, { 0: '.ww.', 1: 'wxxw', 2: '.ww.' })
      expect(remarksOnTop(framed, dress)).toStrictEqual([])
    })

    await it('finds the seam of a tile that does not fit to itself', async () => {
      expect(seamRemarks(drawing(['obob', 'bobo', 'obob', 'bobo'], C))).toStrictEqual([])
      const greys = { a: '#404040', b: '#505050', c: '#606060', d: '#707070' }
      const [seam, ...others] = seamRemarks(drawing(['abcd', 'abcd'], greys))
      expect(others).toStrictEqual([])
      expect(seam.kind).toBe(RemarkKind.Seam)
      expect(seam.text.startsWith('A seam shows where left and right meet')).toBe(true)
    })

    await it('names the picture of a walk whose feet or whose place is another one', async () => {
      const standing = drawing(['.......', '.oo....', '.oo....'], C)
      const lifted = drawing(['.oo....', '.oo....', '.......'], C)
      const aside = drawing(['.......', '....oo.', '....oo.'], C)
      expect(texts(walkRemarks([standing, lifted, aside]))).toStrictEqual([
        'The feet of picture 1 are on row 1, those of picture 0 on row 2.',
        'Picture 2 stands 3 pixels farther right than picture 0.',
      ])
    })
  })
}
