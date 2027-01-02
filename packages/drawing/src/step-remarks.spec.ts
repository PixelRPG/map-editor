import { describe, expect, it } from '@gjsify/unit'

import { type Picture, pictureOf } from './picture.ts'
import { flashesIn, stepRemarks } from './step-remarks.ts'

const COLOURS = { k: '#202020', y: '#ffe98a', n: '#4a2a26', o: '#d99a1f' }
const draw = (...rows: string[]): Picture => pictureOf({ rows, colours: COLOURS })
const LAMP = [draw('.kk.', 'kkkk', '.nn.'), draw('.yy.', 'yyyy', '.nn.')]
const PENDULUM = [draw('nnnnnn', 'nnonnn', 'nonnnn', 'nnnnnn'), draw('nnnnnn', 'nnnonn', 'nnnnon', 'nnnnnn')]
const each = (pictures: readonly Picture[], ...times: number[]) =>
  pictures.map((picture, i) => ({ picture, ms: times[i] ?? times[0] }))

export default async () => {
  await describe('what may be wrong with steps', async () => {
    await it('warns of a lamp that flashes, and says how often', async () => {
      expect(stepRemarks(each(LAMP, 100))[0].startsWith('it flashes 5 times a second, ')).toBe(true)
      expect(flashesIn(each([LAMP[0], LAMP[1], LAMP[0], LAMP[1]], 5000, 100, 100, 100))).toBe(2)
      // Quiet for long, and then a storm: the fastest second counts.
      const storm = Array.from({ length: 8 }, (_, i) => LAMP[i % 2])
      expect(stepRemarks(each(storm, 5000, ...Array<number>(7).fill(100))).length).toBe(1)
    })

    await it('is silent about the same lamp when it takes its time, and about a pendulum, fast or slow', async () => {
      expect(stepRemarks(each(LAMP, 200))).toStrictEqual([])
      expect(stepRemarks(each(PENDULUM, 600))).toStrictEqual([])
      expect(stepRemarks(each(PENDULUM, 100))).toStrictEqual([])
    })

    await it('takes a glow that gets only a little lighter for none, however fast', async () => {
      const glow = ['#808080', '#949494'].map((a) => pictureOf({ rows: ['aa'], colours: { a } }))
      expect(flashesIn(each(glow, 100))).toBe(0)
    })

    await it('sees a flash also where one half gets lighter while the other gets darker, or all of it goes away', async () => {
      const halves = [draw('kkyy', 'kkyy'), draw('yykk', 'yykk')]
      expect(flashesIn(each(halves, 100))).toBe(5)
      expect(flashesIn(each([draw('kkkk'), draw('....')], 100))).toBe(5)
    })

    await it('takes a light that grows in small steps for one flash', async () => {
      const greys = ['#202020', '#404040', '#606060', '#808080']
      const pictures = [0, 1, 2, 3, 2, 1].map((at) => pictureOf({ rows: ['aa'], colours: { a: greys[at] } }))
      expect(flashesIn(each(pictures, 100))).toBe(2)
    })

    await it('says when the whole picture jumps, and not when it floats by a pixel', async () => {
      const clock = draw('......', '......', '.nnn..', '.nyn..', '.nnn..')
      const up = draw('.nnn..', '.nyn..', '.nnn..', '......', '......')
      const floating = draw('......', '.nnn..', '.nyn..', '.nnn..', '......')
      expect(stepRemarks(each([clock, up], 400))).toStrictEqual([
        'step 1 is the whole of step 0 moved 2 up, so all of it jumps.',
      ])
      expect(stepRemarks(each([clock, floating], 400)).some((text) => text.includes('jumps'))).toBe(false)
    })

    await it('says when its foot slides', async () => {
      const [one, other] = [draw('.nn.', '.nn.'), draw('.nn.', 'nn..')]
      expect(stepRemarks(each([one, other], 400))).toStrictEqual([
        'step 1 stands on other pixels than the picture, so it slides on its foot.',
      ])
    })
  })
}
