import { describe, expect, it } from '@gjsify/unit'
import { FrameRest, LOOK_EVERY_MS, REST_AFTER_MS } from './frame-rest.ts'

const FRAME_MS = 16

/**
 * A screen with sixty frames a second and an engine that asks for the next one
 * first and draws then, like Excalibur. `picture` says what it shows when.
 */
function rig() {
  const state = {
    now: 0,
    picture: (_at: number) => 0,
    next: (_at: number) => Number.POSITIVE_INFINITY,
    mayRest: true,
    frames: [] as number[],
    onDraw: () => {},
    /** So long a frame takes. */
    cost: 0,
    drawnAt: 0,
  }
  let pending: ((time: number) => void) | null = null
  let last: ((time: number) => void) | null = null
  let isReplay = false
  let timers: { at: number; run: () => void }[] = []
  let shown = -1
  let isStill = false
  const rest = new FrameRest({
    request: (frame) => {
      if (!isReplay) pending = frame
      return 1
    },
    cancel: () => {
      pending = null
    },
    later: (ms, run) => {
      const timer = { at: state.now + ms, run }
      timers.push(timer)
      return () => {
        timers = timers.filter((other) => other !== timer)
      }
    },
    now: () => state.now,
    isStill: () => isStill,
    mayRest: () => state.mayRest,
    untilNextPicture: () => state.next(state.drawnAt),
  })
  let id = 0
  const engine = () => {
    id = rest.request(engine)
    state.drawnAt = state.now
    state.frames.push(state.now)
    state.onDraw()
    const picture = state.picture(state.now)
    state.now += state.cost
    isStill = picture === shown
    shown = picture
  }
  id = rest.request(engine)
  const run = (ms: number) => {
    const end = state.now + ms
    const before = state.frames.length
    for (; state.now < end; state.now++) {
      for (const timer of timers.filter(({ at }) => at <= state.now)) {
        timers = timers.filter((other) => other !== timer)
        timer.run()
      }
      if (state.now % FRAME_MS !== 0 || !pending) continue
      last = pending
      pending = null
      last(state.now)
    }
    return state.frames.length - before
  }
  /** The widget shows its last frame again by itself, as after a new size; it hears no question meanwhile. */
  const replay = () => {
    isReplay = true
    last?.(state.now)
    isReplay = false
  }
  return { state, rest, run, replay, stop: () => rest.cancel(id) }
}

export default async () => {
  await describe('an engine whose picture stands still', async () => {
    await it('rests after a second and then only looks now and then', async () => {
      const { run } = rig()
      expect(run(REST_AFTER_MS) > 50).toBe(true)
      run(100)
      const looks = run(5000)
      expect(looks >= 5000 / (LOOK_EVERY_MS + FRAME_MS) - 1 && looks <= 5000 / LOOK_EVERY_MS + 1).toBe(true)
    })

    await it('draws at once and goes on when somebody does something', async () => {
      const { rest, run } = rig()
      run(3000)
      rest.wake()
      expect(run(FRAME_MS)).toBe(1)
      expect(run(480)).toBe(30)
    })

    await it('finds a movement nobody told it of and shows all of it', async () => {
      const { state, run } = rig()
      run(3000)
      state.picture = (at) => at
      run(LOOK_EVERY_MS + 3 * FRAME_MS)
      expect(run(1600)).toBe(100)
    })

    await it('shows each step of an animation on time and rests between them', async () => {
      const { state, run } = rig()
      state.picture = (at) => Math.floor(at / 200)
      state.next = (at) => 200 - (at % 200)
      run(3000)
      state.frames.length = 0
      run(2000)
      expect(state.frames.length <= 30).toBe(true)
      for (let step = 3200; step < 5000; step += 200) {
        expect(state.frames.some((at) => at >= step && at < step + 2 * FRAME_MS)).toBe(true)
      }
    })

    await it('rests among many animations out of step, and still finds a movement', async () => {
      const { state, run } = rig()
      state.cost = 8
      const lengths = [170, 190, 200, 210, 230, 250]
      state.picture = (at) => lengths.reduce((sum, length) => sum + Math.floor(at / length), 0)
      state.next = (at) => Math.min(...lengths.map((length) => length - (at % length)))
      run(3000)
      // Not quite thirty steps a second, and four more looks for a movement.
      expect(run(3200) <= 110).toBe(true)
      state.picture = (at) => 1000 + at
      run(1000)
      expect(run(480)).toBe(30)
    })

    await it('leaves most of the time to the others where a frame takes long', async () => {
      const { state, run } = rig()
      state.cost = 80
      state.picture = (at) => Math.floor(at / 100)
      state.next = (at) => 100 - (at % 100)
      run(5000)
      expect(run(8000) * state.cost < 8000 * 0.4).toBe(true)
    })

    await it('never rests where it may not, and begins to when it may', async () => {
      const { state, run } = rig()
      state.mayRest = false
      expect(run(4800)).toBe(300)
      state.mayRest = true
      expect(run(1600) < 20).toBe(true)
    })

    await it('goes on after the widget has shown the last frame again', async () => {
      const { state, rest, run, replay } = rig()
      run(3000)
      state.picture = () => 7
      state.onDraw = () => rest.wake()
      replay()
      state.onDraw = () => {}
      expect(run(480) > 25).toBe(true)
      run(3000)
      replay()
      expect(run(1000) >= 3).toBe(true)
    })

    await it('stops for good when the engine does', async () => {
      const { rest, run, stop } = rig()
      run(3000)
      stop()
      rest.wake()
      expect(run(1000)).toBe(0)
    })
  })
}
