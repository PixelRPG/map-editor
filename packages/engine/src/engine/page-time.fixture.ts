/** The time of pages that are played in this process: it goes with their frames and only for as long as anybody waits for one. */

import { dice } from '../play-line/made-up-line.fixture.ts'

export interface TimedPage {
  /** Draw one. */
  frame(elapsedMs: number): void
  /** Some page threw: nobody gets a frame any more. */
  breakDown(error: unknown): void
  readonly frameMs: number
}

/** What a look at the clock costs, and all of them in one frame: less than the shortest frame. */
const LOOK_MS = 0.25
const MOST_MS = 8

const soon = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** One clock for all pages that are added. Each has its own frames, and `beforeFrame` hears when the next one is due. */
export function pageTime(beforeFrame: (nowMs: number) => void = () => {}) {
  const pages: { page: TimedPage; nextMs: number; lastMs: number; waiting: (() => void)[] }[] = []
  let nowMs = 0
  let isRunning = false
  /** One frame after the other; in between everybody has their say. */
  const run = async () => {
    isRunning = true
    while (pages.some(({ waiting }) => waiting.length > 0)) {
      await soon()
      const next = pages.reduce((one, other) => (other.nextMs < one.nextMs ? other : one))
      nowMs = next.nextMs
      beforeFrame(nowMs)
      next.page.frame(nowMs - next.lastMs)
      next.lastMs = nowMs
      next.nextMs += next.page.frameMs
      for (const drawn of next.waiting.splice(0)) drawn()
      await soon()
    }
    isRunning = false
  }
  return {
    now: () => nowMs,
    /** The `requestAnimationFrame` of one more page. */
    add(page: TimedPage) {
      // Two devices never draw in the same moment.
      const own = {
        page,
        lastMs: nowMs + pages.length * 5,
        nextMs: nowMs + pages.length * 5 + page.frameMs,
        waiting: [] as (() => void)[],
      }
      pages.push(own)
      return (drawn: () => void) => {
        own.waiting.push(drawn)
        if (isRunning) return
        run().catch((error) => {
          for (const one of pages) one.page.breakDown(error)
        })
      }
    },
  }
}

export type PageTime = ReturnType<typeof pageTime>

/**
 * From now on chance is that of `seed`, and whatever waits waits by `time`, not
 * by the clock of this machine: the same game each time, to the frame. Returns
 * what has to be called in every frame, and what ends it.
 */
export function sameEachTime(seed: number, now: () => number) {
  const real = { random: Math.random, clock: performance.now, setTimeout, setInterval, clearTimeout, clearInterval }
  /** Work takes time within a frame, too, or nothing would ever be put off to the next one: so much for each look at the clock. */
  let looks = 0
  let waiting: {
    readonly id: object
    readonly atMs: number
    readonly everyMs: number | null
    readonly go: () => void
  }[] = []
  const later = (go: () => void, ms: number, everyMs: number | null) => {
    const id = {}
    waiting.push({ id, atMs: now() + ms, everyMs, go })
    return id
  }
  const forget = (clear: typeof clearTimeout) => (known: never) => {
    waiting = waiting.filter(({ id }) => id !== known)
    clear(known)
  }
  Math.random = dice(seed)
  performance.now = () => now() + Math.min(looks++ * LOOK_MS, MOST_MS)
  Object.assign(globalThis, {
    // The next moment is no waiting: the frames themselves come by it.
    setTimeout: (go: () => void, ms = 0) => (ms > 0 ? later(go, ms, null) : real.setTimeout(go, 0)),
    setInterval: (go: () => void, ms = 0) => later(go, ms, ms),
    clearTimeout: forget(real.clearTimeout),
    clearInterval: forget(real.clearInterval),
  })
  return {
    frame(): void {
      looks = 0
      const due = waiting.filter(({ atMs }) => atMs <= now())
      waiting = waiting.filter((one) => !due.includes(one))
      for (const { id, atMs, everyMs, go } of due) {
        if (everyMs !== null) waiting.push({ id, atMs: atMs + everyMs, everyMs, go })
        go()
      }
    },
    end(): void {
      const { random, clock, ...timers } = real
      Math.random = random
      performance.now = clock
      Object.assign(globalThis, timers)
    },
  }
}
