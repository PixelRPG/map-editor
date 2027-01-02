/** The clock of the small pictures that move: when it wakes, and when it does not. */

import { describe, expect, it } from '@gjsify/unit'

import { type OnTheClock, StepsClock } from './steps-clock.ts'

/** A computer whose time goes on only when it is told to. */
function computer() {
  let ms = 1000
  let isStill = false
  let asked: { at: number; then: () => void } | null = null
  let wakes = 0
  const clock = new StepsClock({
    now: () => ms,
    later(after, then) {
      const mine = { at: ms + after, then }
      asked = mine
      return () => {
        if (asked === mine) asked = null
      }
    },
    isStill: () => isStill,
  })
  return {
    clock,
    /** What is done in a turn takes time as well. */
    work: (by: number) => {
      ms += by
    },
    /** Lets time pass; answers how often the clock woke. */
    pass(by: number): number {
      const [end, before] = [ms + by, wakes]
      while (asked && asked.at <= end) {
        const { at, then } = asked
        asked = null
        ms = at
        wakes++
        then()
      }
      ms = end
      return wakes - before
    },
    wantStill: (wanted: boolean) => {
      isStill = wanted
      clock.look()
    },
  }
}

/** A picture with a step every `each` ms. */
function picture(each: number) {
  const shown: number[] = []
  const one: OnTheClock & { isThere: boolean; rests: number; readonly shown: readonly number[] } = {
    isThere: true,
    rests: 0,
    shown,
    isSeen: () => one.isThere,
    show(ms: number) {
      shown.push(Math.floor(ms / each))
      return each - (ms % each)
    },
    rest: () => {
      one.rests++
    },
  }
  return one
}

export default async () => {
  await describe('the clock of pictures that move in a list', async () => {
    await it('wakes for each step and not in between', async () => {
      const { clock, pass } = computer()
      const flower = picture(500)
      clock.add(flower)
      pass(100)
      expect(flower.shown).toStrictEqual([2])
      expect(pass(1900)).toBe(4)
      expect(flower.shown).toStrictEqual([2, 3, 4, 5, 6])
    })

    await it('wakes once for all that step in the same moment', async () => {
      const { clock, pass } = computer()
      for (let i = 0; i < 20; i++) clock.add(picture(200))
      pass(200)
      expect(pass(1000)).toBe(5)
    })

    await it('never draws more often than one can see, however short a step is', async () => {
      const { clock, pass } = computer()
      clock.add(picture(7))
      pass(100)
      expect(pass(8000) <= 100).toBe(true)
    })

    await it('sleeps while nothing is in sight, and goes on when something comes', async () => {
      const { clock, pass } = computer()
      const flower = picture(200)
      clock.add(flower)
      pass(200)
      flower.isThere = false
      // A page may still be sliding in, so it looks a few times more.
      pass(2000)
      const before = flower.shown.length
      expect([pass(60_000), clock.isGoing]).toStrictEqual([0, false])
      flower.isThere = true
      clock.look()
      pass(400)
      expect(flower.shown.length > before).toBe(true)
    })

    await it('finds a page that slides in only after a moment', async () => {
      const { clock, pass } = computer()
      const flower = picture(200)
      flower.isThere = false
      clock.add(flower)
      pass(150)
      flower.isThere = true
      pass(400)
      expect([flower.shown.length > 0, clock.isGoing]).toStrictEqual([true, true])
    })

    await it('lets all stand still for somebody who wants less motion, and sleeps', async () => {
      const { clock, pass, wantStill } = computer()
      const flower = picture(200)
      clock.add(flower)
      pass(500)
      const before = flower.shown.length
      wantStill(true)
      pass(100)
      expect([flower.rests, flower.shown.length, pass(60_000)]).toStrictEqual([1, before, 0])
      wantStill(false)
      pass(300)
      expect(flower.shown.length > before).toBe(true)
    })

    await it('goes on for the one somebody tapped on, where they want less motion, and for no other', async () => {
      const { clock, pass, wantStill } = computer()
      const [flower, walk] = [picture(200), { ...picture(200), isAskedFor: () => true }]
      clock.add(flower)
      clock.add(walk)
      wantStill(true)
      pass(100)
      expect([pass(1000), flower.shown.length, flower.rests > 0, walk.shown.length, walk.rests]).toStrictEqual([
        5,
        0,
        true,
        6,
        0,
      ])
    })

    await it('holds nothing up where many have to be worked out, and comes to all of them', async () => {
      const { clock, pass, work } = computer()
      const flowers = Array.from({ length: 20 }, () => {
        const flower = picture(200)
        const show = flower.show
        flower.show = (ms) => {
          if (flower.shown.length === 0) work(5)
          return show(ms)
        }
        return flower
      })
      for (const flower of flowers) clock.add(flower)
      pass(50)
      expect(flowers.filter(({ shown }) => shown.length > 0).length).toBe(2)
      pass(1500)
      expect(flowers.every(({ shown }) => shown.length > 0)).toBe(true)
    })

    await it('leaves none out on a computer that is slow with every picture', async () => {
      const { clock, pass, work } = computer()
      const flowers = Array.from({ length: 20 }, () => {
        const flower = picture(200)
        const show = flower.show
        flower.show = (ms) => {
          work(5)
          return show(ms)
        }
        return flower
      })
      for (const flower of flowers) clock.add(flower)
      pass(3000)
      expect(flowers.every(({ shown }) => shown.length > 1)).toBe(true)
    })

    await it('sleeps when the last one is gone', async () => {
      const { clock, pass } = computer()
      const flower = picture(200)
      clock.add(flower)
      pass(500)
      clock.remove(flower)
      expect([clock.isGoing, pass(60_000)]).toStrictEqual([false, 0])
    })
  })
}
