import { describe, expect, it } from '@gjsify/unit'
import { type Clock, EventEmitter, type Keyboard, Keys } from 'excalibur'
import { eventTime, frameLength, frameStep, type FrameStep, stepAt, steadyClock, stepsIn } from './frame-steps.ts'
import { KeyTimes } from './key-times.ts'

/** A clock moved by hand that counts the way Excalibur's does, its rule for a frame over 200 ms included. */
function rig() {
  let nowMs = 5000
  const counted: number[] = []
  let readMs = nowMs
  const engine = {
    clock: {
      now: () => nowMs,
      update(overrideMs?: number) {
        let elapsedMs = nowMs - readMs || 1
        readMs = nowMs
        if (elapsedMs > 200) elapsedMs = 1
        counted.push(overrideMs || elapsedMs)
      },
    } as unknown as Clock,
  }
  let ended = 0
  steadyClock(engine, () => ended++)
  return {
    engine,
    counted,
    ended: () => ended,
    after(ms: number) {
      nowMs += ms
      ;(engine.clock as unknown as { update(): void }).update()
    },
  }
}

const step = (index: number, count: number): FrameStep => ({ fromMs: 0, toMs: 100, index, count })
const NOTHING_HELD = { isHeld: () => false }
/** In which of the four steps of a frame of 100 ms the key counts as down. */
const heldIn = (times: KeyTimes, isHeld: boolean, count = 4) =>
  Array.from({ length: count }, (_, i) => times.during({ isHeld: () => isHeld }, step(i, count)).isHeld(Keys.Up))

export default async () => {
  await describe('frame steps', async () => {
    await it('counts a long frame in full, up to a quarter of a second', async () => {
      const { after, counted, ended } = rig()
      for (const ms of [17, 50, 100, 140, 201, 250, 500, 999]) after(ms)
      expect(counted).toStrictEqual([17, 50, 100, 140, 201, 250, 250, 250])
      expect(ended()).toBe(8)
    })

    await it('does not catch up what passed while nobody looked', async () => {
      const { after, counted } = rig()
      after(17)
      after(10 * 60_000)
      after(17)
      expect(counted.map(Math.round)).toStrictEqual([17, 17, 17])
    })

    await it('never counts nothing, nor back', async () => {
      expect([frameLength(0), frameLength(-5), frameLength(Number.NaN)]).toStrictEqual([1, 1, 1])
    })

    await it('leaves a frame whole at 40 a second and faster', async () => {
      expect([1, 8, 16.7, 22, 25].map(stepsIn)).toStrictEqual([1, 1, 1, 1, 1])
      expect([26, 50, 100, 250].map(stepsIn)).toStrictEqual([2, 2, 4, 10])
    })

    await it('says when the frame was', async () => {
      const { engine, after } = rig()
      after(100)
      expect(frameStep(engine)).toStrictEqual({ fromMs: 5000, toMs: 5100, index: 0, count: 1 })
      expect([-9, 0, 24, 25, 99, 100, 500].map((ms) => stepAt(step(0, 4), ms))).toStrictEqual([0, 0, 0, 1, 3, 3, 3])
    })

    await it('reads the time of an event, whichever clock it is from', async () => {
      expect(eventTime({ timeStamp: 1234 }, 2000)).toBe(1234)
      expect(Math.abs(eventTime({ timeStamp: Date.now() - 50 }, 2000) - 1950) < 20).toBe(true)
      expect([eventTime(undefined, 7), eventTime({ timeStamp: 0 }, 7)]).toStrictEqual([7, 7])
    })
  })

  await describe('key times', async () => {
    await it('hold a key for the steps it was down in', async () => {
      const pressed = new KeyTimes()
      pressed.note(Keys.Up, true, 50)
      expect(heldIn(pressed, true)).toStrictEqual([false, false, true, true])
      const released = new KeyTimes()
      released.note(Keys.Up, true, 0)
      released.forget()
      released.note(Keys.Up, false, 50)
      expect(heldIn(released, false)).toStrictEqual([true, true, false, false])
      const tapped = new KeyTimes()
      tapped.note(Keys.Up, true, 30)
      tapped.note(Keys.Up, false, 80)
      expect(heldIn(tapped, false)).toStrictEqual([false, true, true, false])
    })

    await it('miss no tap, however short, in a long frame or a short one', async () => {
      const tapped = new KeyTimes()
      tapped.note(Keys.Up, true, 99)
      tapped.note(Keys.Up, false, 99.5)
      expect(heldIn(tapped, false)).toStrictEqual([false, false, false, true])
      expect(heldIn(tapped, false, 1)).toStrictEqual([true])
      tapped.forget()
      expect(heldIn(tapped, false)).toStrictEqual([false, false, false, false])
    })

    await it('take no key for pressed that only came up here', async () => {
      const times = new KeyTimes()
      times.note(Keys.Up, false, 50)
      expect(heldIn(times, false)).toStrictEqual([false, false, false, false])
      times.note(Keys.Up, true, 55)
      times.note(Keys.Up, false, 80)
      expect(heldIn(times, false)).toStrictEqual([false, false, true, false])
    })

    await it('let go of what was held when the window lost the keyboard', async () => {
      const down = new Set<Keys>()
      const keyboard = Object.assign(new EventEmitter(), { isHeld: (key: Keys) => down.has(key) })
      const times = new KeyTimes()
      times.watch(keyboard as unknown as Keyboard)
      const letGo = () => keyboard.emit('release', { key: Keys.Up, originalEvent: { timeStamp: 50 } } as never)
      const press = () => {
        keyboard.emit('press', { key: Keys.Up } as never)
        down.add(Keys.Up)
        times.forget()
      }
      press()
      letGo()
      expect(heldIn(times, false)).toStrictEqual([true, true, false, false])
      times.forget()
      press()
      // Another window has it now: Excalibur forgets the key and says nothing.
      down.clear()
      times.forget()
      letGo()
      expect(heldIn(times, false)).toStrictEqual([false, false, false, false])
    })

    await it('count a press for the step it falls in, and for no step before', async () => {
      const times = new KeyTimes()
      times.note(Keys.Space, true, 60)
      const kb = { isHeld: () => true, wasPressed: () => true }
      const said = Array.from({ length: 4 }, (_, i) => {
        const { isHeld, wasPressed } = times.during(kb, step(i, 4))
        return [isHeld(Keys.Space), wasPressed?.(Keys.Space)]
      })
      expect(said).toStrictEqual([
        [false, false],
        [false, false],
        [true, true],
        [true, false],
      ])
    })

    await it('leave the other keys alone', async () => {
      const times = new KeyTimes()
      times.note(Keys.Up, true, 50)
      const kb = times.during({ ...NOTHING_HELD, isHeld: (key) => key === Keys.Left }, step(0, 4))
      expect([kb.isHeld(Keys.Left), kb.isHeld(Keys.Right), kb.isHeld(Keys.Up)]).toStrictEqual([true, false, false])
    })
  })
}
