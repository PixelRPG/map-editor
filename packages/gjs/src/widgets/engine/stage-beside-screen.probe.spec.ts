/**
 * The picture of a stage is made by another half of Excalibur than the one on
 * the screen, so the two could drift apart. Needs GTK and a display with GL.
 */

import { describe, expect, it } from '@gjsify/unit'

const isGjs = typeof (globalThis as { imports?: unknown }).imports !== 'undefined'
const HARVEST = '../../games/harvest/game-project.json'
/** It opens the harvest twice. */
const PATIENT = { timeout: 60_000 }

export default async () => {
  await describe('a stage beside a real screen', async () => {
    const probe = isGjs ? await import('./stage-beside-screen.probe.ts') : null
    if (!probe?.hasGl()) {
      await it.skip('needs GJS + a display with GL')
      return
    }

    // Half a second in: the square with its people and the hearts. Five seconds in: the mayor talks.
    await it(
      'shows the village of the harvest as the screen does',
      async () => {
        const [square, talk] = await probe.differences(HARVEST, 'village', [30, 300])
        expect(square).toBeLessThan(0.05)
        expect(talk).toBeLessThan(0.05)
      },
      PATIENT,
    )
  })
}
