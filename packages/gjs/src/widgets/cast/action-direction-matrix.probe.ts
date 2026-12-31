import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation } from '@pixelrpg/engine'

import { pumpUntil } from '../editor/pixel-probe.ts'
import { ActionDirectionMatrix } from './action-direction-matrix.ts'

/** GTK-only; the spec loads this lazily. */

function buttonsIn(widget: Gtk.Widget): Gtk.Button[] {
  const own = widget instanceof Gtk.Button ? [widget] : []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) own.push(...buttonsIn(child))
  return own
}

function wordsIn(widget: Gtk.Widget): string[] {
  const own = widget instanceof Gtk.Label ? [widget.get_label()] : []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) own.push(...wordsIn(child))
  return own
}

/** The words on the page with one walk of two pictures. */
export function matrixWords(fullView: boolean): string[] {
  Adw.init()
  const matrix = new ActionDirectionMatrix()
  const frames = [0, 1].map((spriteId) => ({ spriteId, duration: 200 }))
  const animations = [{ id: 'walk-down', frames }]
  matrix.setCharacter({ id: 'bird', name: 'Bird', kind: 'hero', spriteSetId: 'bird', animations })
  matrix.fullView = fullView
  return wordsIn(matrix)
}

/** What the page says of a figure with `animations`: of each cell for something in the hands, of what is missing, and below "Custom". */
export function carryingPlaces(animations: CharacterAnimation[], canCarry: boolean) {
  Adw.init()
  const matrix = new ActionDirectionMatrix()
  matrix.canCarry = canCarry
  matrix.setCharacter({ id: 'bird', name: 'Bird', kind: 'hero', spriteSetId: 'bird', animations })
  const cells = matrix['_carrying'].actions.flatMap((action) =>
    ['up', 'down', 'left', 'right'].map((side) => {
      const id = `${action}-${side}`
      const [caption] = wordsIn(matrix['_cellsById'].get(id) as Gtk.Widget)
      const row = matrix['_rowsById'].get(id) as Adw.ActionRow
      return caption === row.get_subtitle() ? caption : `${caption}, but on a phone ${row.get_subtitle()}`
    }),
  )
  return {
    isOffered: matrix['_carryBox'].get_visible(),
    cells,
    missing: matrix['_statusPill'].get_label(),
    custom: matrix['_customHeading'].get_visible() ? wordsIn(matrix['_customBox']) : [],
  }
}

/** Whether the "⋯" of the last walk has the focus, before and after its pictures changed. */
export function focusOverAnEdit(): boolean[] {
  Adw.init()
  const matrix = new ActionDirectionMatrix()
  const show = (pictures: number) => {
    const frames = Array.from({ length: pictures }, (_, spriteId) => ({ spriteId, duration: 200 }))
    const animations = ['walk-down', 'walk-right'].map((id) => ({ id, frames }))
    matrix.setCharacter({ id: 'bird', name: 'Bird', kind: 'hero', spriteSetId: 'bird', animations })
  }
  show(1)
  const window = new Gtk.Window({ default_width: 360, default_height: 640, child: matrix })
  window.present()
  pumpUntil(() => matrix.get_width() > 0, 'the page of the animations')
  const lastMenu = () =>
    menusIn(matrix)
      .filter((button) => button.get_mapped())
      .at(-1)
  const isThere = () => {
    const [focus, menu] = [window.get_focus(), lastMenu()]
    return !!focus && !!menu && (focus === menu || focus.is_ancestor(menu))
  }
  lastMenu()?.grab_focus()
  const seen = [isThere()]
  show(2)
  seen.push(isThere())
  window.destroy()
  return seen
}

/** The layout shown wide, narrow and wide again; between them the page must stop asking for frames. */
export function layoutsByWidth(): string[] {
  Adw.init()
  const matrix = new ActionDirectionMatrix()
  const window = new Gtk.Window({ default_width: 900, default_height: 640, child: matrix })
  window.present()
  const shown = () => matrix['_tables'].map(({ layout }) => layout.get_visible_child_name()).join(' ')
  const seen: string[] = []
  try {
    for (const [margin, layout] of [
      [0, 'grid grid'],
      [600, 'list list'],
      [0, 'grid grid'],
    ] as const) {
      matrix.set_margin_end(margin)
      pumpUntil(() => shown() === layout, `the ${layout}`)
      waitForRest(window)
      seen.push(shown())
    }
  } finally {
    window.destroy()
  }
  return seen
}

/** Until a fifth of a second has passed without a frame. */
function waitForRest(window: Gtk.Window): void {
  const clock = window.get_frame_clock()
  if (!clock) throw new Error('the window has no frame clock')
  let last = GLib.get_monotonic_time()
  const id = clock.connect('update', () => {
    last = GLib.get_monotonic_time()
  })
  // At rest nothing else would wake the loop.
  const wake = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => GLib.SOURCE_CONTINUE)
  try {
    pumpUntil(() => GLib.get_monotonic_time() - last > 200_000, 'a rest between the frames')
  } finally {
    GLib.source_remove(wake)
    clock.disconnect(id)
  }
}

function menusIn(widget: Gtk.Widget): Gtk.MenuButton[] {
  const own = widget instanceof Gtk.MenuButton ? [widget] : []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) own.push(...menusIn(child))
  return own
}

/** What the page offers to mirror for `animations`, and what it asks for when each is tapped. */
export function mirrorOffers(animations: CharacterAnimation[]): { labels: string[]; asked: string[] } {
  Adw.init()
  const matrix = new ActionDirectionMatrix()
  matrix.setCharacter({ id: 'bird', name: 'Bird', kind: 'hero', spriteSetId: 'bird', animations })
  const asked: string[] = []
  matrix.connect('mirror-requested', (_m: ActionDirectionMatrix, side: string) => {
    asked.push(side)
  })
  const offered = buttonsIn(matrix).flatMap((button) => {
    const content = button.get_child()
    return button.get_visible() && content instanceof Adw.ButtonContent ? [{ button, label: content.get_label() }] : []
  })
  for (const { button } of offered) button.emit('clicked')
  return { labels: offered.map(({ label }) => label), asked }
}
