import { gettext as _ } from 'gettext'

import type { WindowToasts } from '../widgets/window-toasts.ts'

export interface WaterSwitch {
  isOn(): boolean
  turnOn(): void
  turnOff(): void
}

/** The first water of this person: what the hero can do in it, and the other way with one tap. */
export function sayWhatWaterDoes(
  canSwim: boolean,
  swimming: WaterSwitch,
  toasts: Pick<WindowToasts, 'showNotice' | 'showToast'>,
): void {
  if (!canSwim) {
    toasts.showNotice(_('Water stops your hero.'), { label: _('Change'), press: () => swimming.turnOn() })
    return
  }
  toasts.showNotice(_('Your hero can swim in water.'), {
    label: _('Change'),
    press: () => {
      if (!swimming.isOn()) return
      swimming.turnOff()
      toasts.showToast(_('Water stops your hero now.'))
    },
  })
}
