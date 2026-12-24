import { describe, expect, it } from '@gjsify/unit'
import { type Gait, newGait, trackGait } from './gait.ts'

const FRAME_MS = 16
const SPEED = 32
/** The way of one frame at full speed, in px. */
const STEP = (SPEED * FRAME_MS) / 1000

/** What it showed after each of `times` frames, `move` saying how far each of them went. */
function go(gait: Gait, times: number, move: (i: number) => readonly [number, number], speed = SPEED): string[] {
  return Array.from({ length: times }, (_, i) => {
    trackGait(gait, ...move(i), FRAME_MS, speed)
    return gait.moving ? gait.facing : 'stands'
  })
}
const changes = (shown: string[]) => shown.filter((value, i) => i > 0 && value !== shown[i - 1]).length

export default async () => {
  await describe('the gait of somebody who moves by pixels', async () => {
    await it('walks as soon as it goes anywhere, each way', async () => {
      const seen = [
        [0, -STEP],
        [0, STEP],
        [-STEP, 0],
        [STEP, 0],
      ].map(([dx, dy]) => go(newGait(), 3, () => [dx, dy])[2])
      expect(seen).toStrictEqual(['up', 'down', 'left', 'right'])
    })

    await it('stands within a fifth of a second and still looks where it went', async () => {
      const gait = newGait()
      go(gait, 30, () => [-STEP, 0])
      const shown = go(gait, 30, () => [0, 0])
      expect(shown.indexOf('stands') * FRAME_MS < 200).toBe(true)
      expect(changes(shown)).toBe(1)
      expect(gait.facing).toBe('left')
    })

    await it('does not flicker on the diagonal', async () => {
      const gait = newGait()
      go(gait, 5, () => [STEP, 0])
      const shown = go(gait, 200, (i) => (i % 2 ? [STEP * 0.75, STEP * 0.65] : [STEP * 0.65, STEP * 0.75]))
      expect(changes(shown)).toBe(0)
    })

    await it('turns at a corner once, and soon', async () => {
      const gait = newGait()
      go(gait, 60, () => [STEP, 0])
      const shown = go(gait, 60, () => [0, STEP])
      expect(changes(shown)).toBe(1)
      expect(shown.indexOf('down') * FRAME_MS < 150).toBe(true)
    })

    await it('does not walk on the spot when it is thrown back and forth', async () => {
      const gait = newGait()
      go(gait, 30, () => [STEP, 0])
      const shown = go(gait, 200, (i) => [i % 2 ? STEP : -STEP, 0])
      expect(shown.slice(20).every((value) => value === 'stands')).toBe(true)
    })

    await it('keeps walking when it only gets on every third frame', async () => {
      const shown = go(newGait(), 200, (i) => [i % 3 ? 0 : STEP, 0])
      expect(changes(shown)).toBe(1)
      expect(shown[199]).toBe('right')
    })

    await it('moves the feet of a very slow one too, and not for a last bit of a pixel', async () => {
      expect(go(newGait(), 60, () => [0.05, 0], 4)[59]).toBe('right')
      expect(go(newGait(), 60, () => [0.05, 0])[59]).toBe('stands')
    })

    await it('never moves the feet of somebody without a speed, whatever moves them', async () => {
      expect(go(newGait(), 50, (i) => [i === 0 ? 1 : 0, 0], 0).every((value) => value === 'stands')).toBe(true)
      const gait = newGait()
      go(gait, 30, () => [STEP, 0])
      expect(go(gait, 1, () => [STEP, 0], 0)[0]).toBe('stands')
    })

    await it('takes no time for nothing', async () => {
      const gait = newGait()
      trackGait(gait, 5, 0, 0, SPEED)
      expect(gait.moving).toBe(false)
    })
  })
}
