/** The widget half of `picture-page.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'
import {
  type Area,
  colourAt,
  type Picture,
  type PictureInGame,
  type PixelChange,
  ProposalState,
  rampsOf,
  withChange,
  RAMP_LENGTH,
} from '@pixelrpg/drawing'
import { until } from '@pixelrpg/engine/until'

import packageStyle from '../../index.css'
import { pixelsOf, textureOf } from '../cast/drawing-picture.ts'
import type { GameAround } from './in-game-view.ts'
import { ColourRows } from './colour-rows.ts'
import { MovingCard } from './moving-card.ts'
import { MovementChoice } from './movement-choice.ts'
import type { MovesButton } from './moves-button.ts'
import type { ChosenMovement, Moment, MovesInGame } from './picture-moves.ts'
import { type PaperStart, PicturePage } from './picture-page.ts'
import type { PicturePart } from './picture-part.ts'
import type { CoachStore } from '../common/coach-marks.ts'
import type { EarlierSource, EarlierVersion } from './earlier-beside.ts'
import type { FriendsSource } from './friends-here.ts'
import type { PageProposal, ProposalAnswered, ProposalSource } from './proposal-beside.ts'

export const RAMPS = rampsOf(new Map())
export const SIZE = 5

interface CanvasInternals {
  _onKey(key: number, held: Gdk.ModifierType): boolean
  _setEven(isEven: boolean): void
  _onFingers(count: number): void
  _begin(place: { row: number; column: number }): void
  _isDown: boolean
  readonly _frame: Area | null
  _touch(x: number, y: number): void
  _slide(x: number, y: number): void
  _end(): void
  readonly _view: { zoom: number; x: number; y: number }
  readonly _lens: { isShown: boolean }
  readonly _below: Gdk.Texture | null
  readonly _picture: Picture
}
interface ViewInternals extends Gtk.Widget {
  _moment: { part: PicturePart; isMirrored: boolean } | null
  _sign: string | null
}
interface PageInternals {
  _onKey(key: number, held: Gdk.ModifierType): boolean
  _colours: { readonly colour: string }
  _tool: string
  _shape: string
  _shapes_button: Gtk.ToggleButton
  _shapeChoice: Gtk.Popover
  _hint: Gtk.Label
  _part_buttons: Gtk.Widget
  _mirror_button: Gtk.ToggleButton
  _walk_button: Gtk.Button
  _moves_button: MovesButton
  _in_game: ViewInternals
  _proposal_card: Gtk.Widget & { _picture_button: Gtk.ToggleButton; _take_button: Gtk.Button; _scope: Gtk.Label }
  _earlier_button: Gtk.ToggleButton
  _earlier_row: Gtk.Widget & { _cards: Gtk.Box; _take_button: Gtk.Button; _onKey(name: string): boolean }
  _dock: Gtk.Widget
  _picture_row: Gtk.Widget & Record<'_sides' | '_steps', Gtk.Widget & { _group: Adw.ToggleGroup }>
}

/** A picture of one colour. */
export function plain(size: number, red: number): Picture {
  const data = new Uint8Array(size * size * 4)
  for (let at = 0; at < data.length; at += 4) data.set([red, 90, 90, 255], at)
  return { data, width: size, height: size }
}

/** A picture that is in a game already, and how many pixels each stroke changed there. */
export function inGame(size: number) {
  let now: Picture = { data: new Uint8Array(size * size * 4), width: size, height: size }
  const strokes: number[] = []
  const game: PictureInGame = {
    read: () => now,
    change: (change) => {
      now = withChange(now, change)
      strokes.push(change.cells.length)
      return true
    },
    undo: () => false,
    redo: () => false,
    canUndo: false,
    canRedo: false,
  }
  return { paper: { start: now, inGame: game } satisfies PaperStart, pixels: () => strokes }
}

/** A picture that can move, and what was chosen for it. */
export function movesOf(own: readonly Moment[] = [], pond?: readonly (Picture | null)[], standing = 0, isOwn = false) {
  const chosen: ChosenMovement[] = [{ way: own.length > 0 ? 'own' : 'still', speed: 'usual' }]
  const scopes: boolean[] = []
  const moves: MovesInGame = {
    read: () => chosen[chosen.length - 1],
    choose: (movement) => void chosen.push(movement),
    own: () => own,
    ground: pond && {
      name: 'Pond',
      isOwn,
      isWhole: () => scopes.at(-1) ?? true,
      setWhole: (isWhole) => void scopes.push(isWhole),
      sample: () => pond,
      standing: () => standing,
    },
  }
  return { moves, scopes, chosen: () => chosen.slice(1).map(({ way, speed }) => `${way} ${speed}`) }
}

