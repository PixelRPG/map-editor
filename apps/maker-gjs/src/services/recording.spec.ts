import { describe, expect, it } from '@gjsify/unit'

import { finishedRecording, isHeard, levelOf, peakOf } from './recording.ts'

const RATE = 1000

/** Silence, a tone of `loud`, silence; in seconds. */
function tone(before: number, sounding: number, after: number, loud: number, room = 0): Float32Array {
  const samples = new Float32Array((before + sounding + after) * RATE).fill(room)
  for (let i = 0; i < sounding * RATE; i++) samples[before * RATE + i] = i % 2 ? loud : -loud
  return samples
}

export default async () => {
  await describe('a recording', async () => {
    await it('loses the silence at both ends, and no more', async () => {
      const done = finishedRecording(tone(1, 0.5, 2, 0.5, 0.004), RATE)
      expect(done?.length).toBe(20 + 500 + 120)
    })

    await it('keeps the pause between two knocks', async () => {
      const knock = tone(0.5, 0.1, 1, 0.5)
      const twice = new Float32Array([...knock, ...knock])
      expect(finishedRecording(twice, RATE)?.length).toBe(20 + 100 + 1500 + 100 + 120)
    })

    await it('is made louder when it is quiet, never so that it clips', async () => {
      expect(peakOf(finishedRecording(tone(0, 1, 0, 0.2), RATE) ?? new Float32Array())).toBeCloseTo(0.89, 2)
      // A whisper: not all the way, or the room would roar.
      expect(peakOf(finishedRecording(tone(0, 1, 0, 0.02), RATE) ?? new Float32Array())).toBeCloseTo(0.24, 2)
      expect(peakOf(finishedRecording(tone(0, 1, 0, 1), RATE) ?? new Float32Array())).toBe(1)
    })

    await it('begins and ends without a click', async () => {
      const done = finishedRecording(tone(0, 1, 0, 0.5), RATE) ?? new Float32Array()
      expect(Math.abs(done[0]) < 0.2 && Math.abs(done[done.length - 1]) < 0.2).toBe(true)
    })

    await it('is none when nobody was heard', async () => {
      expect(finishedRecording(tone(1, 1, 1, 0.005), RATE)).toBeNull()
      expect(finishedRecording(new Float32Array(), RATE)).toBeNull()
    })

    await it('shows how loud it is', async () => {
      expect([0, 0.001, 1, 2].map(levelOf)).toStrictEqual([0, 0, 1, 1])
      expect(levelOf(0.05) > 0.3 && levelOf(0.05) < levelOf(0.3)).toBe(true)
      expect([isHeard(0.005), isHeard(0.02)]).toStrictEqual([false, true])
    })
  })
}
