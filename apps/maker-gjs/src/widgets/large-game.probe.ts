/** The widget half of `large-game.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { createFlagUpsertOp, type FlagData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'

import { renameFlag } from '../services/flags-edit.ts'
import { listedRowName } from '../services/link-row.ts'
import { openGame, pause, settle, tourOfPages } from './every-page.probe.ts'
import { Walk } from './walk.test-data.ts'

export { hasDisplay } from './display.probe.ts'

function countIn(widget: Gtk.Widget): number {
  let count = 1
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) count += countIn(child)
  return count
}

function named(root: Gtk.Widget, name: string): Gtk.Widget | null {
  if (root.name === name) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = named(child, name)
    if (found) return found
  }
  return null
}

/**
 * The most widgets the window holds on each stage of the way through all its pages, which keep what they made. A stage
 * that is not done after `limitMs` fails and says where it is.
 */
export function widgetsOnTour(limitMs: number) {
  let most = { count: 0, place: '' }
  const { stages, close } = tourOfPages((place, window) => {
    const count = window ? countIn(window) : 0
    if (count > most.count) most = { count, place }
  })
  const counted = stages.map(({ name, go }) => ({
    name,
    async most() {
      most = { count: 0, place: '' }
      const walk = new Walk()
      await walk.within(limitMs, () => go(walk))
      return most
    },
  }))
  return { stages: counted, close }
}

/** The page of what the game remembers, in the window with the example. */
async function openRemembered() {
  const { window, parts, act, close } = await openGame()
  const game = parts._game_view as unknown as {
    readonly _flags_list: Gtk.ListBox
    readonly _split: Adw.NavigationSplitView
    readonly _section_stack: Gtk.Stack
  }
  const scroller = game._section_stack.get_child_by_name('flags') as Gtk.ScrolledWindow
  const row = (id: string) => named(game._flags_list, listedRowName(id)) as Adw.ExpanderRow | null
  const show = async () => {
    act('mode', 'game')
    act('game-section', 'flags')
    await until(() => game._flags_list.get_mapped())
    settle()
  }
  const { _flags_list: list, _split: split } = game
  return { window, act, close, store: parts._projectStore, list, split, scroller, row, show }
}

function countRows(list: Gtk.ListBox): number {
  let count = 0
  while (list.get_row_at_index(count)) count++
  return count
}

/** How many rows the page has before it is opened and after, and how many widgets a row holds closed and open. */
export async function rowsOfRemembered(id: string) {
  const { act, close, store, list, row, show } = await openRemembered()
  act('mode', 'game')
  const before = countRows(list)
  await show()
  const one = row(id) as Adw.ExpanderRow
  const closed = countIn(one)
  one.set_expanded(true)
  const answer = { before, isAllThere: countRows(list) >= (store.data?.flags?.length ?? 1), closed, open: countIn(one) }
  close()
  return answer
}

/** How far somebody scrolled, in px. */
const DOWN = 700

/**
 * One row open and the page scrolled, then away: there one flag gets another name, a friend renames a second, a third
 * is removed and brought back. What the page shows on return.
 */
export async function rememberedAfterEditsElsewhere([opened, mine, theirs, back]: readonly string[]) {
  const { act, close, store, list, scroller, row, show } = await openRemembered()
  await show()
  row(opened)?.set_expanded(true)
  const way = scroller.vadjustment
  await until(() => way.upper - way.page_size >= DOWN)
  way.set_value(DOWN)
  const [at, openRow] = [way.value, row(opened)]
  act('mode', 'world')
  // It fades out, and follows every edit until it is gone.
  await until(() => !list.get_mapped())
  const flag = (id: string) => store.data?.flags?.find((one) => one.id === id) as FlagData
  renameFlag(store, mine, 'Named here')
  const before = flag(theirs)
  store.applyRemoteProjectOp(createFlagUpsertOp({ peerId: 'friend', seq: 1, flag: { ...before, name: 'Named there' } }))
  const [flags, brought] = [store.data?.flags ?? [], flag(back)]
  flags.splice(flags.indexOf(brought), 1)
  store.upsertFlag({ ...brought, name: 'Brought back' })
  await pause(100)
  const isBehind = row(mine)?.title !== 'Named here'
  await show()
  await until(() => row(back)?.title === 'Brought back' && way.value === DOWN)
  const answer = {
    isBehind,
    titles: [mine, theirs, back].map((id) => row(id)?.title),
    isOpen: row(opened)?.expanded,
    isSameRow: row(opened) === openRow,
    scrolled: [at, way.value],
    rows: countRows(list),
  }
  close()
  return answer
}

/** Edits to a closed row, which is opened after them: what stands in it. */
export async function openedAfterEdits(id: string) {
  const { close, store, row, show } = await openRemembered()
  await show()
  renameFlag(store, id, 'Named late')
  await until(() => row(id)?.title === 'Named late')
  const one = row(id) as Adw.ExpanderRow
  const uses = Number(/\d+/.exec(one.subtitle)?.[0] ?? 0)
  one.set_expanded(true)
  const inside: string[] = []
  const walk = (widget: Gtk.Widget) => {
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
      if (child instanceof Gtk.ListBoxRow && child.get_visible()) inside.push((child as Adw.PreferencesRow).title)
      walk(child)
    }
  }
  walk(one)
  close()
  // The head of the row is a row itself.
  return { hasRename: inside.includes('Rename'), places: inside.length - 2, uses }
}

/** The page is asked for while the window is away for a moment, as a breakpoint does: how many rows it has then. */
export async function rowsAfterAwayWindow(): Promise<number> {
  const { window, act, close, list } = await openRemembered()
  window.set_visible(false)
  act('mode', 'game')
  act('game-section', 'flags')
  window.present()
  await until(() => list.get_mapped())
  await until(() => countRows(list) > 0)
  const rows = countRows(list)
  close()
  return rows
}

/** On a phone, where Tab goes once the page stands still: the names of `count` stops. */
export async function tabsOnRemembered(count: number): Promise<string[]> {
  const { window, close, split, scroller, show } = await openRemembered()
  window.set_default_size(360, 640)
  await until(() => split.get_collapsed())
  await show()
  // The page slides in from the right, and as long as it does Tab goes to the one that leaves.
  await until(() => {
    const [ok, at] = scroller.compute_bounds(window)
    return ok && at.get_width() > 0 && at.get_x() <= 0
  })
  const stops: string[] = []
  for (let i = 0; i < count; i++) {
    window.child_focus(Gtk.DirectionType.TAB_FORWARD)
    settle()
    const focus = window.get_focus()
    stops.push((focus as Adw.PreferencesRow | null)?.title ?? focus?.get_tooltip_text() ?? '')
  }
  close()
  return stops
}
