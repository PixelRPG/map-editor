import { describe, expect, it } from '@gjsify/unit'
import { dice } from './made-up-line.fixture.ts'
import { LATE_MS, PlayClock } from './play-clock.ts'

export default async () => {
  await describe('the clock of somebody who looks on', async () => {
    await it('has no time before anything came', async () => {
      expect(new PlayClock().at(5000)).toBe(null)
    })

    await it('goes by the message that was under way for the shortest time', async () => {
      const clock = new PlayClock()
      clock.hear(100, 5190)
      clock.hear(150, 5190)
      clock.hear(150, 5300)
      // The second one was the fastest, and a little is allowed for the time that has passed since.
      expect(clock.at(5300) ?? 0).toBeGreaterThan(255 - LATE_MS)
      expect(clock.at(5300) ?? 0).toBeLessThanOrEqual(260 - LATE_MS)
    })

    await it('never goes back, and gives way when the line becomes slower', async () => {
      const clock = new PlayClock()
      const roll = dice(4)
      let last = Number.NEGATIVE_INFINITY
      const wrong: string[] = []
      for (let theirs = 0; theirs < 60_000; theirs += 50) {
        // The line becomes much slower in the middle, and their clock goes a little faster than ours.
        const way = (theirs > 30_000 ? 200 : 50) + roll() * 60
        const now = 9000 + theirs * 0.999 + way
        clock.hear(theirs, now)
        const at = clock.at(now) ?? 0
        if (at < last) wrong.push(`back at ${theirs}`)
        // Ten seconds later at the latest a state is there again when it is wanted.
        if (at > theirs && (theirs < 30_000 || theirs > 40_000)) wrong.push(`ahead at ${theirs} by ${at - theirs}`)
        last = at
      }
      expect(wrong.slice(0, 3)).toStrictEqual([])
    })
  })
}
