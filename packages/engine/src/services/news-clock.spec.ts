/** When a line of news is on the screen, and when it has been read. */

import { describe, expect, it } from '@gjsify/unit'
import { Scene } from 'excalibur'
import { ControlLockComponent } from '../components/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { NewsClock } from './news-clock.ts'
import { NEWS_CALM_MS, NEWS_LINE_MS, NEWS_READ_MS } from './player-busy.ts'

function told(shownMs = 0) {
  const scene = new Scene()
  const cover = () => SessionState.set(scene, new ControlLockComponent())
  const uncover = () => SessionState.unset(scene, ControlLockComponent)
  return { scene, clock: new NewsClock(), line: { shownMs }, cover, uncover }
}

export default async () => {
  await describe('the clock of a line of news', async () => {
    await it('waits for a moment of calm, and anew after everything that covers the line', async () => {
      const { scene, clock, line, cover, uncover } = told()
      clock.pass(scene, line, NEWS_CALM_MS - 1)
      expect(clock.isCalm).toBe(false)
      clock.pass(scene, line, 1)
      expect(clock.isCalm).toBe(true)
      cover()
      clock.pass(scene, line, NEWS_CALM_MS)
      expect([clock.isBusy, clock.isCalm]).toStrictEqual([true, false])
      uncover()
      clock.pass(scene, line, NEWS_CALM_MS - 1)
      expect([clock.isBusy, clock.isCalm]).toStrictEqual([false, false])
      clock.pass(scene, line, 1)
      clock.startOver()
      expect(clock.isCalm).toBe(false)
    })

    await it('lets a covered line go only when it was there long enough to read', async () => {
      for (const [shownMs, goes] of [
        [NEWS_READ_MS - 1, false],
        [NEWS_READ_MS, true],
      ] as const) {
        const { scene, clock, line, cover } = told(shownMs)
        expect(clock.pass(scene, line, 20)).toBe(false)
        expect(line.shownMs).toBe(shownMs)
        cover()
        expect(clock.pass(scene, line, 20)).toBe(goes)
        // What is not gone comes again from the beginning.
        expect(line.shownMs).toBe(0)
        expect(clock.pass(scene, null, 20)).toBe(false)
      }
    })

    await it('says when a line has had its time, the usual one or its own', async () => {
      const { clock, line } = told()
      expect(clock.show(line, NEWS_LINE_MS - 1)).toBe(false)
      expect(clock.show(line, 1)).toBe(true)
      expect(line.shownMs).toBe(0)
      expect(clock.show(line, NEWS_READ_MS, NEWS_READ_MS)).toBe(true)
    })
  })
}
