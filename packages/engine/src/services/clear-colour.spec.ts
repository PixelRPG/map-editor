import { describe, expect, it } from '@gjsify/unit'
import { Color } from 'excalibur'

import { clearColour } from './clear-colour.ts'

const LIGHT = Color.fromHex('#ededed')

export default async () => {
  await describe('clearColour', async () => {
    await it('shows the host backdrop around a map that is being edited', async () => {
      expect(clearColour(null, false, LIGHT)).toBe(LIGHT)
    })

    await it('is a calm dark in a run, not black, however light the host is', async () => {
      expect(clearColour(null, true, LIGHT).toHex()).toBe(Color.fromHex('#15192b').toHex())
      expect(clearColour(null, true, Color.Transparent).a).toBe(1)
    })

    await it('keeps the colour the map declares, in a run and out of it', async () => {
      const own = Color.fromHex('#204060').toHex()
      expect(clearColour('#204060', false, LIGHT).toHex()).toBe(own)
      expect(clearColour('#204060', true, LIGHT).toHex()).toBe(own)
    })
  })
}
