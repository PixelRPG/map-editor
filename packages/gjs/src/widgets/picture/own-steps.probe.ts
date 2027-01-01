/** The widget half of `own-steps.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import type Gio from '@girs/gio-2.0'
import Gtk from '@girs/gtk-4.0'
import { colourAt, type Picture, type PictureInGame, type PixelChange, withChange } from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'

import type { FriendAtPicture, FriendsSource } from './friends-here.ts'
import type { OwnStepsRow } from './own-steps-row.ts'
import { openPage, shortened } from './picture-page.probe.ts'
import type { PaperStart, PicturePage } from './picture-page.ts'
import { StepMenu } from './step-menu.ts'
import type { StepOnPage, StepsOnPage } from './steps-beside.ts'

interface RowInternals {
  readonly _add: Gtk.Button
  readonly _row: {
    readonly _group: Adw.ToggleGroup
    readonly _small: readonly { readonly _marks: readonly string[] }[]
  }
}
interface MenuInternals {
  readonly _stays: Adw.ToggleGroup
  readonly _earlier: Gtk.Button
  readonly _later: Gtk.Button
  readonly _remove: Gtk.Button
}

/** A picture of a game and the steps drawn for it, with one row of steps to take back. */
export function gameOf(start: Picture, count = 0) {
  interface Now {
    readonly picture: Picture
    readonly steps: readonly { readonly id: string; readonly ms: number; readonly change: PixelChange }[]
  }
  let ids = 0
  const stepOf = (ms = 400, change: PixelChange = { cells: [] }) => ({ id: `s${++ids}`, ms, change })
  const first = { id: 'picture', ms: 400, change: { cells: [] } }
  let now: Now = { picture: start, steps: count > 0 ? [first, ...Array.from({ length: count }, () => stepOf())] : [] }
  let done: Now[] = []
  let undone: Now[] = []
  const go = (next: Partial<Now>): boolean => {
    done.push(now)
    undone = []
    now = { ...now, ...next }
    return true
  }
  const turn = (from: Now[], to: Now[]): boolean => {
    const next = from.pop()
    if (!next) return false
    to.push(now)
    now = next
    return true
  }
  const at = (id: string) => now.steps.findIndex((step) => step.id === id)
  const seen = (step: Now['steps'][number]) => withChange(now.picture, step.change)
  const steps: StepsOnPage = {
    list: () => now.steps.map((step): StepOnPage => ({ id: step.id, ms: step.ms, picture: seen(step) })),
    begin: () => go({ steps: [first, stepOf()] }),
    add(behind) {
      const step = stepOf(now.steps[at(behind)].ms, now.steps[at(behind)].change)
      go({ steps: now.steps.toSpliced(at(behind) + 1, 0, step) })
      return step.id
    },
    remove: (id) => go({ steps: now.steps.toSpliced(at(id), 1) }),
    move: (id, by) => go({ steps: now.steps.toSpliced(at(id), 1).toSpliced(at(id) + by, 0, now.steps[at(id)]) }),
    stay: (id, ms) => go({ steps: now.steps.with(at(id), { ...now.steps[at(id)], ms }) }),
    inGame: (id) => ({
      ...turns,
      read: () => (at(id) < 0 ? null : seen(now.steps[at(id)])),
      change: ({ cells }) => {
        const step = now.steps[at(id)]
        return go({ steps: now.steps.with(at(id), { ...step, change: { cells: [...step.change.cells, ...cells] } }) })
      },
    }),
  }
  const turns = {
    undo: () => turn(done, undone),
    redo: () => turn(undone, done),
    get canUndo() {
      return done.length > 0
    },
    get canRedo() {
      return undone.length > 0
    },
  }
  const inGame: PictureInGame = {
    ...turns,
    read: () => now.picture,
    change: (change) => go({ picture: withChange(now.picture, change) }),
  }
  return {
    steps,
    inGame,
    /** What is in the first pixel of the picture and of each step, and how long each stays. */
    corners: () => steps.list().map(({ picture }) => colourAt(picture, 0, 0)),
    stays: () => steps.list().map(({ ms }) => ms),
    ids: () => steps.list().map(({ id }) => id),
  }
}

/** Friends who say what the test tells them to. */
export function friendsOf() {
  let tell: (friends: readonly FriendAtPicture[]) => void = () => {}
  const said: (string | null)[] = []
  const source: FriendsSource = {
    come(changed) {
      tell = changed
      return () => {}
    },
    tell: (_at, step) => void (said.at(-1) !== step && said.push(step)),
    draw() {},
    lift() {},
  }
  const mia = { id: 'mia', name: 'Mia', colour: '#3a6fb0', at: 0, place: { row: 3, column: 3 }, isResting: false }
  return {
    source,
    /** Where we said we are, one after the other. */
    said: () => said,
    /** Their hand is at the first pixel of this step. */
    draws: (step: string | null, colour: string) => tell([{ ...mia, step, drawing: [[0, 0, colour]] }]),
  }
}

