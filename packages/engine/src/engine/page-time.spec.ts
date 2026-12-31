/** The clock of the games that are the same each time: frames, timers and chance. */

import { describe, expect, it } from '@gjsify/unit'
import { pageTime, sameEachTime, type TimedPage } from './page-time.fixture.ts'

const page = (frameMs: number, frame: (elapsedMs: number) => void = () => {}): TimedPage => ({
  frameMs,
  frame,
  breakDown: (error) => {
    throw error
  },
})

export default async () => {
  await describe('one clock for several pages', async () => {
    await it('draws each page at its own pace, in the order of the time', async () => {
      const seen: [string, number, number][] = []
      const heard: number[] = []
      const time = pageTime((nowMs) => heard.push(nowMs))
      const draws = (name: string, frameMs: number) =>
        time.add(page(frameMs, (elapsedMs) => seen.push([name, time.now(), elapsedMs])))
      const [quick] = [draws('quick', 10), draws('slow', 30)]
      for (let i = 0; i < 6; i++) await new Promise<void>((drawn) => quick(drawn))
      expect(seen.slice(0, 7)).toStrictEqual([
        ['quick', 10, 10],
        ['quick', 20, 10],
        ['quick', 30, 10],
        ['slow', 35, 30],
        ['quick', 40, 10],
        ['quick', 50, 10],
        ['quick', 60, 10],
      ])
      // Whoever moves the lines hears of each frame before it is drawn.
      expect(heard).toStrictEqual(seen.map(([, ms]) => ms))
    })

    await it('stands still while nobody waits for a frame', async () => {
      const time = pageTime()
      const next = time.add(page(16))
      await new Promise<void>((drawn) => next(drawn))
      const then = time.now()
      await new Promise((resolve) => setTimeout(resolve, 30))
      expect(time.now()).toBe(then)
    })
  })

  await describe('chance and timers of a seed', async () => {
    /** What happens in 100 frames of 10 ms, by a clock of ours. Nothing here waits, so the timers of the runner stay out of it. */
    const played = (seed: number) => {
      let now = 0
      const said: string[] = []
      const chance = sameEachTime(seed, () => now)
      try {
        setTimeout(() => said.push(`once ${now}`), 55)
        const every = setInterval(() => said.push(`again ${now}`), 200)
        const never = setTimeout(() => said.push('never'), 300)
        clearTimeout(never)
        setTimeout(() => clearInterval(every), 700)
        for (; now < 1000; now += 10) {
          if (now % 250 === 0) said.push(String(Math.random()), `looked ${performance.now()} ${performance.now()}`)
          chance.frame()
        }
      } finally {
        chance.end()
      }
      return said
    }

    await it('go by the clock of the game and not by that of the machine', async () => {
      const all = played(1)
      const timers = all.filter((what) => /^(once|again|never)/.test(what))
      expect(timers).toStrictEqual(['once 60', 'again 200', 'again 400', 'again 600'])
      // What is done in one frame takes some of it.
      expect(all.filter((what) => what.startsWith('looked')).slice(0, 2)).toStrictEqual([
        'looked 0 0.25',
        'looked 250 250.25',
      ])
    })

    await it('are the same for the same seed only, and those of the machine are back afterwards', async () => {
      const machine = [Math.random, performance.now, setTimeout, setInterval, clearTimeout, clearInterval]
      const one = played(3)
      expect(played(3)).toStrictEqual(one)
      expect(played(4)).not.toStrictEqual(one)
      const now = [Math.random, performance.now, setTimeout, setInterval, clearTimeout, clearInterval]
      expect(now.every((what, i) => what === machine[i])).toBe(true)
    })
  })
}
