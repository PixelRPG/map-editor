/** The widget half of `text-list.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'

import { landsAt, letGoOver, takeRow } from './row-drag.probe.ts'
import { TextLanguageState } from './text-language.model.ts'
import { TextList } from './text-list.ts'

/** The list a person builds from `lines`, and what one does with the pointer in it. */
export function listOf(...lines: string[]) {
  Adw.init()
  let edits = 0
  const texts = new TextList('Words', {
    language: new TextLanguageState(),
    offersQuestion: () => false,
    askQuestion: () => {},
    sayOtherWords: () => {},
    edited: () => void edits++,
  })
  texts.show(lines)
  const row = (at: number) => {
    const found = texts.list.get_row_at_index(at)
    if (!found) throw new Error(`There is no line ${at}`)
    return found
  }
  return {
    lines: () => texts.lines,
    edits: () => edits,
    take: (at: number) => takeRow(row(at)),
    landsAt: (at: number) => landsAt(row(at)),
    /** Whether the line at `at` took what was let go over it. */
    letGoOver(at: number): boolean {
      const isTaken = letGoOver(row(at))
      const context = GLib.MainContext.default()
      for (let i = 0; i < 100 && context.iteration(false); i++);
      return isTaken
    },
  }
}
