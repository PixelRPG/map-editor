/** Columns and rows of a picture that come more than once: whether their edges fit. */

import { describe, expect, it } from '@gjsify/unit'

import { jumpsAtEdges, newNeighbours } from './comes-again.ts'
import { pictureOf } from './picture.ts'

const COLOURS = { p: '#111111', r: '#222222', q: '#111111' }
/** Three tiles of 2x2 beside each other: a post, a rail, a post. */
const fence = (...rows: string[]) => pictureOf({ rows, colours: COLOURS })

export default async () => {
  await describe('what comes again in a picture', async () => {
    await it('is asked only about tiles that are no neighbours there, each pair once', async () => {
      expect(newNeighbours([0, 1, 1, 1, 2])).toStrictEqual([[1, 1]])
      expect(newNeighbours([0, 1, 2, 1, 2, 4])).toStrictEqual([
        [2, 1],
        [2, 4],
      ])
    })

    await it('fits where a line goes on, or as it does in the picture, and jumps elsewhere', async () => {
      const jumps = (...rows: string[]) => jumpsAtEdges(fence(...rows), [[1, 1]], { along: 'columns', long: 2 })
      expect(jumps('p..rpp', 'prrrrp')).toStrictEqual([{ pair: [1, 1], at: [0] }])
      expect(jumps('p....p', 'prrrrp')).toStrictEqual([])
      // A post at the end of the rail has the next rail beside it in the picture already.
      expect(jumps('p....p', 'prrprp')).toStrictEqual([])
    })

    await it('goes by what one sees, and has no neighbours beyond the picture', async () => {
      const last = (...rows: string[]) => jumpsAtEdges(fence(...rows), [[2, 2]], { along: 'columns', long: 2 })
      // Two letters for one colour are no edge.
      expect(last('....pq', '....rr')).toStrictEqual([])
      expect(last('....pr', '....rr')).toStrictEqual([{ pair: [2, 2], at: [0] }])
    })

    await it('is the same from top to bottom', async () => {
      const wall = fence('pp', 'pp', 'rr', 'rp', 'pp', 'pp')
      expect(jumpsAtEdges(wall, [[1, 1]], { along: 'rows', long: 2 })).toStrictEqual([])
      const torn = pictureOf({
        rows: ['aa', 'aa', 'bb', 'bc', 'cc', 'cc'],
        colours: { a: '#111111', b: '#222222', c: '#333333' },
      })
      expect(jumpsAtEdges(torn, [[1, 1]], { along: 'rows', long: 2 })).toStrictEqual([{ pair: [1, 1], at: [1] }])
    })
  })
}
