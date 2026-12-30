import { describe, expect, it } from '@gjsify/unit'
import { seatNews } from './seat-news.ts'
import type { Seat } from './seats.ts'

const me = { playerId: 'one', source: { kind: 'keyboard', part: 'whole' } } as Seat
const over = (name: string, awayMs?: number): Seat => ({
  playerId: 'two',
  source: { kind: 'line', name, ...(awayMs === undefined ? {} : { awayMs }) },
})

export default async () => {
  await describe('what is told about somebody at another device', async () => {
    await it('says who is away and who is back', async () => {
      expect(seatNews([me, over('Fox')], [me, over('Fox', 0)])).toStrictEqual([
        { what: 'line-gone', number: 2, name: 'Fox' },
      ])
      expect(seatNews([me, over('Fox', 20_000)], [me, over('Fox')])).toStrictEqual([
        { what: 'line-back', number: 2, name: 'Fox' },
      ])
    })

    await it('says nothing more while they are waited for', async () => {
      expect(seatNews([me, over('Fox', 0)], [me, over('Fox', 10_000)])).toStrictEqual([])
    })

    await it('calls nobody back who only got the place of somebody else', async () => {
      expect(seatNews([me, over('Fox', 20_000)], [me, over('Owl')])).toStrictEqual([
        { what: 'came', number: 2, name: 'Owl' },
      ])
    })

    await it('calls who comes and who goes by the name they gave', async () => {
      expect(seatNews([me], [me, over('Fox')])).toStrictEqual([{ what: 'came', number: 2, name: 'Fox' }])
      expect(seatNews([me, over('Fox')], [me])).toStrictEqual([{ what: 'left', number: 2, name: 'Fox' }])
    })
  })
}
