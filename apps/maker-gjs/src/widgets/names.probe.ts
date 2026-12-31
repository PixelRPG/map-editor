/** The widget half of `names.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import { stillAlive } from '@pixelrpg/gjs/live-count'

import { messagesOf } from './dialog-messages.ts'
import { type Look, type Tour, tourOfDialogs, tourOfPages } from './every-page.probe.ts'
import { loudMenuButtons, unnamedControls } from './unnamed-controls.probe.ts'
import { Walk } from './walk.test-data.ts'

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

/** Every page of the window. A stage that is not done after `limitMs` fails and says where it is. */
export function namesOnPages(limitMs: number) {
  const { found, look } = reader()
  const { stages, close } = tourOfPages(look)
  return { stages: stages.map((stage) => ({ name: stage.name, look: () => foundOn(stage, found, limitMs) })), close }
}

/** What a stage added to `found`. */
async function foundOn({ go }: Tour['stages'][number], found: Unnamed, limitMs: number): Promise<Unnamed> {
  const before = new Set(Object.keys(found))
  const walk = new Walk()
  await walk.within(limitMs, () => go(walk))
  return Object.fromEntries(Object.entries(found).filter(([place]) => !before.has(place)))
}

/** Every dialog the window opens over a page. One that did not open is told as one without names, too. */
export function namesInDialogs(limitMs: number) {
  const { found, look } = reader()
  let mute: string[] = []
  const closed = new Map<string, WeakRef<object>>()
  const lookToo: Look = (place, root) => {
    if (root instanceof Adw.Dialog && !(root instanceof Adw.AlertDialog) && !messagesOf(root)) mute.push(place)
    return look(place, root)
  }
  const { stages, close } = tourOfDialogs(lookToo, undefined, closed)
  return {
    stages: stages.map((stage) => ({
      name: stage.name,
      /** `mute`: the dialogs that cover the messages of the window and have no place of their own for them. */
      async look(): Promise<{ unnamed: Unnamed; mute: string[] }> {
        mute = []
        return { unnamed: await foundOn(stage, found, limitMs), mute }
      },
    })),
    /** The dialogs that stay in memory once they are closed, of how many. */
    async kept(): Promise<{ kept: string[]; of: number }> {
      const of = closed.size
      // One for as long as the window is there.
      closed.delete('together')
      return { kept: await stillAlive(closed), of }
    },
    close,
  }
}
