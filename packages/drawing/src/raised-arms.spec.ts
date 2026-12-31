import { describe, expect, it } from '@gjsify/unit'

import { DrawingProblem } from './drawing.error.ts'
import { drawing } from './drawing.ts'
import { onOwnLegs } from './raised-arms.ts'
import { refusalOf } from './refusal.fixture.ts'

const C = { k: '#202c22', y: '#f4cc5c', o: '#f8d0ac', n: '#8a5a2b' }
/** A head, a body with a hand at each side, two legs. */
const standing = drawing(['........', '..kook..', '..kyyk..', '.okyyko.', '..n..n..'], C)
/** The body goes up, one foot stays, and the hands swing with it. */
const steps = [
  drawing(['..kook..', '..kyyk..', '.okyyko.', '..n..n..', '..n.....'], C),
  drawing(['..kook..', '..kyyk..', '.okyyko.', '..n..n..', '.....n..'], C),
]
const raised = drawing(['........', 'o.kook.o', '.okyyko.', '..kyyk..', '..n..n..'], C)

export default async () => {
  await describe('raised arms on the legs of the own walk', async () => {
    await it('go up and down with the body and leave no lowered hand behind', async () => {
      expect(onOwnLegs(raised, { standing, steps }).map(({ rows }) => rows)).toStrictEqual([
        ['o.kook.o', '.okyyko.', '..kyyk..', '..n..n..', '..n.....'],
        ['o.kook.o', '.okyyko.', '..kyyk..', '..n..n..', '.....n..'],
      ])
    })

    await it('take the legs from as far up as somebody says', async () => {
      const [first] = onOwnLegs(raised, { standing, steps }, 1)
      expect(first.rows).toStrictEqual(['o.kook.o', '.okyyko.', '..kyyk..', '..n..n..', '..n.....'])
    })

    await it('leave no hand beside the legs where it hung lower than the hips', async () => {
      const low = drawing(['........', '..kook..', '..kyyk..', 'o.kyyk.o', 'o.n..n.o'], C)
      const step = drawing(['..kook..', '..kyyk..', 'o.kyyk.o', 'o.n..n.o', '..n.....'], C)
      const up = drawing(['........', 'o.kook.o', 'o.kyyk.o', '..kyyk..', '..n..n..'], C)
      const [first] = onOwnLegs(up, { standing: low, steps: [step] }, 1)
      expect(first.rows).toStrictEqual(['o.kook.o', 'o.kyyk.o', '..kyyk..', '..n..n..', '..n.....'])
    })

    await it('are nothing for a figure without steps', async () => {
      expect(onOwnLegs(raised, { standing, steps: [] })).toStrictEqual([])
    })

    await it('are refused in another size, and without room to go up', async () => {
      const wide = drawing(['.........', '..kook...'], C)
      expect(refusalOf(() => onOwnLegs(wide, { standing, steps }))?.problem).toBe(DrawingProblem.Size)
      const high = drawing(['o.kook.o', '.okyyko.', '..kyyk..', '..kyyk..', '..n..n..'], C)
      const refusal = refusalOf(() => onOwnLegs(high, { standing, steps }))
      expect(refusal?.problem).toBe(DrawingProblem.Walk)
      expect(refusal?.message).toBe(
        'The figure begins in row 0. Leave 1 free above it: the body goes up by 1 at a step.',
      )
    })
  })
}