/** What the assistant would change, and what it hears of that. `again` proposes something else. */
export function proposalOf(
  change: PixelChange | readonly PixelChange[],
  why = 'A red roof',
  takeAll?: ProposalSource['takeAll'],
) {
  const changes = 'cells' in change ? [change] : change
  let there: PageProposal | null = { id: '1', why, changes, answer: { state: ProposalState.Open } }
  let changed = () => {}
  const said: ProposalAnswered[] = []
  const source: ProposalSource = {
    read: () => there,
    takeAll,
    answer: (_id, answer) => void said.push(answer),
    follow(tell) {
      changed = tell
      return () => (changed = () => {})
    },
  }
  return {
    source,
    states: () => said.map(({ state }) => state),
    wish: () => said.at(-1)?.wish,
    again(next: PageProposal | null) {
      there = next
      changed()
    },
  }
}

/** One picture for each name as it used to be; `take` answers how the pictures were before it. */
export function earlierOf(versions: readonly EarlierVersion[], take: EarlierSource['take'] = () => null) {
  let isThere = true
  let reads = 0
  return {
    source: { isThere: () => isThere, read: () => (reads++, versions), take } satisfies EarlierSource,
    hide: () => (isThere = false),
    come: () => (isThere = true),
    reads: () => reads,
  }
}

const cardsOf = (box: Gtk.Box): Gtk.ToggleButton[] => {
  const cards: Gtk.ToggleButton[] = []
  for (let child = box.get_first_child(); child; child = child.get_next_sibling()) cards.push(child as Gtk.ToggleButton)
  return cards
}
/** The name of a card, which is the label below its picture. */
const nameOf = (card: Gtk.ToggleButton) => (card.get_child()?.get_last_child() as Gtk.Label).get_label()

/** Opens the choice how the picture moves, and closes it again. */
export async function lookAtMoves(page: PicturePage): Promise<void> {
  const { _moves_button: button } = page as unknown as PageInternals
  button.emit('clicked')
  const choice = button.hasWords ? childOf(button, MovementChoice) : childOf(topDialogOf(page), MovementChoice)
  await until(() => !!choice?.get_mapped())
  const popover = choice?.get_ancestor(Gtk.Popover.$gtype) as Gtk.Popover | null
  if (popover) popover.popdown()
  else topDialogOf(page).force_close()
  await until(() => !choice?.get_mapped())
}

const topDialogOf = (page: Gtk.Widget) => (page.get_root() as Adw.Window).get_visible_dialog() as Adw.Dialog

/** Opens the earlier versions of this page and lays each of them on the paper, one after the other, so many times. */
export function layEarlier(page: PicturePage, times: number): void {
  const inside = page as unknown as PageInternals
  inside._earlier_button.set_active(true)
  for (let time = 0; time < times; time++) for (const card of cardsOf(inside._earlier_row._cards)) card.emit('clicked')
}

/** A figure to dress, from three sides. */
export const SIDES: readonly PaperStart[] = ['Front', 'Side', 'Back'].map((name, at) => ({
  name,
  below: plain(16, 40 * at),
}))

/** What a button says, or its tooltip where it has only a sign. */
const wordsOf = (button: Gtk.Button) => button.get_label() ?? (button.get_icon_name() && button.get_tooltip_text())

/** A picture without a free pixel would be a ground. */
const withCorner = (picture: Picture) => withChange(picture, { cells: [[15, 15, null]] })

/** A figure from its sides, each standing and in two steps. */
export const figureOf = (...sides: string[]): PaperStart[] =>
  sides.flatMap((name, side) =>
    ['Stand', 'Step 1', 'Step 2'].map((step, at) => ({
      name,
      step,
      start: withCorner(plain(16, 30 * side + 10 * at)),
    })),
  )

/** One paper for each size of a new picture. */
export const SIZES: readonly PaperStart[] = [
  { columns: 1, rows: 1 },
  { columns: 2, rows: 1 },
  { columns: 1, rows: 2 },
  { columns: 2, rows: 2 },
].map((tiles) => ({ name: `${tiles.columns} × ${tiles.rows}`, tiles }))

