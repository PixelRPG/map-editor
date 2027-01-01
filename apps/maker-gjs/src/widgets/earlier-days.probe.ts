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
import { findTemplateById, TEMPLATES_ROOT } from '../services/templates.ts'
import { dayTitle } from './earlier-days-dialog.ts'
import { openGame } from './every-page.probe.ts'
import type { WindowToasts } from './window-toasts.ts'

export { hasDisplay } from './display.probe.ts'

const EXAMPLE = 'harvest'

interface Parts {
  _projectStore: ProjectStore
  _loadedProject: LoadedProject | null
  _projects: { load(path: string): Promise<string>; openTemplate(id: string): Promise<void> }
  _toasts: WindowToasts
}

/** An own game that was last touched yesterday. */
export function gameOfYesterday(name: string, template = 'blank-starter'): string {
  const dir = makeOwnCopy(`${TEMPLATES_ROOT}/${template}`, documentsDir(), name) ?? ''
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
    parts._projectStore.maps.createMap('Tower', { columns: 8, rows: 8 })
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

/** The ways to leave the dialogs of a game that did not open, and how often "Start fresh" was offered after each. */
export async function freshAfter(): Promise<Record<string, number>> {
  const { window, parts: all, close } = await openGame()
  const parts = all as unknown as Parts
  const dialog = () => (window as Adw.ApplicationWindow).get_visible_dialog()
  const isList = () => dialog()?.get_title() === 'How it used to be' && !!dialog()?.get_mapped()
  let offers = 0
  const showStartFresh = parts._toasts.showStartFreshToast.bind(parts._toasts)
  parts._toasts.showStartFreshToast = (...args) => {
    offers++
    return showStartFresh(...args)
  }
  const press = (words: string) => {
    const buttons = find(dialog() as Gtk.Widget, isButton)
    const button = buttons.find((one) => wordsOf(one).includes(words))
    if (!button) throw new Error(`no button "${words}"`)
    button.emit('clicked')
  }
  const look = async () => {
    press('How it used to be')
    await until(isList)
  }
  const ways: Record<string, () => Promise<void>> = {
    'Not now': async () => press('Not now'),
    Escape: async () => void dialog()?.close(),
    'the list, closed': async () => {
      await look()
      dialog()?.close()
    },
    'the list, a day opened': async () => {
      await look()
      const before = parts._loadedProject
      press('Open as a copy')
      await until(() => parts._loadedProject !== before)
    },
  }
  const found: Record<string, number> = {}
  try {
    const template = findTemplateById(EXAMPLE)
    if (!template) throw new Error('no example')
    const example = gameOfYesterday(template.name, GLib.path_get_basename(GLib.path_get_dirname(template.projectPath)))
    await parts._projects.load(example)
    parts._projectStore.maps.createMap('Tower', { columns: 8, rows: 8 })
    const own = gameOfYesterday('Berta')
    await parts._projects.load(own)
    parts._projectStore.maps.createMap('Tower', { columns: 8, rows: 8 })
    for (const game of [example, own]) GLib.file_set_contents(game, '{ "name": ')
    const tryOut = async (name: string, open: () => Promise<unknown>, leave: () => Promise<void>) => {
      offers = 0
      await open()
      const early = offers
      await leave()
      await until(() => !dialog())
      found[name] = early ? -1 : offers
    }
    for (const [name, leave] of Object.entries(ways)) {
      await tryOut(name, () => parts._projects.openTemplate(EXAMPLE), leave)
    }
    await tryOut('an own game', () => parts._projects.load(own), ways['Not now'])
    return found
  } finally {
    close()
  }
}
