import type Gtk from '@girs/gtk-4.0'

import { stepsClock } from './clock.ts'
import { Sight } from './sight.ts'
import type { OnTheClock } from './steps-clock.ts'

/** Lets something in `widget` move by the one clock while anybody can see it: from `begin`, once it is mapped, to `end`. */
export function whileSeen(widget: Gtk.Widget, moves: Omit<OnTheClock, 'isSeen'>): { begin(): void; end(): void } {
  const sight = new Sight(widget, () => stepsClock.look())
  const one: OnTheClock = {
    isSeen: () => sight.rect() !== null,
    isAskedFor: () => moves.isAskedFor?.() ?? false,
    show: (ms) => moves.show(ms),
    rest: () => moves.rest(),
  }
  return {
    begin() {
      sight.open()
      stepsClock.add(one)
    },
    end() {
      sight.close()
      stepsClock.remove(one)
    },
  }
}