/** The page with a small square picture, or several, in a window, and hands for it. */
export function openPage(
  size = SIZE,
  papers: readonly PaperStart[] = [{}],
  [width, height] = [360, 640],
  hero: GameAround['hero'] = null,
  isMoving = true,
  proposal?: ProposalSource,
  earlier?: EarlierSource,
  friends?: FriendsSource,
  tips?: CoachStore,
) {
  Adw.init()
  const settings = Gtk.Settings.get_default()
  const wasMoving = settings?.gtkEnableAnimations ?? true
  settings?.set_property('gtk-enable-animations', isMoving)
  const page = new PicturePage({
    size: { width: size, height: size },
    papers,
    ramps: RAMPS,
    around: { tile: { width: 16, height: 16 }, ground: null, hero },
    proposal,
    earlier,
    friends,
    tips,
  })
  const window = new Adw.Window({ content: page, defaultWidth: width, defaultHeight: height })
  window.present()
  page.canvas.grab_focus()
  const inside = page as unknown as PageInternals
  const canvas = page.canvas as unknown as CanvasInternals
  let drawn = 0
  page.connect('drawn', () => drawn++)
  const middleOf = (row: number, column: number): [number, number] => {
    const { zoom, x, y } = canvas._view
    return [x + (column + 0.5) * zoom, y + (row + 0.5) * zoom]
  }
  const letters = new Map<string, string>()
  return {
    page,
    /** The picture, `a` for the first colour that was used, `b` for the next. */
    seen: () =>
      Array.from({ length: size }, (_, y) =>
        Array.from({ length: size }, (_x, x) => {
          const colour = colourAt(page.picture, x, y)
          if (!colour) return '.'
          if (!letters.has(colour)) letters.set(colour, 'abcdef'[letters.size])
          return letters.get(colour)
        }).join(''),
      ),
    /** Keys by their names; `Shift+` and `Ctrl+` before one. As GTK does it, the canvas is asked first. */
    keys(...names: string[]) {
      for (const name of names) {
        const parts = name.split('+')
        const key = Gdk.keyval_from_name(parts.at(-1) ?? '')
        let held = 0
        if (parts.includes('Shift')) held |= Gdk.ModifierType.SHIFT_MASK
        if (parts.includes('Ctrl')) held |= Gdk.ModifierType.CONTROL_MASK
        if (!canvas._onKey(key, held)) inside._onKey(key, held)
      }
    },
    /** Whether the canvas takes this key for itself, so that nothing around it hears of it. */
    takesKey: (name: string) => {
      const key = Gdk.keyval_from_name(name)
      return canvas._onKey(key, 0) || inside._onKey(key, 0)
    },
    /** The buttons beside the frame, once the page has laid them out. */
    partButtons: async () => {
      const box = inside._part_buttons
      await until(() => box.get_visible() && box.get_width() > 0)
      await nextFrames(page)
      const areaOf = (widget: Gtk.Widget) => {
        const [, area] = widget.compute_bounds(page.canvas)
        return { x: area.get_x(), y: area.get_y(), width: area.get_width(), height: area.get_height() }
      }
      const { zoom, x, y } = canvas._view
      const frame = canvas._frame ?? { row: 0, column: 0, width: 0, height: 0 }
      const part = { x: x + frame.column * zoom, y: y + frame.row * zoom, right: 0, bottom: 0 }
      part.right = part.x + frame.width * zoom
      part.bottom = part.y + frame.height * zoom
      const buttons = pressable(box)
      return {
        names: buttons.map((button) => button.get_tooltip_text()),
        areGood: buttons.map(areaOf).every((one) => {
          const [right, bottom] = [one.x + one.width, one.y + one.height]
          const isInside = one.x >= 0 && one.y >= 0
          const isInCanvas = isInside && right <= page.canvas.get_width() && bottom <= page.canvas.get_height()
          const isBeside = one.x >= part.right || right <= part.x || one.y >= part.bottom || bottom <= part.y
          return isInCanvas && isBeside && one.width >= 44 && one.height >= 44
        }),
        /** What a finger meets on a button, and in the middle of the part. */
        meets: () => {
          const { x, y, width, height } = areaOf(buttons[0])
          const at = (left: number, top: number) => page.canvas.get_parent()?.pick(left, top, Gtk.PickFlags.DEFAULT)
          const onButton = at(x + width / 2, y + height / 2)
          return [
            onButton === buttons[0] || onButton?.is_ancestor(buttons[0]),
            at((part.x + part.right) / 2, (part.y + part.bottom) / 2) === page.canvas,
          ]
        },
        press: (at: number) => buttons[at].activate_action(buttons[at].get_action_name() ?? '', null),
      }
    },
    /** The buttons of the proposal one can see, by their words, and whether each can be pressed. */
    proposal: () =>
      Object.fromEntries(
        pressable(inside._proposal_card)
          .filter((one) => one.get_mapped() && wordsOf(one))
          .map((one) => [wordsOf(one), one.get_sensitive()]),
      ),
    pressProposal: (words: string) =>
      pressable(inside._proposal_card)
        .find((one) => wordsOf(one) === words)
        ?.emit('clicked'),
    /** What else the proposal says it changes. */
    scope: () => (inside._proposal_card._scope.get_mapped() ? inside._proposal_card._scope.get_label() : null),
    compare: (isShown: boolean) => inside._proposal_card._picture_button.set_active(isShown),
    /** The button that leads to the earlier versions, if it is there. */
    clock: () => (inside._earlier_button.get_mapped() ? inside._earlier_button : null),
    /** What stands below each of the earlier versions, `null` while they are not there. */
    earlier: () =>
      inside._earlier_row.get_visible()
        ? cardsOf(inside._earlier_row._cards).map((card) => (card.get_active() ? `[${nameOf(card)}]` : nameOf(card)))
        : null,
    lay: (at: number) => cardsOf(inside._earlier_row._cards)[at].emit('clicked'),
    /** The button that takes one of them: what it says, and whether it can be pressed. */
    takeEarlier: () => {
      const { _take_button: button } = inside._earlier_row
      return [button.get_label(), button.get_sensitive()]
    },
    pressTakeEarlier: () => inside._earlier_row._take_button.emit('clicked'),
    /** A key in the row of them, and whether the focus is in there after it. */
    keyInRow: (name: string) => {
      inside._earlier_row._onKey(name)
      return window.get_focus()?.is_ancestor(inside._earlier_row._cards) ?? false
    },
    hasTools: () => inside._dock.get_mapped(),
    /** The colour of this pixel on the paper, whosever picture lies there. */
    onPaper: (row: number, column: number) => colourAt(canvas._picture, column, row),
    /** The one line that is asked for, with an answer. */
    async write(words: string) {
      await until(() => window.get_visible_dialog() instanceof Adw.AlertDialog)
      const dialog = window.get_visible_dialog() as Adw.AlertDialog
      ;(dialog.get_extra_child() as Gtk.Entry).set_text(words)
      dialog.emit('response', 'create')
      dialog.force_close()
      await until(() => !window.get_visible_dialog())
      return dialog.get_body()
    },
    hasPartButtons: () => inside._part_buttons.get_visible(),
    pressMirror: () => inside._mirror_button.emit('clicked'),
    mirror: () => [inside._mirror_button.get_active(), inside._mirror_button.get_tooltip_text()],
    /** Whether Tab leads from the canvas to the buttons of the frame. */
    tabsToPart: () => {
      page.canvas.grab_focus()
      const isIn = () => window.get_focus()?.is_ancestor(inside._part_buttons) ?? false
      if (!inside._onKey(Gdk.KEY_Tab, 0) || !isIn()) return false
      // Over both of them, and out again.
      page.child_focus(Gtk.DirectionType.TAB_FORWARD)
      const isAtSecond = isIn()
      page.child_focus(Gtk.DirectionType.TAB_FORWARD)
      return isAtSecond && !isIn() && !page.canvas.is_focus()
    },
    /** The frame of the part in the hand: row, column, width, height. */
    frame: () => {
      const { _frame: frame } = canvas
      return frame && [frame.row, frame.column, frame.width, frame.height]
    },
    fingerDown: (row: number, column: number) => {
      canvas._onFingers(1)
      canvas._begin({ row, column })
    },
    secondFinger: () => canvas._onFingers(2),
    isDrawing: () => canvas._isDown,
    /** One finger, as the canvas hears of it: a place is a row and a column. */
    finger: {
      down: (row: number, column: number) => {
        canvas._onFingers(1)
        canvas._touch(...middleOf(row, column))
      },
      slideTo: (row: number, column: number) => canvas._slide(...middleOf(row, column)),
      up: () => {
        canvas._end()
        canvas._onFingers(0)
      },
    },
    /** The same with parts of a pixel, and by the mouse: it goes this way and is still down at the end. */
    drag: (way: ReadonlyArray<readonly [row: number, column: number]>, isFinger = false) => {
      if (isFinger) canvas._onFingers(1)
      canvas._touch(...middleOf(...way[0]))
      for (const [row, column] of way.slice(1)) canvas._slide(...middleOf(row, column))
    },
    /** The app is busy for so long, and hears only then that the hand went on. */
    stallThenSlide: (ms: number, row: number, column: number) => {
      const end = Date.now() + ms
      while (Date.now() < end);
      GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        canvas._slide(...middleOf(row, column))
        return GLib.SOURCE_REMOVE
      })
    },
    /** It goes on from there, in pixels of the screen. */
    slideFrom: ([row, column]: readonly [number, number], dx: number, dy: number) => {
      const [x, y] = middleOf(row, column)
      canvas._slide(x + dx, y + dy)
    },
    shift: (isHeld: boolean) => canvas._setEven(isHeld),
    /** The shapes to choose from, by their button in the row of tools. */
    openShapes: async () => {
      inside._shapes_button.emit('clicked')
      await until(() => inside._shapeChoice.get_mapped())
      const buttons = pressable(inside._shapeChoice)
      return {
        names: buttons.map((button) => button.get_tooltip_text()),
        isInWindow: () => {
          const popup = inside._shapeChoice.get_surface() as Gdk.Surface & Gdk.Popup
          const [left] = window.get_surface_transform()
          const at = popup.get_position_x() - left
          // Around the popover is its shadow.
          const [rim] = inside._shapeChoice.get_surface_transform()
          return at + rim >= 0 && at + popup.get_width() - rim <= window.get_width()
        },
        take: async (at: number) => {
          buttons[at].emit('clicked')
          await until(() => !inside._shapeChoice.get_visible())
        },
      }
    },
    shape: () => inside._shape,
    hasFocus: () => page.canvas.is_focus(),
    /** On a screen without a keyboard no widget ever has the focus, so it is only said here. */
    leaveCanvas: () => page.canvas.notify('has-focus'),
    finish: () => page.finish(),
    putAway: () => window.set_content(null),
    hasLens: () => canvas._lens.isShown,
    isReady: () => until(() => page.canvas.zoom > 1),
    zoomIn: () => {
      while (page.canvas.zoom < 64) page.canvas.zoomBy(1)
    },
    pickAt: (row: number, column: number) => page.canvas.emit('colour-picked', column, row),
    colour: () => inside._colours.colour,
    /** The row of colours on a phone, and the first one of all of them: what each is called, the one in hand with a star. */
    colours: () => {
      const all = coloursIn(page._all_colours)
      return { near: coloursIn(page._near_colours), all: all.slice(0, RAMP_LENGTH), rows: all.length / RAMP_LENGTH }
    },
    /** All colours, from the button behind that row. */
    openColours: () => {
      page._all_colours_button.emit('clicked')
      const dialog = window.get_visible_dialog() as Adw.Dialog
      const rows = childOf(dialog, ColourRows) as ColourRows
      const buttons = pressable(rows)
      return {
        marked: () => coloursIn(rows).filter((name) => name.endsWith('*')),
        count: buttons.length,
        take: (at: number) => buttons[at].emit('clicked'),
        askOwn: () =>
          pressable(dialog)
            .find((one) => one.label === 'Colour of your own…')
            ?.emit('clicked'),
        isGone: async () => {
          await until(() => window.get_visible_dialog() === null)
          return window.get_visible_dialog() === null
        },
      }
    },
    askOwnColour: () => page.activate_action('picture.own-colour', null),
    tool: () => inside._tool,
    at: () => page.at,
    startOver: () => page.activate_action('picture.clear', null),
    /** What changed, each as the number of its pixels one sees. */
    changed: () =>
      page.changedPictures.map((one) => one?.data.filter((value, at) => at % 4 === 3 && value).length ?? null),
    hasRow: () => inside._picture_row.get_visible(),
    hasHint: () => inside._hint.get_visible(),
    hint: () => (inside._hint.get_visible() ? inside._hint.label : null),
    /** The buttons for the pictures: which one is marked in each group, and what the second group is called. */
    rows: () => {
      const { _sides: sides, _steps: steps } = inside._picture_row
      const names = Array.from(
        { length: steps._group.get_n_toggles() },
        (_, at) => steps._group.get_toggle(at)?.tooltip,
      )
      return { side: sides._group.active, step: steps._group.active, steps: steps.get_visible() ? names : null }
    },
    press: (group: 'side' | 'step', at: number) => {
      const { _sides, _steps } = inside._picture_row
      ;(group === 'side' ? _sides : _steps)._group.set_active(at)
    },
    /** The colour that lies faintly below the first pixel of the canvas. */
    below: () => canvas._below && colourAt(pixelsOf(canvas._below), 0, 0),
    drawn: () => drawn,
    /** The view of the game: which picture of the walk is there, by the red of its first pixel. */
    walk: () => {
      const { _moment: moment, _sign: sign } = inside._in_game
      const red = moment && pixelsOf(moment.part.texture).data[0]
      const button = inside._walk_button
      const name = button.get_visible() ? button.get_tooltip_text() : null
      return { red, isMirrored: moment?.isMirrored ?? null, sign, name }
    },
    /** Somebody else did something to the picture. */
    friendDid: () => page.readAgain(),
    /** The button that lets the picture move. */
    movesButton: () => {
      const button = inside._moves_button
      return { isThere: button.get_mapped(), says: button.hasWords ? textsIn(button)[0] : null }
    },
    /** What opens from that button. */
    openMoves: async () => {
      inside._moves_button.emit('clicked')
      const dialog = window.get_visible_dialog()
      const choice = childOf(dialog ?? inside._moves_button, MovementChoice) as MovementChoice
      await until(() => choice.get_mapped() && choice.get_width() > 0)
      const cards = (pressable(choice) as Gtk.ToggleButton[]).filter((one) => one.has_css_class('movement-card'))
      const speeds = childOf(choice, Adw.ToggleGroup) as Adw.ToggleGroup
      const words = (card: Gtk.Widget) => textsIn(card)[0]
      return {
        isSheet: dialog !== null,
        cards: cards.map(words),
        marked: () => cards.filter((card) => card.get_active()).map(words),
        hasFocus: () => cards.find((card) => card.is_focus()) && true,
        isSpeedOpen: () => speeds.get_sensitive(),
        tap: (word: string) => cards.find((card) => words(card) === word)?.set_active(true),
        goAt: (speed: string) => speeds.set_active_name(speed),
        /** Title and words of the line about the whole ground, and whether it is on and can be switched. */
        ground: () => {
          const row = childOf(choice, Adw.SwitchRow) as Adw.SwitchRow | null
          return row && [row.get_title(), row.get_subtitle(), row.get_active(), row.get_sensitive()]
        },
        tapGround: () => {
          const row = childOf(choice, Adw.SwitchRow) as Adw.SwitchRow
          row.set_active(!row.get_active())
        },
        /** The picture on this card now. */
        shows: (word: string) => {
          const card = cards.find((one) => words(one) === word)
          return card && (childOf(card, MovingCard) as MovingCard).picture
        },
        /** The words one cannot read to their end, and what reaches over an edge of the window to the side. */
        cutOff: () => {
          const isOut = (one: Gtk.Widget) => {
            const { x, right } = edgesOf(one.compute_bounds(window)[1])
            return x < 0 || right > window.get_width()
          }
          const out = labelsIn(choice).filter(isOut)
          return [...shortened(choice), ...out.map((one) => one.get_label())]
        },
        /** Whether the speeds stand in one line, not below each other. */
        areSpeedsBeside: () => speeds.get_orientation() === Gtk.Orientation.HORIZONTAL,
        /** How many of the cards stand beside each other. */
        perLine: () => {
          const top = (card: Gtk.Widget) => edgesOf(card.compute_bounds(window)[1]).y
          return cards.filter((card) => top(card) === top(cards[0])).length
        },
        drawSteps: () =>
          pressable(choice)
            .find((one) => textsIn(one)[0] === 'Draw the steps')
            ?.emit('clicked'),
        canDrawSteps: () => pressable(choice).some((one) => textsIn(one)[0] === 'Draw the steps'),
        outOfSight: () => {
          const area = (widget: Gtk.Widget) => widget.compute_bounds(window)[1]
          return [...cards, speeds].filter((one) => {
            const { x, y, right, bottom } = edgesOf(area(one))
            return x < 0 || y < 0 || right > window.get_width() || bottom > window.get_height()
          }).length
        },
      }
    },
    tapWalk: () => inside._walk_button.emit('clicked'),
    pointAtWalk: (isAt: boolean) => {
      if (isAt) inside._walk_button.set_state_flags(Gtk.StateFlags.PRELIGHT, false)
      else inside._walk_button.unset_state_flags(Gtk.StateFlags.PRELIGHT)
    },
    /** From where to where something of each of these reds is in the view of the game, once it is drawn. */
    columns: async <T extends Readonly<Record<string, number>>>(colours: T) => {
      const view = inside._in_game
      await until(() => view.get_width() > 0)
      await nextFrames(page)
      const picture = pictureOfWidget(view)
      const names = Object.keys(colours)
      const at = Object.fromEntries(names.map((name) => [name, columnsOf(picture, colours[name])]))
      return { ...at, width: picture.width } as { [name in keyof T]: [number, number] } & { width: number }
    },
    close: () => {
      window.destroy()
      settings?.set_property('gtk-enable-animations', wasMoving)
    },
  }
}

