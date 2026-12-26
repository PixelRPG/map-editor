/** The widget half of `names.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'

import { messagesOf } from './dialog-messages.ts'
import { type Look, seeDialogs, seePages } from './every-page.probe.ts'
import { loudMenuButtons, unnamedControls } from './unnamed-controls.probe.ts'

export { hasDisplay } from './display.probe.ts'
export { canReadNames, unnamedControls } from './unnamed-controls.probe.ts'

/** Place → the controls without a name there, and the menu buttons whose tip is in the way. Only places that have any. */
export type Unnamed = Record<string, string[]>

function reader(): { found: Unnamed; look: Look } {
  const found: Unnamed = {}
  // The hidden pages are walked each time: a control is told once, at the first place it was seen.
  const told = new Set<string>()
  const look: Look = (place, root) => {
    if (!root) {
      found[place] = ['did not open']
      return
    }
    const list = [...new Set([...unnamedControls(root), ...loudMenuButtons(root)])].filter((path) => !told.has(path))
    for (const path of list) told.add(path)
    if (list.length > 0) found[place] = list
  }
  return { found, look }
}

/** Every page of the window, the start page first. */
export async function unnamedOnPages(): Promise<Unnamed> {
  const { found, look } = reader()
  await seePages(look)
  return found
}

export interface Dialogs {
  /** A dialog that did not open is told as one, too. */
  readonly unnamed: Unnamed
  /** The dialogs that stay in memory once they are closed. */
  readonly kept: string[]
  /** The dialogs that cover the messages of the window and have no place of their own for them. */
  readonly mute: string[]
}

/** Every dialog the window opens over a page. */
export async function lookAtDialogs(): Promise<Dialogs> {
  const { found, look } = reader()
  const mute: string[] = []
  const lookToo: Look = (place, root) => {
    if (root instanceof Adw.Dialog && !(root instanceof Adw.AlertDialog) && !messagesOf(root)) mute.push(place)
    return look(place, root)
  }
  const kept = await seeDialogs(lookToo, undefined, true)
  return { unnamed: found, kept, mute }
}
