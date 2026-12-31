import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import type { GameProjectData } from '@pixelrpg/engine'

import { openGame } from './every-page.probe.ts'

/** The widgets need a display; without one the spec counts as skipped. */
export function hasDisplay(): boolean {
  return Gtk.init_check() && Gdk.Display.get_default() !== null
}

function switchesIn(root: Gtk.Widget | null | undefined): Adw.SwitchRow[] {
  if (root instanceof Adw.SwitchRow) return [root]
  const found: Adw.SwitchRow[] = []
  for (let child = root?.get_first_child(); child; child = child.get_next_sibling()) found.push(...switchesIn(child))
  return found
}

/** The list needs a loose thing that is not carried yet, whatever the game itself does. */
function signStays({ entityLibrary = [] }: GameProjectData): void {
  const sign = entityLibrary.find(({ id }) => id === 'garden-sign')
  if (sign) sign.components = sign.components.filter(({ type }) => type !== 'carriable')
}

/** Presses the switches of the list, and says after each step what the game carries and what the list shows. */
export async function throughTheList() {
  const { window, parts, act, close } = await openGame(undefined, signStays, false)
  try {
    act('carried-things')
    const rows = () => switchesIn(window.get_visible_dialog())
    const [all] = rows()
    const row = (title: string) => rows().find((one) => one.get_title() === title)
    const isCarried = (id: string) =>
      parts._projectStore.findEntity(id)?.components.some(({ type }) => type === 'carriable') ?? false
    const now = () => ({
      sign: [row('Garden sign')?.get_active(), isCarried('garden-sign')],
      bale: [row('Hay bale')?.get_active(), isCarried('hay-bale')],
      all: all.get_active(),
    })
    const first = now()
    const before = rows()
    row('Garden sign')?.set_active(true)
    const withSign = now()
    // A row made anew under the finger would lose the press.
    const areTheSame = rows().every((one, i) => one === before[i])
    all.set_active(true)
    const withAll = now()
    all.set_active(false)
    const withNone = now()
    return { first, withSign, areTheSame, withAll, withNone }
  } finally {
    close()
  }
}