function pictureOfWidget(widget: Gtk.Widget): Picture {
  const [width, height] = [widget.get_width(), widget.get_height()]
  const snapshot = new Gtk.Snapshot()
  new Gtk.WidgetPaintable({ widget }).snapshot(snapshot, width, height)
  const node = snapshot.to_node()
  const renderer = widget.get_native()?.get_renderer()
  if (!node || !renderer) throw new Error('nothing to see')
  return pixelsOf(renderer.render_texture(node, new Graphene.Rect().init(0, 0, width, height)))
}

/** The first and the last column with a pixel of this red. */
function columnsOf({ data, width, height, stride = width * 4 }: Picture, red: number): [number, number] {
  const found: number[] = []
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) if (data[y * stride + x * 4] === red) found.push(x)
  }
  return [found[0] ?? -1, found[found.length - 1] ?? -1]
}

/** Somebody of one colour. */
export const heroOf = (red: number): GameAround['hero'] => ({
  texture: textureOf(plain(16, red)),
  area: { x: 0, y: 0, width: 16, height: 16 },
  height: 16,
})

function edgesOf(area: Graphene.Rect) {
  const [x, y] = [area.get_x(), area.get_y()]
  return { x, y, right: x + area.get_width(), bottom: y + area.get_height() }
}

/** The first widget of this class below `root`. */
function childOf(root: Gtk.Widget, kind: abstract new (...args: never[]) => Gtk.Widget): Gtk.Widget | null {
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = child instanceof kind ? child : childOf(child, kind)
    if (found) return found
  }
  return null
}

