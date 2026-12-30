import { describe, expect, it } from '@gjsify/unit'

import { Reach } from './reach.ts'

function reach() {
  const clock = { now: 1_000_000 }
  const one = new Reach(() => clock.now)
  one.begin()
  /** Looks every second for so long. */
  const pass = (seconds: number) =>
    Array.from({ length: seconds }, () => {
      clock.now += 1_000
      return one.look()
    })
  return { clock, one, pass }
}

export default async () => {
  await describe('whether the other side of a line is still there', async () => {
    await it('they are as long as the line does not say that they are silent', async () => {
      const { one, pass } = reach()
      expect(new Set(pass(60))).toStrictEqual(new Set(['there']))
      expect(one.isSilent).toBe(false)
    })

    await it('they are waited for while the line says that they are silent, but not for long', async () => {
      const { one, pass } = reach()
      one.link(true)
      expect(pass(6)).toStrictEqual([...Array(5).fill('silent'), 'gone'])
      one.link(false)
      expect(pass(1)).toStrictEqual(['there'])
    })

    await it('a line has to say something soon after this device slept', async () => {
      const { clock, one, pass } = reach()
      clock.now += 60_000
      expect(one.look()).toBe('woke')
      expect(pass(3)).toStrictEqual(['unsure', 'unsure', 'gone'])
      clock.now += 60_000
      expect(one.look()).toBe('woke')
      one.heard()
      expect(pass(5)).toStrictEqual(Array(5).fill('there'))
      expect(one.heardAt).toBe(clock.now - 5_000)
    })

    await it('nobody slept where only nobody looked', async () => {
      const { clock, one } = reach()
      clock.now += 60_000
      one.beginLooking()
      expect(one.look()).toBe('there')
    })

    await it('begins anew with every line', async () => {
      const { clock, one, pass } = reach()
      one.link(true)
      clock.now += 60_000
      one.begin()
      expect(pass(2)).toStrictEqual(['there', 'there'])
      expect(one.isSilent).toBe(false)
    })
  })
}
