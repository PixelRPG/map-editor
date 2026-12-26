import { describe, expect, it } from '@gjsify/unit'

import { RECORDING_RATE } from './recording.ts'
import { type RecordingProblem, type SampleSource, SoundRecorder } from './sound-recorder.ts'

/** A microphone that hears `loud`, a tenth of a second at a time. */
class Microphone implements SampleSource {
  isOpen = false
  read = 0

  constructor(
    private readonly loud = 0.5,
    readonly synthetic = false,
  ) {}

  async readSamples(): Promise<Float32Array | null> {
    if (this.read === 0) this.isOpen = true
    await Promise.resolve()
    if (!this.isOpen) return null
    this.read++
    return new Float32Array(RECORDING_RATE / 10).fill(this.loud)
  }

  stop(): void {
    this.isOpen = false
  }
}

function record(
  microphone: SampleSource,
  limit: number,
  at?: (seconds: number, recorder: SoundRecorder) => void,
  started?: (recorder: SoundRecorder) => void,
) {
  const levels: [number, boolean, number][] = []
  return new Promise<{ done: Float32Array | RecordingProblem | null; levels: typeof levels }>((resolve) => {
    const recorder: SoundRecorder = new SoundRecorder(() => microphone, limit, {
      onLevel: (level, heard, seconds) => {
        levels.push([level, heard, seconds])
        at?.(seconds, recorder)
      },
      onDone: (done) => resolve({ done, levels }),
    })
    recorder.start()
    started?.(recorder)
    // Cancelled: nothing is ever handed over.
    setTimeout(() => resolve({ done: null, levels }), 60)
  })
}

const seconds = (done: unknown) => (done instanceof Float32Array ? done.length / RECORDING_RATE : done)

export default async () => {
  await describe('the recorder', async () => {
    await it('hands over what came until the stop, and closes the microphone', async () => {
      const microphone = new Microphone()
      const { done, levels } = await record(microphone, 10, (at, recorder) => at >= 0.3 && recorder.stop())
      expect(seconds(done)).toBeCloseTo(0.3, 5)
      expect(levels.map(([, heard]) => heard)).toStrictEqual([true, true, true])
      expect(microphone.isOpen).toBe(false)
    })

    await it('ends at the limit by itself', async () => {
      const microphone = new Microphone()
      const { done, levels } = await record(microphone, 1)
      expect(seconds(done)).toBe(1)
      expect(levels.at(-1)?.[2]).toBe(1)
      expect(microphone.isOpen).toBe(false)
    })

    await it('forgets everything when it is cancelled, and closes the microphone', async () => {
      const microphone = new Microphone()
      const { done } = await record(microphone, 10, (at, recorder) => at >= 0.2 && recorder.cancel())
      expect(done).toBeNull()
      expect(microphone.isOpen).toBe(false)
    })

    await it('knows two quick taps from a microphone that is not there', async () => {
      const { done } = await record(new Microphone(), 10, undefined, (recorder) => recorder.stop())
      expect(done).toBe('nothing-heard')
    })

    await it('does not take nothing but zeros for a microphone', async () => {
      const { done, levels } = await record(new Microphone(0), 10)
      expect(done).toBe('no-microphone')
      // It does not count to ten first.
      expect(levels.at(-1)?.[2]).toBeCloseTo(4.9, 5)
      const stopAt = (end: number) => (at: number, recorder: SoundRecorder) => {
        if (at >= end) recorder.stop()
      }
      expect((await record(new Microphone(0), 10, stopAt(2))).done).toBe('no-microphone')
      expect((await record(new Microphone(0), 10, stopAt(0.3))).done).toBe('nothing-heard')
      // A quiet room is a microphone that heard nobody: the page says to go closer.
      expect(seconds((await record(new Microphone(0.001), 10)).done)).toBe(10)
    })

    await it('says that there is no microphone', async () => {
      const tone = new Microphone(0.5, true)
      expect((await record(tone, 10)).done).toBe('no-microphone')
      // A test tone in its place is never read.
      expect(tone.read).toBe(0)
      const broken: SampleSource = {
        synthetic: false,
        readSamples: () => Promise.reject(new Error('busy')),
        stop: () => {},
      }
      expect((await record(broken, 10)).done).toBe('no-microphone')
    })
  })
}