/** The words one can read in it. */
const textsIn = (root: Gtk.Widget): string[] => labelsIn(root).map((label) => label.get_label())

export function labelsIn(root: Gtk.Widget): Gtk.Label[] {
  const found: Gtk.Label[] = []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    if (child instanceof Gtk.Label) found.push(child)
    else found.push(...labelsIn(child))
  }
  return found
}

/** The words that end in an ellipsis. */
export const shortened = (root: Gtk.Widget): string[] =>
  labelsIn(root)
    .filter((one) => one.get_layout().is_ellipsized())
    .map((one) => one.get_label())

/** Letters so many times as large as usual, until the answer is called. */
export function wearLetters(times: number): () => void {
  Adw.init()
  const settings = Gtk.Settings.get_default()
  const usual = settings?.gtkXftDpi ?? -1
  settings?.set_property('gtk-xft-dpi', Math.round(96 * 1024 * times))
  return () => settings?.set_property('gtk-xft-dpi', usual)
}

const coloursIn = (rows: ColourRows) =>
  pressable(rows).map((one) => `${one.get_tooltip_text()}${one.has_css_class('chosen') ? ' *' : ''}`)

/** The dialog of GTK for any colour answers this one while `run` goes, `null` as if somebody closed it. What it began with. */
export async function withChooser(answer: string | null, run: () => Promise<unknown>): Promise<string[]> {
  const chooser = Gtk.ColorDialog.prototype
  const { choose_rgba, choose_rgba_finish } = chooser
  const began: string[] = []
  chooser.choose_rgba = ((
    _parent: unknown,
    start: Gdk.RGBA,
    _stop: unknown,
    done: (source: null, result: null) => void,
  ) => {
    began.push(start.to_string())
    done(null, null)
  }) as typeof choose_rgba
  chooser.choose_rgba_finish = (() => {
    if (!answer) throw new Error('closed')
    const colour = new Gdk.RGBA()
    colour.parse(answer)
    return colour
  }) as typeof choose_rgba_finish
  try {
    await run()
  } finally {
    Object.assign(chooser, { choose_rgba, choose_rgba_finish })
  }
  return began
}

