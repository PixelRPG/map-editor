import { describe, expect, it } from '@gjsify/unit'
import { ImageSource, Sprite } from 'excalibur'
import { drawnSprite, spriteOf } from './drawn-sprite.fixture.ts'
import { axisOf, farEndOf } from './picture-axis.ts'

const INK = 0xff000000
const HAZE = 0x10000000

/** Of `#` ink, of `~` a haze nobody sees. */
function axis(...rows: string[]) {
  const words = Uint32Array.from(rows.join(''), (sign) => (sign === '#' ? INK : sign === '~' ? HAZE : 0))
  const found = axisOf({ words, width: rows[0].length }, { x: 0, y: 0, width: rows[0].length, height: rows.length })
  return found && { longer: found.longer, degrees: Math.round((found.pointing * 180) / Math.PI) }
}

export default async () => {
  await describe('how a picture lies', async () => {
    await it('points to the higher end of a long thing', async () => {
      const upLeft = axis('##....', '###...', '.##...', '...#..', '....#.', '.....#')
      const upRight = axis('....##', '...###', '...##.', '..#...', '.#....', '#.....')
      const up = axis('..##..', '..##..', '..##..', '..#...', '..#...', '..#...')
      expect([upLeft?.degrees, upRight?.degrees]).toStrictEqual([-135, -45])
      expect(Math.abs((up?.degrees ?? 0) + 90) < 10).toBe(true)
      for (const long of [upLeft, upRight, up]) expect((long?.longer ?? 0) > 2).toBe(true)
    })

    await it('finds a round thing as wide as it is long', async () => {
      const round = axis('.####.', '######', '######', '######', '######', '.####.')
      expect(Math.abs((round?.longer ?? 0) - 1) < 1e-9).toBe(true)
    })

    await it('leaves out what nobody sees, and has no answer for an empty picture', async () => {
      expect(axis('~~~#~~', '~~~#~~', '~~~#~~', '~~~#~~')?.degrees).toBe(-90)
      expect(axis('~~~', '...')).toBe(null)
    })

    await it('has a far end only for a long thing, and where one can look into the picture', async () => {
      if (typeof document === 'undefined') return
      const spoon = ['##....', '###...', '.##...', '...#..', '....#.', '.....#']
      expect(Math.round(((farEndOf(drawnSprite(spoon)) ?? 0) * 180) / Math.PI)).toBe(-135)
      expect(farEndOf(drawnSprite(['.##.', '####', '####', '.##.']))).toBe(null)
      expect(farEndOf(new Sprite({ image: new ImageSource('not-loaded.png') }))).toBe(null)
      // Drawing this one throws, as reading a picture from elsewhere does.
      const locked = { width: 6, height: 6 } as unknown as HTMLCanvasElement
      expect(farEndOf(spriteOf(locked, 6, 6))).toBe(null)
    })
  })
}
