/** How much one sees of something below what is over the hero. Whole maps: `systems/harvest-to-lift.spec.ts`. */

import { describe, expect, it } from '@gjsify/unit'

import { type CutPicture, shareSeen } from './hidden-on.ts'

const ALPHA: Readonly<Record<string, number>> = { '#': 255, '+': 170, '-': 80, '.': 0 }

/** A picture from rows: `#` is solid, `+` lets something through, `-` is a glow, `.` is nothing. It begins at 1,1 of its sheet. */
function cut(...rows: readonly string[]): CutPicture {
  const [width, height] = [rows[0].length, rows.length]
  const sheet = width + 1
  const solid = 0xff000000
  const cells = rows.flatMap((row) => [solid, ...[...row].map((letter) => (ALPHA[letter] << 24) >>> 0)])
  const words = Uint32Array.from([...Array<number>(sheet).fill(solid), ...cells])
  return { pixels: { width: sheet, words } as CutPicture['pixels'], area: { x: 1, y: 1, width, height } }
}

export default async () => {
  await describe('how much one sees below what is over the hero', async () => {
    const mushroom = cut('....', '.##.', '.##.', '....')

    await it('counts what is drawn, not the empty room around it', async () => {
      expect(shareSeen(mushroom, [])).toBe(1)
      expect(shareSeen(mushroom, [cut('####', '#..#', '#..#', '####')])).toBe(1)
      expect(shareSeen(mushroom, [cut('....', '.##.', '.##.', '....')])).toBe(0)
      expect(shareSeen(mushroom, [cut('....', '.##.', '....', '....')])).toBe(0.5)
    })

    await it('does not take the glow of a lamp for the lamp', async () => {
      expect(shareSeen(cut('-##-', '-##-'), [cut('.##.', '.##.')]) < 0.3).toBe(true)
    })

    await it('looks through glass, and takes all together that lies there', async () => {
      expect(shareSeen(mushroom, [cut('++++', '++++', '++++', '++++')])).toBe(1)
      expect(shareSeen(mushroom, [cut('####', '####', '....', '....'), cut('....', '....', '####', '####')])).toBe(0)
    })

    await it('fits pictures of two sizes onto each other', async () => {
      expect(shareSeen(mushroom, [cut('#.', '#.')])).toBe(0.5)
      expect(shareSeen(cut('##', '##'), [cut('####', '####', '....', '....')])).toBe(0.5)
    })

    await it('says of an empty picture that nothing of it is hidden', async () => {
      expect(shareSeen(cut('..', '..'), [cut('##', '##')])).toBe(1)
    })
  })
}
