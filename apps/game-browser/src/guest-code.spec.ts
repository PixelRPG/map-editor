import { describe, expect, it } from '@gjsify/unit'

import { isPlaceKept, keepSeen, keepTicket, keepWaiting, takePass } from './guest-code.ts'

/** The past of a tab, with the address it shows. */
function tab(state: unknown = null) {
  const shown: string[] = []
  return {
    state,
    shown,
    replaceState(next: unknown, _title: string, address?: string | URL | null) {
      this.state = next
      shown.push(String(address))
    },
  }
}

export default async () => {
  await describe('the code a page is opened with', async () => {
    await it('is read from the address and goes out of it', async () => {
      const history = tab()
      expect(takePass({ pathname: '/K7M2X9PQ' }, history)).toStrictEqual({
        code: 'k7m2x9pq',
        ticket: null,
        seenAt: null,
        waiting: null,
      })
      expect(history.shown).toStrictEqual(['/'])
    })

    await it('is known when the page is loaded once more, and so is the place that waits', async () => {
      const history = tab()
      takePass({ pathname: '/K7M2X9PQ' }, history)
      keepTicket('mine', 'k7m2x9pq', history, 5_000)
      expect(takePass({ pathname: '/' }, history)).toStrictEqual({
        code: 'k7m2x9pq',
        ticket: 'mine',
        seenAt: 5_000,
        waiting: null,
      })
    })

    await it('goes with who goes back to their place, until they are in again', async () => {
      const history = tab({ code: 'k7m2x9pq', ticket: 'mine' })
      const waiting = { name: 'Ida', who: 'Mia', isBuilding: true }
      keepWaiting(waiting, history)
      expect(takePass({ pathname: '/' }, history)).toStrictEqual({
        code: 'k7m2x9pq',
        ticket: 'mine',
        seenAt: null,
        waiting,
      })
      keepTicket('new', 'k7m2x9pq', history)
      expect(takePass({ pathname: '/' }, history).waiting).toBe(null)
    })

    await it('knows that the place is still kept when they were in the run a moment ago', async () => {
      const history = tab()
      keepTicket('mine', 'k7m2x9pq', history, 1_000)
      expect(isPlaceKept(takePass({ pathname: '/' }, history), 2_000)).toBe(true)
      keepSeen(history, 5_000)
      const pass = takePass({ pathname: '/' }, history)
      expect(isPlaceKept(pass, 60_000)).toBe(true)
      expect(isPlaceKept(pass, 5_000 + 3 * 60_000)).toBe(false)
      expect(isPlaceKept(takePass({ pathname: '/AAAABBBB' }, history), 60_000)).toBe(false)
      // Out for good.
      keepTicket(null, 'k7m2x9pq', history)
      expect(isPlaceKept(takePass({ pathname: '/' }, history), 5_001)).toBe(false)
    })

    await it('of another door has no place there', async () => {
      const history = tab({ code: 'k7m2x9pq', ticket: 'mine', waiting: { name: 'Ida', who: 'Mia' } })
      expect(takePass({ pathname: '/AAAABBBB' }, history)).toStrictEqual({
        code: 'aaaabbbb',
        ticket: null,
        seenAt: null,
        waiting: null,
      })
    })

    await it('is asked for when there is none, or something else is in the way', async () => {
      for (const pathname of ['/', '/index.html', '/K7M2'])
        expect(takePass({ pathname }, tab({ code: 7 }))).toStrictEqual({
          code: null,
          ticket: null,
          seenAt: null,
          waiting: null,
        })
    })
  })
}