function pressable(root: Gtk.Widget): Gtk.Button[] {
  const found: Gtk.Button[] = []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    if (child instanceof Gtk.Button) found.push(child)
    else found.push(...pressable(child))
  }
  return found
}

/** Everything one presses, with where it is on the page. */
function buttonsOf(
  page: Gtk.Widget,
  root: Gtk.Widget = page,
): Array<{ width: number; height: number; isInside: boolean }> {
  const found: ReturnType<typeof buttonsOf> = []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    if (!child.get_mapped()) continue
    if (!(child instanceof Gtk.Button)) {
      found.push(...buttonsOf(page, child))
      continue
    }
    const [, area] = child.compute_bounds(page)
    const [left, top, width, height] = [area.get_x(), area.get_y(), area.get_width(), area.get_height()]
    const isInside = left >= 0 && top >= 0 && left + width <= page.get_width() && top + height <= page.get_height()
    found.push({ width, height, isInside })
  }
  return found
}

type Lying = Parameters<typeof lieIn>

/** The app's own styles and its font, until the answer is called: most widths and heights are said there. */
export function wearStyles(): () => void {
  Adw.init()
  const display = Gdk.Display.get_default()
  if (!display) throw new Error('No screen')
  const settings = Gtk.Settings.get_for_display(display)
  const usualFont = settings.gtk_font_name
  settings.gtk_font_name = 'Adwaita Sans 11'
  const style = new Gtk.CssProvider()
  style.load_from_string(packageStyle)
  Gtk.StyleContext.add_provider_for_display(display, style, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
  return () => {
    Gtk.StyleContext.remove_provider_for_display(display, style)
    settings.gtk_font_name = usualFont
  }
}

/** How high the page has to be at least in a window of this size. */
export const heightNeeded = (...lying: Lying) =>
  lookIn(
    (page) => page.get_child()?.get_first_child()?.measure(Gtk.Orientation.VERTICAL, page.get_width())[0] ?? 0,
    ...lying,
  )

/** How the page lies in a window of this size: a pixel of a picture of 16, and what is out of sight or too small. */
export async function lieIn(
  width: number,
  height: number,
  letters = 1,
  papers: readonly PaperStart[] = [{}],
  proposal?: ProposalSource,
  earlier?: EarlierSource,
  isEarlierOpen = true,
) {
  return lookIn(
    (page) => {
      const buttons = buttonsOf(page)
      return {
        pixel: page.canvas.zoom,
        outOfSight: buttons.filter(({ isInside }) => !isInside).length,
        // A button of a header is 34 high, a colour of the large window 32.
        small: buttons.filter((one) => one.width < 32 || one.height < 30).length,
      }
    },
    width,
    height,
    letters,
    papers,
    proposal,
    earlier,
    isEarlierOpen,
  )
}

/** What `see` sees of a page that stands still in a window of this size. */
async function lookIn<T>(
  see: (page: PicturePage) => T,
  ...[width, height, letters = 1, papers = [{}], proposal, earlier, isEarlierOpen = true]: Lying
): Promise<T> {
  Adw.init()
  const settings = Gtk.Settings.get_default()
  const usualLetters = settings?.gtkXftDpi ?? -1
  if (letters !== 1) settings?.set_property('gtk-xft-dpi', Math.round(96 * 1024 * letters))
  const page = new PicturePage({
    size: { width: 16, height: 16 },
    name: 'Child',
    papers,
    ramps: RAMPS,
    around: { tile: { width: 16, height: 16 }, ground: null, hero: null },
    proposal,
    earlier,
  })
  const window = new Adw.Window({ content: page, defaultWidth: width, defaultHeight: height })
  window.present()
  await until(() => page.get_width() === width && page.get_height() === height && page.canvas.zoom > 1)
  if (earlier && isEarlierOpen) (page as unknown as PageInternals)._earlier_button.set_active(true)
  await nextFrames(page)
  const seen = see(page)
  window.destroy()
  settings?.set_property('gtk-xft-dpi', usualLetters)
  return seen
}

/** The page has chosen its layout and stands still. */
function nextFrames(page: Gtk.Widget, count = 4): Promise<void> {
  return new Promise((resolve) => {
    let left = count
    page.add_tick_callback(() => {
      page.queue_draw()
      if (--left > 0) return GLib.SOURCE_CONTINUE
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })
}

/** The colour `at` this place of a usual ramp. */
export const usual = (ramp: number, at: number) => RAMPS[ramp].colours[at]
