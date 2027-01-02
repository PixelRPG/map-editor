/** The widget half of `large-text.test-data.ts`, loaded lazily so no other bundle sees `gi://`. */

import '../i18n.ts'

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { bindtextdomain, gettext, LocaleCategory, setlocale } from 'gettext'

import applicationStyle from '../application.css'
import { APPLICATION_ID } from '../constants.ts'
import { localeDir } from '../i18n.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { cutOff, onOneAnother, tooWideFor } from './cut-off.probe.ts'
import { threeWindowButtons } from './desktop.probe.ts'
import { GAME, type Look, pause, settle, tourOfDialogs, tourOfPages } from './every-page.probe.ts'
import { Walk } from './walk.test-data.ts'

export { hasDisplay } from './display.probe.ts'

export const UPRIGHT = { width: 360, height: 640 }
/** Smaller than any phone of today on its side. */
export const ON_ITS_SIDE = { width: 640, height: 360 }
/** What the keyboard on the screen leaves of it: half, and a margin at the lower edge may go. */
const ABOVE_KEYBOARD = 180 + 10
/** A dialog stands on the lower edge, so what is too much is cut off at its top, where a search and the buttons are. */
const DIALOG_ABOVE_KEYBOARD = 180
/** GNOME's switch for large text, and one step more, which its settings also offer. */
export const LARGE = 1.25
const LARGER = 1.5

/** Place → what is not all there. Only places that have any. */
export type Unseen = Record<string, string[]>

function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  return value && typeof value === 'object' ? Object.values(value).flatMap(textsIn) : []
}

/** Every text of the game that is open: names may be as long as whoever wrote them likes. */
function textsOfGame(): string {
  const root = join(TEMPLATES_ROOT, GAME)
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.json'))
  return files.flatMap((file) => textsIn(JSON.parse(readFileSync(join(root, file), 'utf8')))).join('\n')
}

/** Counts for what is built from here on. */
function speak(language: string | null): void {
  if (language === null) GLib.unsetenv('LANGUAGE')
  else GLib.setenv('LANGUAGE', language, true)
  // It remembers what it found until the domain is bound to another folder.
  bindtextdomain(APPLICATION_ID, '/')
  bindtextdomain(APPLICATION_ID, localeDir())
  // In the plain C locale, as on a test machine, it translates nothing.
  setlocale(LocaleCategory.MESSAGES, 'en_US.UTF-8')
}

/** Whether one can type on a page: only then a keyboard comes up. */
function hasField(widget: Gtk.Widget): boolean {
  if (!widget.get_mapped()) return false
  if ((widget instanceof Gtk.Text || widget instanceof Gtk.TextView) && widget.editable) return true
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) if (hasField(child)) return true
  return false
}

/** The least height of what is in `window`, which asks for less than that itself. */
function heightOfPage(window: Gtk.Widget): number {
  const content = window instanceof Adw.ApplicationWindow ? window.get_content() : null
  const page = content instanceof Adw.BreakpointBin ? content.get_child() : content
  return page?.measure(Gtk.Orientation.VERTICAL, window.get_width())[0] ?? 0
}

/** The least height of `dialog`. */
function heightOfDialog(dialog: Adw.Dialog): number {
  const least = dialog.get_child()?.measure(Gtk.Orientation.VERTICAL, dialog.get_child()?.get_width() ?? -1)[0] ?? 0
  return Math.max(dialog.heightRequest, least)
}

export function onNextFrame(widget: Gtk.Widget): Promise<void> {
  return new Promise((resolve) => {
    // A screen that draws no frame still lays out in `settle`.
    const patience = setTimeout(resolve, 100)
    widget.add_tick_callback(() => {
      clearTimeout(patience)
      resolve()
      return GLib.SOURCE_REMOVE
    })
    widget.queue_draw()
  })
}

