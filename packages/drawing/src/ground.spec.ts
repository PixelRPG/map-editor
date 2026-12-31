import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { drawing, sizeOf } from './drawing.ts'
import { cutOut } from './edits.ts'
import { GROUND_PIECES, groundSheet } from './ground.ts'
import { refusalOf } from './refusal.fixture.ts'

const C = { e: '#27305e', a: '#4595d8', b: '#8fdcea', c: '#ffffff', d: '#4da843' }
/** Tiles of 4x4 whose four quarters are told apart, and a round edge around two of them. */
const inside = drawing(['aabb', 'aabb', 'ccdd', 'ccdd'], C)
const patch = drawing(
  ['..eeee..', '.eabaae.', 'eccdccde', 'eccdccde', 'eaabaabe', 'eaabaabe', '.ecdcce.', '..eeee..'],
  C,
)

const pieceOf = (mask: number) => {
  const at = GROUND_PIECES.indexOf(mask)
  const place = { row: Math.floor(at / 8) * 4, column: (at % 8) * 4 }
  return cutOut(groundSheet(patch, inside), { ...place, width: 4, height: 4 }).rows
}

export default async () => {
  await describe('a ground', async () => {
    await it('has 47 pieces, from the one that stands alone to the one in the middle', async () => {
      expect([GROUND_PIECES.length, GROUND_PIECES[0], GROUND_PIECES[46]]).toStrictEqual([47, 0, 255])
      expect(sizeOf(groundSheet(patch, inside))).toStrictEqual({ width: 32, height: 24 })
    })

    await it('puts a tile that stands alone together from the four corners', async () => {
      expect(pieceOf(0)).toStrictEqual(['....', '.ee.', '.ee.', '....'])
    })

    await it('is the inside where the ground goes on all around', async () => {
      expect(pieceOf(255)).toStrictEqual([...inside.rows])
    })

    await it('has the edge on the side that is open', async () => {
      // Ground on both sides and below: open above only.
      expect(pieceOf(4 | 8 | 16 | 32 | 64)[0]).toBe('eeee')
      // Ground above, below and to the right: open on the left only.
      expect(pieceOf(1 | 2 | 4 | 8 | 16).map((row) => row[0])).toStrictEqual(['e', 'e', 'e', 'e'])
    })

    await it('has only a corner of the edge where only the corner is missing', async () => {
      const [first, ...others] = pieceOf(255 - 128)
      expect(first[0]).toBe('e')
      expect((first + others.join('')).replaceAll('e', '').length).toBe(15)
    })

    await it('says how large both have to be', async () => {
      const refusal = refusalOf(() => groundSheet(inside, inside))
      expect(refusal?.problem).toBe(DrawingProblem.Size)
      expect(refusal?.message).toBe(
        'The patch is 4x4, the inside 4x4. The patch has to be twice as wide and high, and the inside even.',
      )
    })
  })
}
