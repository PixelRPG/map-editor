import { describe, expect, it } from '@gjsify/unit'
import type { InputIntent } from '../utils/player-input.ts'
import { HANDS_KIND, type Hands, handsIn, wayOf } from './hands.ts'
import { HANDS_LATE_MS, HANDS_SILENCE_MS, HandsIn, PAST_TOLD_MS, type RemoteWish } from './hands-in.ts'
import { HandsOut } from './hands-out.ts'
import { dice, madeUpLine, type Weather } from './made-up-line.fixture.ts'

const IDLE: InputIntent = { moveX: 0, moveY: 0, actionHeld: false, attackHeld: false }
const RIGHT: InputIntent = { ...IDLE, moveX: 1 }
/** World pixels a hero goes in a ms. */
const SPEED = 0.096
/** No step of the game is longer, however long the frame was. */
const LONGEST_STEP_MS = 250
/** The clock of the leader is another one. */
const AHEAD = 5000

interface Walk extends Weather {
  readonly guestFps: number
  readonly leaderFps: number
  readonly forMs: number
  /** What the guest holds at that time. */
  readonly holds: (ms: number) => InputIntent
  /** The leader hears nothing from the guest from then on. */
  readonly goneAtMs?: number
  /** One frame in 40 takes that long, and the run goes on by {@link LONGEST_STEP_MS} in it. */
  readonly stallMs?: number
}

interface Step extends RemoteWish {
  readonly atMs: number
  readonly lasts: number
}

/**
 * Two heroes in the open, one at each device. As in a real run every place of the
 * leader's goes back to the guest's, which is put right where it was at that moment.
 */
function walk({
  guestFps,
  leaderFps,
  forMs,
  holds,
  goneAtMs = Number.POSITIVE_INFINITY,
  stallMs = 0,
  ...weather
}: Walk) {
  let now = 0
  const line = madeUpLine(() => now, weather)
  const [out, into, roll] = [new HandsOut(1), new HandsIn(), dice(9)]
  line.host.events.on('fast-message', (message) => {
    const hands = message.kind === HANDS_KIND ? handsIn(message.payload) : null
    if (hands) into.hear(hands, now + AHEAD)
  })
  // No device has its frames evenly, and now and then one takes long.
  const frame = (fps: number) => {
    if (stallMs > 0 && roll() < 1 / 40) return stallMs
    return roll() < 1 / 300 ? 80 : (1000 / fps) * (0.95 + roll() * 0.1)
  }
  const [mine, theirs] = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
  ]
  const track = [{ atMs: 0, x: 0, y: 0 }]
  const steps: Step[] = []
  const offBy: number[] = []
  // A frame that takes long can miss a short press, and then there was none.
  const pressed = { action: 0, attack: 0 }
  let last: InputIntent = { ...IDLE, actionHeld: true, attackHeld: true }
  let [guestAt, leaderAt, guestLast, leaderLast] = [0, 3, 0, 0]
  while (now < forMs) {
    now = Math.min(guestAt, leaderAt)
    line.deliver()
    if (guestAt <= leaderAt) {
      const lasts = Math.min(LONGEST_STEP_MS, now - guestLast)
      const wish = holds(now)
      if (wish.actionHeld && !last.actionHeld) pressed.action++
      if (wish.attackHeld && !last.attackHeld) pressed.attack++
      last = wish
      const { moveX, moveY } = out.ask(wish)
      out.pass(lasts)
      mine.x += moveX * lasts * SPEED
      mine.y += moveY * lasts * SPEED
      track.push({ atMs: out.timeMs, ...mine })
      const hands = now < goneAtMs ? out.take(now) : null
      if (hands) line.guest.sendFast({ kind: HANDS_KIND, payload: hands })
      guestLast = now
      guestAt += frame(guestFps)
    } else {
      const lasts = Math.min(LONGEST_STEP_MS, now - leaderLast)
      const wish = into.next(lasts, now + AHEAD)
      steps.push({ ...wish, atMs: now, lasts })
      theirs.x += wish.moveX * lasts * SPEED
      theirs.y += wish.moveY * lasts * SPEED
      const { playedMs } = into
      const i = playedMs === null ? -1 : track.findIndex(({ atMs }) => atMs >= playedMs)
      if (playedMs !== null && i > 0) {
        const [a, b] = [track[i - 1], track[i]]
        const share = (playedMs - a.atMs) / (b.atMs - a.atMs || 1)
        const off = { x: theirs.x - a.x - (b.x - a.x) * share, y: theirs.y - a.y - (b.y - a.y) * share }
        if (Math.hypot(off.x, off.y) > 0.3) {
          offBy.push(Math.hypot(off.x, off.y))
          for (const place of [mine, ...track]) {
            place.x += off.x
            place.y += off.y
          }
        }
        track.splice(0, i - 1)
      }
      leaderLast = now
      leaderAt += frame(leaderFps)
    }
  }
  return { steps, offBy, pressed, sent: line.sent }
}