/** The page with such a picture, and hands for the row of its steps. */
export function openSteps(
  game: ReturnType<typeof gameOf>,
  rest: Partial<PaperStart> = {},
  ...more: DropTwo<Parameters<typeof openPage>>
) {
  const start = game.inGame.read() as Picture
  const open = openPage(16, [{ start, inGame: game.inGame, steps: game.steps, ...rest }], ...more)
  return { ...open, ...handsOf(open.page) }
}
type DropTwo<T extends unknown[]> = T extends [_a?: unknown, _b?: unknown, ...rest: infer R] ? R : never

/** Goes to each step, asks for one more and opens the menu of it. */
export async function lookAtSteps(page: PicturePage): Promise<void> {
  const hands = handsOf(page)
  for (const at of [1, 2, 0, 1]) hands.goTo(at)
  hands.add()
  await hands.tap(2)
  await until(() => hands.menu() !== null)
  hands.menu()?.earlier()
  hands.menu()?.close()
  await until(() => hands.menu() === null)
}

export function handsOf(page: PicturePage) {
  const row = (page as unknown as { _own_steps: OwnStepsRow })._own_steps
  const { _add: add, _row: inside } = row as unknown as RowInternals
  const group = inside._group
  const menu = () => {
    for (let child = row.get_first_child(); child; child = child.get_next_sibling()) {
      if (child instanceof StepMenu && child.get_visible()) return child
    }
    return null
  }
  return {
    /** What the row says, the one on the page in brackets; `null` while it is not there. */
    names: () =>
      row.get_visible()
        ? Array.from({ length: group.get_n_toggles() }, (_, at) => {
            const name = group.get_toggle(at)?.get_tooltip()
            return at === group.get_active() ? `[${name}]` : name
          })
        : null,
    goTo: (at: number) => group.set_active(at),
    canAdd: () => add.get_visible(),
    add: () => add.emit('clicked'),
    dots: () => inside._small.map(({ _marks }) => _marks.length),
    /** A tap on one of them, as the group hears of it. */
    async tap(at: number) {
      const button = group.get_toggle(at)?.get_child()?.get_parent() as Gtk.Widget
      await until(() => button.get_width() > 0)
      const [, area] = button.compute_bounds(group)
      const controllers = group.observe_controllers()
      const all = Array.from({ length: controllers.get_n_items() }, (_, i) => controllers.get_item(i))
      const press = all.find((one) => one instanceof Gtk.GestureClick && one.get_button() === 0) as Gtk.GestureClick
      press.emit('pressed', 1, area.get_x() + area.get_width() / 2, area.get_y() + area.get_height() / 2)
      press.emit('released', 1, 0, 0)
    },
    /** A key on one of them that has the focus; answers whether the row took it for itself. */
    key(at: number, name: string) {
      group.get_toggle(at)?.get_child()?.get_parent()?.grab_focus()
      const controllers = group.observe_controllers()
      const all = Array.from({ length: controllers.get_n_items() }, (_, i) => controllers.get_item(i))
      const keys = all.filter((one) => one instanceof Gtk.EventControllerKey) as Gtk.EventControllerKey[]
      return keys.some((one) => one.emit('key-pressed', Gdk.keyval_from_name(name), 0, 0))
    },
    /** What the menu of a step says, `null` while it is closed. */
    menu() {
      const open = menu()
      if (!open) return null
      const { _stays, _earlier, _later, _remove } = open as unknown as MenuInternals
      const at = open.get_pointing_to()[1] as Gdk.Rectangle
      return {
        stays: _stays.get_active_name(),
        can: [_earlier, _later, _remove].map((one) => one.get_visible() && one.get_sensitive()),
        pointsAt: at.x,
        shortened: () => shortened(open),
        width: () => open.get_width(),
        isThere: () => open.get_mapped() && _stays.get_width() > 0,
        stay: (name: string) => _stays.set_active_name(name),
        earlier: () => _earlier.emit('clicked'),
        later: () => _later.emit('clicked'),
        remove: () => _remove.emit('clicked'),
        close: () => open.popdown(),
      }
    },
    hasProposal: () => (page as unknown as { _proposal_card: Gtk.Widget })._proposal_card.get_mapped(),
    canStartOver: () => (page as unknown as { _actions: Gio.SimpleActionGroup })._actions.get_action_enabled('clear'),
  }
}
