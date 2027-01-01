import { describe, expect, it } from '@gjsify/unit'
import { type Picture, withChange } from '@pixelrpg/drawing'

import { forCard, momentAt, type Moment, readyMoments, waysOf } from './picture-moves.ts'

const plain = (side: number): Picture => ({
  data: new Uint8Array(side * side * 4).fill(255),
  width: side,
  height: side,
})
const STILL = plain(2)
const [LEFT, RIGHT] = ['#111111', '#222222'].map((colour) => withChange(STILL, { cells: [[0, 0, colour]] }))

export default async () => {
  await describe('how a picture moves on a card', async () => {
    const steps = (...moments: [Picture, number][]): Moment[] => moments.map(([picture, ms]) => ({ picture, ms }))
    const told = (moments: readonly Moment[]) =>
      moments.map(({ picture, ms }) => [picture === LEFT ? 'left' : picture === RIGHT ? 'right' : 'still', ms])

    await it('begins with the movement and rests only for a moment', async () => {
      const wind = steps([STILL, 1200], [LEFT, 200], [STILL, 200], [RIGHT, 400], [STILL, 2000])
      expect(told(forCard(wind, STILL))).toStrictEqual([
        ['left', 200],
        ['still', 200],
        ['right', 400],
        ['still', 600],
      ])
    })

    await it('knows the picture itself among steps somebody drew, where it is a picture of its own', async () => {
      expect(told(forCard(steps([plain(2), 900], [LEFT, 900]), STILL))).toStrictEqual([
        ['left', 900],
        ['still', 600],
      ])
    })

    await it('shows each step for its time, over and over again, and nothing where there is none', async () => {
      const both = steps([LEFT, 200], [RIGHT, 100])
      const seen = [0, 199, 200, 299, 300, 500].map((ms) => momentAt(both, ms)?.picture)
      expect(seen).toStrictEqual([LEFT, LEFT, RIGHT, RIGHT, LEFT, RIGHT])
      expect([momentAt([], 40), readyMoments(plain(4), 'sways', 'usual')]).toStrictEqual([null, []])
    })

    await it('offers nothing for a photo with more colours than there are letters', async () => {
      const photo: Picture = {
        data: new Uint8Array(32 * 32 * 4).map((_, at) => (at % 4 === 3 ? 255 : (at * 37) % 251)),
        width: 32,
        height: 32,
      }
      expect([waysOf(photo), readyMoments(photo, 'bobs', 'usual')]).toStrictEqual([[], []])
    })
  })
}
