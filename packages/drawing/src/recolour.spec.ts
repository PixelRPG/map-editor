/** A picture in other colours, and how that goes on when somebody draws on it. */

import { describe, expect, it } from '@gjsify/unit'

import { lightnessOf } from './colour.ts'
import { colourAt, type Picture, pictureOf } from './picture.ts'
import { changesBetween, changesCarried, recoloured, shadesLike } from './recolour.ts'

const COLOURS = { o: '#111111', r: '#cc3333', s: '#992222', w: '#e8cfa0', n: '#dd5544', g: '#22cc22' }
const draw = (...rows: string[]): Picture => pictureOf({ rows, colours: COLOURS })
const BLUE = '#3366cc'

export default async () => {
  await describe('a picture in other colours', async () => {
    await it('changes what is named and nothing else, and is itself as it was', async () => {
      const picture = draw('.or', 'wwr')
      const now = recoloured(picture, new Map([['#cc3333', BLUE]]))
      expect([0, 1, 2].map((x) => colourAt(now, x, 0))).toStrictEqual([null, '#111111', BLUE])
      expect([0, 2].map((x) => colourAt(now, x, 1))).toStrictEqual(['#e8cfa0', BLUE])
      expect(colourAt(picture, 2, 0)).toBe('#cc3333')
    })

    await it('keeps its shadows: what was darker stays darker', async () => {
      const changes = shadesLike(['#cc3333', '#992222'], BLUE)
      const [roof, shadow] = ['#cc3333', '#992222'].map((one) => changes.get(one) ?? '')
      expect(roof).toBe(BLUE)
      expect(Math.round(lightnessOf(roof) - lightnessOf(shadow))).toBeGreaterThan(15)
    })

    await it('says what was changed, also where somebody drew a dot on one of the two', async () => {
      const changes = shadesLike(['#cc3333', '#992222'], BLUE)
      const picture = draw('orrrs', 'wrrrs')
      const other = recoloured(picture, changes)
      other.data.set([1, 2, 3, 255], 4)
      expect([...changesBetween([[picture, other]])]).toStrictEqual([...changes])
    })

    await it('takes a new colour along with the one it is like, and leaves another kind alone', async () => {
      const changes = shadesLike(['#cc3333'], BLUE)
      const carried = changesCarried(changes, draw('orrw'), draw('nrsg'))
      expect([...carried.keys()].toSorted()).toStrictEqual(['#992222', '#cc3333', '#dd5544'])
      expect(changesCarried(changes, draw('orrw'), draw('orww'))).toBe(changes)
    })
  })
}