/** The screen of somebody who reads `language`, with the looks of the app and letters of any size, until `close`. */
export function screenIn(language: string) {
  const settings = Gtk.Settings.get_default()
  const display = Gdk.Display.get_default()
  if (!settings || !display) throw new Error('No screen')
  const before = {
    dpi: settings.gtk_xft_dpi,
    moves: settings.gtk_enable_animations,
    language: GLib.getenv('LANGUAGE'),
  }
  const letters = (scale: number): void => {
    settings.gtk_xft_dpi = Math.round(96 * Pango.SCALE * scale)
  }
  const style = new Gtk.CssProvider()
  style.load_from_string(applicationStyle)
  Gtk.StyleContext.add_provider_for_display(display, style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
  settings.gtk_enable_animations = false
  const ownButtons = threeWindowButtons(settings)
  speak(language)
  const close = () => {
    settings.gtk_xft_dpi = before.dpi
    settings.gtk_enable_animations = before.moves
    ownButtons()
    Gtk.StyleContext.remove_provider_for_display(display, style)
    speak(before.language)
  }
  return { letters, close }
}

/**
 * The way through the pages or the dialogs on a phone of this `size`, in stages. With large letters every word of ours is there
 * whole; with larger ones a word may end in "…", but nothing is out of reach. A stage that is not done after
 * `limitMs` fails and says where it is. The screen has the letters and the language until `close`.
 */
export function largeTextTour(language: string, what: 'pages' | 'dialogs', limitMs: number, size = UPRIGHT) {
  const { letters, close: asBefore } = screenIn(language)
  letters(LARGE)

  let walk = new Walk()
  let unseen: Unseen = {}
  let places = 0
  const names = textsOfGame()
  // A door is called by two of them, and a heading may end with one: Mood of “Forest”.
  const isName = (text: string) =>
    text.split(' → ').every((name) => names.includes(/[“„]([^“”]+)[“”]$/.exec(name)?.[1] ?? name))
  const look: Look = async (place, root) => {
    // The size of the place before stays for the first look: a new one lays out the whole window again,
    // and that is most of the time all this takes.
    const all = size === ON_ITS_SIDE ? [1, LARGE, LARGER] : [LARGE, LARGER]
    const scales = places % 2 === 0 ? all : all.toReversed()
    places++
    if (!root) {
      unseen[place] = ['did not open']
      return
    }
    for (const scale of scales) {
      walk.does(`gets letters of ${scale}`)
      letters(scale)
      settle()
      walk.does(`waits for a frame with letters of ${scale}`)
      await onNextFrame(root)
      settle()
      // What follows a frame later: the names of the maps in World, a page with a breakpoint of its own.
      await onNextFrame(root)
      walk.does(`is measured with letters of ${scale}`)
      settle()
      const { words, parts } = cutOff(root, isName)
      const behind = root.get_root() as Gtk.Window | null
      const page = behind !== root && behind?.get_child()
      if (page) parts.push(...tooWideFor(page, size.width))
      const window = (root.get_root() ?? root) as Gtk.Widget
      const [width, height] = [window.get_width(), window.get_height()]
      // A window that asks for more than the screen has is cut off there, and nothing in it knows.
      if (width > size.width || height > size.height) parts.push(`the window is ${width}x${height}`)
      // More than that is cut off while somebody types, and the field may be in that part.
      if (size === ON_ITS_SIDE && scale === 1 && hasField(root)) {
        const [needs, room] =
          root instanceof Adw.Dialog
            ? [heightOfDialog(root), DIALOG_ABOVE_KEYBOARD]
            : [root === window ? heightOfPage(window) : 0, ABOVE_KEYBOARD]
        if (needs > room) parts.push(`needs ${needs} px of height, and the keyboard leaves ${room}`)
      }
      const list = [...(scale === LARGE ? words : []), ...parts, ...onOneAnother(root)]
      if (list.length > 0) unseen[`${place}, ${scale}`] = list
    }
  }
  const { stages, close } = what === 'pages' ? tourOfPages(look, size) : tourOfDialogs(look, size)
  return {
    stages: stages.map(({ chapter, name, go }) => ({
      chapter,
      name,
      async look(): Promise<{ unseen: Unseen; newGame: string; places: number }> {
        const seenBefore = places
        walk = new Walk()
        unseen = {}
        await walk.within(limitMs, () => go(walk))
        await pause(0)
        return { unseen, newGame: gettext('New game'), places: places - seenBefore }
      },
    })),
    close() {
      close()
      asBefore()
    },
  }
}
