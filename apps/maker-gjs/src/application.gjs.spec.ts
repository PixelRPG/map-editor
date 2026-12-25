/** The icons of the app are there before GTK starts to read its icon theme. Needs GTK. */

import Gio from '@girs/gio-2.0'
import { describe, expect, it } from '@gjsify/unit'

import { Application } from './application.ts'

const ICONS = '/org/pixelrpg/maker/icons/scalable/actions'

export default async () => {
  await describe('application', async () => {
    // Registered in `startup` they were too late in some starts only, so what
    // the theme knows afterwards would pass most of the time without the fix.
    await it('brings its icons before it starts', async () => {
      const application = new Application()
      expect(application.isRegistered).toBe(false)
      const names = Gio.resources_enumerate_children(ICONS, Gio.ResourceLookupFlags.NONE)
      expect(names.includes('map-symbolic.svg')).toBe(true)
    })
  })
}