/** Somebody who changes their way every 0.15 to 1.2 s, and now and then only for a moment. */
function wanders(seed: number, forMs: number): (ms: number) => InputIntent {
  const roll = dice(seed)
  const ways = [{ from: 0, wish: IDLE }]
  for (let from = 300; from < forMs; from += roll() < 0.15 ? 60 : 150 + roll() * 1050) {
    const angle = (Math.floor(roll() * 8) * Math.PI) / 4
    const stands = roll() < 0.25
    ways.push({ from, wish: stands ? IDLE : { ...IDLE, moveX: Math.cos(angle), moveY: Math.sin(angle) } })
  }
  return (ms) => ways.findLast(({ from }) => from <= ms)?.wish ?? IDLE
}

const presses = (steps: readonly Step[], key: 'actionHeld' | 'attackHeld') => steps.filter((step) => step[key]).length

/** What a guest tells who holds `ways`, made by hand. */
const told = (atMs: number, ways: Hands['ways'], action = { count: 0, atMs: 0 }): Hands => ({
  ...{ scene: 1, atMs, ways, action, attack: { count: 0, atMs: 0 } },
})

export default async () => {
  await describe('the hero of somebody at another device', async () => {
    for (const [guestFps, leaderFps] of [
      [60, 60],
      [30, 144],
      [144, 30],
      [60, 30],
    ]) {
      await it(`goes as they went, with ${guestFps} frames a second there and ${leaderFps} here`, async () => {
        const minutes = 2
        const forMs = minutes * 60_000
        const weather = { delayMs: 75, jitterMs: 12, loss: 0.1, seed: 3 }
        const { offBy, sent } = walk({ guestFps, leaderFps, forMs, holds: wanders(8, forMs), ...weather })
        // By steps, as it could be done too, it was off by so much some 500 times a minute.
        expect(offBy.filter((px) => px > 1).length / minutes).toBeLessThan(8)
        expect(Math.max(0, ...offBy)).toBeLessThan(16)
        expect(sent.fast / minutes / 60).toBeLessThan(34)
      })
    }

    for (const stallMs of [350, 500]) {
      await it(`goes as they went on two slow machines, where a frame takes ${stallMs} ms now and then`, async () => {
        const forMs = 120_000
        const { offBy } = walk({ guestFps: 20, leaderFps: 25, forMs, holds: wanders(8, forMs), stallMs, delayMs: 20 })
        expect(Math.max(0, ...offBy)).toBeLessThan(16)
      })
    }

    await it('goes a way that began and ended while nothing was heard', async () => {
      const into = new HandsIn()
      const stood = { atMs: 0, turn: 0, strength: 0 }
      const went = [stood, { atMs: 1010, turn: 0, strength: 8 }, { atMs: 1250, turn: 0, strength: 0 }]
      let far = 0
      for (let now = 0; now < 2500; now += 10) {
        if (now <= 1000 && now % 30 === 0) into.hear(told(now, [stood]), now)
        // One frame of theirs took 400 ms.
        if (now >= 1400 && now % 30 === 0) into.hear(told(now, went), now)
        far += into.next(10, now).moveX * 10
      }
      // The hero stood on for a moment before it was clear that nothing comes.
      expect(far).toBeGreaterThan(240 - 66)
      expect(far).toBeLessThan(241)
    })

    await it('takes no notice of how often something comes: nobody is faster by it', async () => {
      const into = new HandsIn()
      let far = 0
      let atMs = 0
      for (let now = 0; now < 5000; now += 16) {
        // Their clock goes three times as fast as ours, and they say so five times in every frame.
        for (let i = 0; i < 5; i++) {
          atMs += 10
          into.hear(told(atMs, [{ atMs: 0, turn: 0, strength: 8 }]), now)
        }
        const { moveX } = into.next(16, now)
        if (moveX > 1.1 + 1e-9) throw new Error(`goes ${moveX} times as fast as anybody can`)
        far += moveX * 16
      }
      expect(far).toBeLessThanOrEqual(5000 * 1.1)
    })

    await it('stands when nothing comes any more, and goes on where they are then', async () => {
      const { steps } = walk({ guestFps: 60, leaderFps: 60, forMs: 3000, holds: () => RIGHT, goneAtMs: 1000 })
      const last = steps.findLast(({ moveX }) => moveX > 0)?.atMs ?? 0
      expect(last).toBeGreaterThan(1000)
      expect(last).toBeLessThan(1000 + HANDS_SILENCE_MS + 60)

      const into = new HandsIn()
      into.hear(told(100, [{ atMs: 0, turn: 0, strength: 8 }]), 0)
      for (let now = 100; now < 1000; now += 16) into.next(16, now)
      expect(into.next(16, 1000).moveX).toBe(0)
      into.hear(told(1100, [{ atMs: 0, turn: 0, strength: 8 }]), 1000)
      // Nothing is made up for: one step is one step.
      expect(into.next(16, 1016).moveX).toBeLessThanOrEqual(1.1)
    })

    await it('goes on by the steps that were told while the leader stutters, and not one that was not told', async () => {
      const into = new HandsIn()
      const way = [{ atMs: 0, turn: 0, strength: 8 }]
      into.hear(told(0, way), 0)
      into.next(16, 0)
      // They are half a second behind, and the next words wait to be read.
      into.hear(told(500, way), 500)
      const went = [150, 150, 150].map((ms, i) => into.next(ms, 500 + 150 * (i + 1)).moveX)
      for (const moveX of went) expect(Math.abs(moveX - 1.1)).toBeLessThan(1e-9)
      // The line is dead, and nobody knows that yet.
      for (let now = 1100; now < 3000; now += 150) into.next(150, now)
      expect(into.playedMs).toBeLessThanOrEqual(500 + PAST_TOLD_MS)
    })

    await it('goes at once after a pause in which words came and nobody was walked', async () => {
      const into = new HandsIn()
      const way = [{ atMs: 0, turn: 0, strength: 8 }]
      into.hear(told(0, way), 0)
      into.next(16, 0)
      for (let now = 33; now < 3000; now += 33) into.hear(told(now, way), now)
      expect(into.next(16, 3000).moveX).toBeGreaterThan(0.9)
    })

    await it('tells words that come late from a line that was gone, also with four frames a second', async () => {
      const way = [{ atMs: 0, turn: 0, strength: 8 }]
      const gone = (isLost: boolean) => {
        const into = new HandsIn()
        for (let now = 0; now <= 1000; now += 250) {
          into.hear(told(now, way), now)
          into.next(250, now)
        }
        const before = into.playedMs ?? 0
        // Nothing for a second and a half, and then all of it, or only the last word.
        for (let atMs = isLost ? 2500 : 1250; atMs <= 2500; atMs += 250) into.hear(told(atMs, way), 2500)
        into.next(16, 2500)
        return Math.round((into.playedMs ?? 0) - before)
      }
      const until = 2500 - HANDS_LATE_MS
      const before = 1000 - HANDS_LATE_MS
      expect(gone(true)).toBe(until - before)
      expect(gone(false)).toBe(Math.round(until - 1000 + 16 * 1.1 - before))
    })

    for (const [stoodMs, walks] of [
      [0, 'all of it'],
      [1500, 'all of it'],
      [2600, 'nothing'],
    ] as const)
      await it(`goes ${walks} of a short way that is told after they stood for ${stoodMs} ms`, async () => {
        const into = new HandsIn()
        const [from, to] = [1000, 1400]
        const ways = [
          { atMs: 0, turn: 0, strength: 0 },
          { atMs: from, turn: 0, strength: 8 },
          { atMs: to, turn: 0, strength: 0 },
        ]
        const toldBy = (atMs: number) =>
          told(
            atMs,
            ways.filter((way) => way.atMs <= atMs),
          )
        for (let now = 0; now < from; now += 50) {
          into.hear(toldBy(now), now)
          into.next(50, now)
        }
        const comes = to + stoodMs
        for (let atMs = from; atMs <= comes; atMs += 50) into.hear(toldBy(atMs), comes)
        let far = 0
        let lasts = 0
        for (let now = comes; now < comes + 1000; now += 25) {
          into.hear(toldBy(now + 1), now + 1)
          const { moveX } = into.next(25, now + 2)
          far += moveX * 25
          if (moveX > 0) lasts += 25
        }
        expect(Math.round(far)).toBe(walks === 'nothing' ? 0 : to - from)
        // No longer than they went themselves: whoever leads sees it for that long.
        expect(lasts).toBeLessThanOrEqual(to - from)
      })

    await it('finds its clock again when the run of the guest stood still', async () => {
      const into = new HandsIn()
      const way = [{ atMs: 0, turn: 0, strength: 8 }]
      for (let now = 0; now < 1000; now += 33) into.hear(told(now, way), now)
      into.next(16, 1000)
      // Two seconds in which their run did not go on.
      const [begins, turns] = [1000, 1100]
      const ways = [...way, { atMs: turns, turn: 16, strength: 8 }]
      for (let atMs = begins; atMs < begins + 600; atMs += 33) {
        into.hear(told(atMs, atMs < turns ? way : ways), atMs + 2000)
        into.next(33, atMs + 2000)
      }
      const played = into.playedMs ?? 0
      expect(Math.abs(played - (begins + 594 - HANDS_LATE_MS))).toBeLessThan(20)
      expect(into.next(16, begins + 2610).moveY).toBeGreaterThan(0.9)
    })

    await it('turns within a step for as long as they did, and looks where they hold now', async () => {
      const into = new HandsIn()
      const ways = [
        { atMs: 0, turn: 0, strength: 8 },
        { atMs: 125, turn: 16, strength: 8 },
      ]
      into.hear(told(100, [ways[0]]), 0)
      into.next(16, 0)
      into.hear(told(200, ways), 100)
      // The step before ended with 66 ms less than 100 of theirs, as late as it is here.
      const from = into.playedMs ?? 0
      const wish = into.next(100, 100)
      expect(from).toBe(100 - HANDS_LATE_MS)
      expect(Math.abs(wish.moveX - (125 - from) / 100)).toBeLessThan(0.001)
      expect(Math.abs(wish.moveY - ((into.playedMs ?? 0) - 125) / 100)).toBeLessThan(0.001)
      expect(wish.headingX).toBe(0)
      expect(wish.headingY).toBe(1)
    })
  })

  await describe('a button somebody presses at another device', async () => {
    for (const seed of [1, 2, 3]) {
      await it(`does its thing once with each press, over a line that loses a fifth (${seed})`, async () => {
        // Down for 50 ms, 40 times, with the other button in between.
        const holds = (ms: number) => ({
          ...IDLE,
          actionHeld: ms % 500 > 100 && ms % 500 < 150 && ms < 20_000,
          attackHeld: ms % 500 > 300 && ms % 500 < 350 && ms < 20_000,
        })
        const weather = { delayMs: 75, jitterMs: 60, loss: 0.2, seed }
        const { steps, pressed } = walk({ guestFps: 60, leaderFps: 60, forMs: 21_000, holds, ...weather })
        expect(pressed.action).toBeGreaterThan(35)
        expect(presses(steps, 'actionHeld')).toBe(pressed.action)
        expect(presses(steps, 'attackHeld')).toBe(pressed.attack)
      })
    }

    await it('does nothing for a button that was down before the scene began', async () => {
      const holds = () => ({ ...IDLE, actionHeld: true, attackHeld: true })
      const { steps } = walk({ guestFps: 60, leaderFps: 60, forMs: 1000, holds })
      expect(presses(steps, 'actionHeld') + presses(steps, 'attackHeld')).toBe(0)
    })

    await it('is up between two presses, and an old press is none any more', async () => {
      const held = (count: number, atMs: number) => {
        const into = new HandsIn()
        into.hear(told(1000, [{ atMs: 0, turn: 0, strength: 0 }], { count, atMs }), 0)
        return Array.from({ length: 30 }, (_, i) => into.next(16, i * 16).actionHeld)
      }
      // As many as wait at most, and never two steps in a row.
      const waiting = held(9, 1000)
      expect(waiting.filter(Boolean).length).toBe(3)
      expect(waiting.some((isHeld, i) => isHeld && waiting[i + 1])).toBe(false)
      expect(held(1, 200).some(Boolean)).toBe(false)
    })
  })

  await describe('what somebody who plays along tells', async () => {
    await it('goes at once when their way changes, and else now and then', async () => {
      const out = new HandsOut(4)
      const sentAt: number[] = []
      for (let now = 0; now < 200; now += 10) {
        out.ask(now === 50 || now === 60 ? RIGHT : IDLE)
        out.pass(10)
        if (out.take(now)) sentAt.push(now)
      }
      expect(sentAt).toStrictEqual([0, 30, 50, 70, 100, 130, 160, 190])
    })

    await it('says a change again for a while, and which way it was before', async () => {
      const out = new HandsOut(4)
      let last: Hands | null = null
      for (let now = 0; now < 1000; now += 10) {
        out.ask(now >= 900 ? RIGHT : now >= 400 ? { ...IDLE, moveY: 1 } : IDLE)
        out.pass(10)
        last = out.take(now) ?? last
      }
      expect(last?.scene).toBe(4)
      expect(last?.ways).toStrictEqual([
        { atMs: 400, ...wayOf(0, 1) },
        { atMs: 900, ...wayOf(1, 0) },
      ])
    })
  })
}
