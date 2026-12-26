/** The widget half of `earlier-days.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { filesIn } from '../services/earlier-days.files.ts'
import type { LoadedProject } from '../services/project-loader.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { makeOwnCopy } from '../services/own-copy.ts'
import { documentsDir } from '../services/own-game-files.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { dayTitle } from './earlier-days-dialog.ts'
import { openGame } from './names.probe.ts'

export { hasDisplay } from './display.probe.ts'

interface Parts {
  _projectStore: ProjectStore
  _loadedProject: LoadedProject | null
  _projects: { load(path: string): Promise<string> }
}

/** An own game that was last touched yesterday. */
export function gameOfYesterday(name: string): string {
  const dir = makeOwnCopy(`${TEMPLATES_ROOT}/blank-starter`, documentsDir(), name) ?? ''
  const yesterday = new Date().setHours(0, 0, 0, 0) / 1000 - 6 * 60 * 60
  for (const { path } of filesIn(dir)) {
    const file = Gio.File.new_for_path(`${dir}/${path}`)
    file.set_attribute_uint64('time::modified', yesterday, Gio.FileQueryInfoFlags.NONE, null)
  }
  return `${dir}/game-project.json`
}

function find<T extends Gtk.Widget>(widget: Gtk.Widget, is: (part: Gtk.Widget) => part is T): T[] {
  if (is(widget)) return [widget]
  const found: T[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...find(child, is))
  return found
}

const isButton = (part: Gtk.Widget): part is Gtk.Button => part instanceof Gtk.Button
const isLabel = (part: Gtk.Widget): part is Gtk.Label => part instanceof Gtk.Label
const wordsOf = (widget: Gtk.Widget) => find(widget, isLabel).map((label) => label.get_label())

export function dayNames(): string[] {
  const now = new Date(2026, 11, 30, 12).getTime()
  const days = [new Date(2026, 11, 29, 23), new Date(2026, 11, 26), new Date(2026, 11, 19), new Date(2025, 11, 30)]
  return days.map((day) => dayTitle({ changedAt: day.getTime() }, now, 'en-GB'))
}

const mapCount = (path: string): number =>
  JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1])).maps.length

/** Build in a game of yesterday, damage it, and open it as it was. */
export async function backToYesterday(): Promise<{
  offered: string | null
  maps: { broken: number; copy: number }
  isOtherFolder: boolean
  rows: number
}> {
  const { window, parts: all, close } = await openGame()
  const parts = all as unknown as Parts
  const dialog = () => (window as Adw.ApplicationWindow).get_visible_dialog()
  try {
    const game = gameOfYesterday('Berta')
    await parts._projects.load(game)
    const before = mapCount(game)
    parts._projectStore.createMap('Tower', { columns: 8, rows: 8 })
    const broken = mapCount(game)
    if (broken !== before + 1) throw new Error('the map was not saved')
    GLib.file_set_contents(game, '{ "name": "Berta", ')

    await parts._projects.load(game)
    const offer = dialog() as Adw.AlertDialog
    const offered = offer.get_response_label('look')
    offer.emit('response', 'look')
    offer.force_close()
    await until(() => dialog()?.get_title() === 'How it used to be')
    const buttons = find(dialog()?.get_child() as Gtk.Widget, isButton).filter((button) =>
      wordsOf(button).includes('Open as a copy'),
    )
    buttons[0].emit('clicked')
    await until(() => !!parts._loadedProject?.resource.data.name.startsWith('Berta from '))
    const copy = parts._loadedProject?.projectPath ?? ''
    return {
      offered,
      maps: { broken, copy: mapCount(copy) },
      isOtherFolder: copy !== game && copy.startsWith(`${documentsDir()}/PixelRPG/`),
      rows: buttons.length,
    }
  } finally {
    close()
  }
}
