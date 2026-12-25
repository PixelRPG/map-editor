import { describe, expect, it } from '@gjsify/unit'

import { eventAge, stampEvents } from './event-times.ts'

export default async () => {
  await describe('the time of a key', async () => {
    await it('is as old as the clock says', async () => {
      expect(eventAge(5000, 5120)).toBe(120)
      expect(eventAge(5000, 5000)).toBe(0)
    })

    await it('counts on when the 32 bits are full', async () => {
      expect(eventAge(2 ** 32 - 40, 2 ** 32 + 60)).toBe(100)
      expect(eventAge(60, 3 * 2 ** 32 + 100)).toBe(40)
    })

    await it('is now where the clock is another one or there is none', async () => {
      expect(eventAge(0, 1500)).toBe(0)
      expect(eventAge(900_000, 5000)).toBe(0)
      expect(eventAge(5001, 5000.4)).toBe(0)
    })
  })

  await describe('the DOM event of a key', async () => {
    const heard = (handedOnAt: number, age: number, closed = false) => {
      const target = new EventTarget()
      const stamps = stampEvents([target], () => ({ handedOnAt, age }))
      if (closed) stamps.close()
      let at = 0
      target.addEventListener('keyup', (event) => {
        at = event.timeStamp
      })
      const event = new Event('keyup')
      const handedOut = event.timeStamp
      target.dispatchEvent(event)
      return { at, handedOut }
    }
    const now = new Event('keyup').timeStamp

    await it('has the time at which the key moved', async () => {
      const at = new Event('keyup').timeStamp
      expect(heard(at, 180).at).toBe(at - 180)
    })

    await it('keeps its own time when GTK did not make it just now', async () => {
      const { at, handedOut } = heard(now - 5000, 180)
      expect(at).toBe(handedOut)
    })

    await it('is left alone after the close', async () => {
      const { at, handedOut } = heard(now, 180, true)
      expect(at).toBe(handedOut)
    })
  })
}
