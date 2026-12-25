import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { signalsOf } from '../../utils/discard.ts'
import { FieldNote } from './field-note.ts'

export interface ProjectFieldOptions {
  /**
   * Store the words. `false` = they could not be stored, and stay in the
   * field for the next try. What the project made of them comes back with
   * {@link ProjectField.show}. They were typed where `shown` stood.
   */
  write(words: string, shown: string): unknown
  /** A name: blanks around it do not count, and emptied it goes back to what the project has. */
  isName?: boolean
  /** Leaving it does not finish the words yet: what they are for is still being picked. The host commits. */
  isOpen?(): boolean
  /** The cursor has left it, and what was typed is stored. */
  left?(): void
}

/** What is in a field, on the way to the one that takes its place. */
export interface FieldState {
  readonly words: string
  /** The project does not have these words; `false` where the cursor merely stands in what it had. */
  readonly isTyped: boolean
  /** The two ends of the selection; the same where only the cursor stands. */
  readonly bounds: readonly [number, number]
  /** What the project had. */
  readonly stored: string
  /** What was stored from it while the cursor was in it. */
  readonly mine: string | null
  /** Somebody else's words were shown beside it, and it still has others. */
  readonly isOver?: boolean
}

/** What a field needs of the widget it sits on. */
interface TextHost {
  /** The widget that has the cursor. */
  readonly text: Gtk.Widget
  get(): string
  /** Not something typed: Ctrl+Z must not bring back what was there before. */
  put(words: string): void
  bounds(): [number, number]
  select(bounds: readonly [number, number]): void
}

const FIELDS = new WeakMap<Gtk.Widget, ProjectField>()
/** Left, and what was typed is not stored yet. */
const LEAVING = new Set<ProjectField>()

let isOverNow = false

/**
 * Whether what is being stored right now was typed over words of somebody
 * else, and whoever types it knew. For the store: that person has to hear of it.
 */
export function isWritingOver(): boolean {
  return isOverNow
}

/**
 * THE behaviour of a text field that shows something of the project, on any
 * `Gtk.Editable` or a `Gtk.TextView`:
 *
 * - It follows the project while nobody is in it. A field with the cursor in it
 *   is not written to from outside, except where its own words were stored
 *   (Enter) and somebody else's count instead: it must not go on showing words
 *   that are nowhere any more.
 * - It stores when it is left, on Enter and when it goes off screen, never
 *   letter by letter: a friend sees whole words, and one edit is one undo step.
 * - Where two people write the same field, the one who leaves it last wins, and
 *   both then see those words. Whoever still has the cursor in it is told at
 *   once, with the other text one press away ({@link FieldNote}).
 */
export class ProjectField {
  private readonly host: TextHost
  /** What the field was last given to show; anything else in it was typed. */
  private shown: string
  /** What the project has. */
  private stored: string
  /** The words stored from here since the cursor came in. */
  private mine: string | null = null
  private isWriting = false
  private readonly note: FieldNote
  private isReleased = false
  /** The project answered to what is being stored. */
  private isAnswered = false
  private leaving = 0
  /** See {@link FieldState.isOver}. */
  private isOver = false

  constructor(
    widget: (Gtk.Editable & Gtk.Widget) | Gtk.TextView,
    private readonly options: ProjectFieldOptions,
  ) {
    this.note = new FieldNote(widget)
    this.host = widget instanceof Gtk.TextView ? viewHost(widget) : editableHost(widget)
    this.shown = this.host.get()
    this.stored = this.shown
    FIELDS.set(widget, this)
    const signals = signalsOf(widget)
    // GTK holds the widget, and an entry of its own would hold what the field writes to.
    signals.onEnd(() => {
      FIELDS.delete(widget)
      LEAVING.delete(this)
      this.note.hide()
    })
    const focus = new Gtk.EventControllerFocus()
    signals.connect(focus, 'leave', () => this.commitSoon())
    this.host.text.add_controller(focus)
    if (this.host.text instanceof Gtk.Text) signals.connect(this.host.text, 'activate', () => this.commit())
    signals.connect(widget, 'unmap', () => this.commit())
  }

  /** It says beside it that somebody else changed it. */
  get isTelling(): boolean {
    return this.note.isShown
  }

  /** There are words in it that the project does not have. */
  get isTouched(): boolean {
    return !this.isReleased && this.host.get() !== this.shown
  }

  get hasCursor(): boolean {
    const focus = this.host.text.get_root()?.get_focus()
    return focus !== null && focus !== undefined && (focus === this.host.text || focus.is_ancestor(this.host.text))
  }

  /** The project has these words now. They come into view when nobody is in the field, and are told where somebody is. */
  show(words: string): void {
    if (this.isReleased) {
      this.reset(words)
      return
    }
    const isNews = words !== this.stored && !this.isWriting
    this.stored = words
    this.isAnswered = true
    if (!this.isTouched && (this.mine !== null || !this.hasCursor)) this.put(words)
    if (isNews && this.hasCursor) this.tell()
  }

  /** Somebody else changed what the project has while the cursor is in the field. */
  private tell(): void {
    const { mine } = this
    this.isOver = this.host.get() !== this.stored || mine !== null
    if (this.host.get() !== this.stored) this.note.sayTheirs(this.stored, () => this.forget())
    else if (mine && mine !== this.stored) this.note.sayMine(mine, () => this.storeAgain(mine))
    else this.note.hide()
  }

  private storeAgain(words: string): void {
    this.host.put(words)
    this.host.select([words.length, words.length])
    this.isOver = true
    this.commit()
  }

  /** The field is about another thing from now on: store what was typed for the old one first. */
  reset(words: string): void {
    this.note.hide()
    this.isOver = false
    this.isReleased = false
    this.mine = null
    this.stored = words
    this.put(words)
  }

  /**
   * Store once GTK is done moving the focus. What is stored may redraw the very
   * row the focus goes to, and GTK then walks up from a dead widget for ever.
   */
  private commitSoon(): void {
    if (this.leaving) return
    LEAVING.add(this)
    this.leaving = GLib.idle_add(GLib.PRIORITY_HIGH, () => {
      this.leaving = 0
      if (this.isTouched && this.options.isOpen?.()) return GLib.SOURCE_REMOVE
      this.commit()
      if (!this.hasCursor) {
        this.mine = null
        this.options.left?.()
      }
      return GLib.SOURCE_REMOVE
    })
  }

  /** Whether the field is in or below `root`. */
  isBelow(root: Gtk.Widget): boolean {
    return this.host.text === root || this.host.text.is_ancestor(root)
  }

  /** Store what was typed. A field nobody changed stores nothing, and catches up with the project. */
  commit(): void {
    LEAVING.delete(this)
    if (this.isReleased) return
    this.note.hide()
    if (!this.isTouched) {
      this.put(this.stored)
      return
    }
    const typed = this.host.get()
    const words = this.options.isName ? typed.trim() : typed
    if (words !== this.stored && !(this.options.isName && words === '')) {
      this.isAnswered = false
      this.isWriting = true
      isOverNow = this.isOver
      let isRefused = false
      try {
        isRefused = this.options.write(words, this.shown) === false
      } finally {
        this.isWriting = false
        isOverNow = false
      }
      if (isRefused) return
      // A host that does not answer took them as they are.
      if (!this.isAnswered) this.stored = words
      this.mine = this.hasCursor ? this.stored : null
    }
    this.isOver = false
    this.put(this.stored)
  }

  /** Put the project's words back, whatever was typed. */
  forget(): void {
    this.note.hide()
    this.isOver = false
    this.put(this.stored)
  }

  /**
   * The field is about to be thrown away or its thing is gone: take what is in
   * it, and store nothing until it is shown something again.
   */
  release(): FieldState {
    LEAVING.delete(this)
    this.note.hide()
    const words = this.host.get()
    const state = {
      words,
      isTyped: this.isTouched,
      bounds: this.host.bounds(),
      stored: this.stored,
      mine: this.mine,
      isOver: this.isOver,
    }
    this.isReleased = true
    if (!this.isWriting) return state
    // Being stored right now, they are what the project has.
    const stored = this.options.isName ? words.trim() : words
    return { ...state, stored, mine: stored }
  }

  /** Go on where the field was that this one replaces: the cursor is in it, so nothing in it changes by itself. */
  resume({ words, isTyped, bounds, stored, mine, isOver = false }: FieldState): void {
    this.mine = mine
    this.isOver = isOver
    // Its own words were stored and somebody else's count now: those stay in view.
    if (isTyped || mine === null) {
      if (!isTyped) this.shown = words
      this.host.put(words)
    }
    this.host.select(bounds)
    if (this.stored !== stored) this.tell()
  }

  private put(words: string): void {
    this.shown = words
    if (this.host.get() === words) return
    const [at] = this.host.bounds()
    this.host.put(words)
    this.host.select([at, at])
  }
}

/** The field `widget` is, or is a part of. */
export function projectFieldAt(widget: Gtk.Widget | null | undefined): ProjectField | null {
  for (let at = widget ?? null; at; at = at.get_parent()) {
    const field = FIELDS.get(at)
    if (field) return field
  }
  return null
}

/** The field below `root` that has the cursor. */
function focusedField(root: Gtk.Widget): ProjectField | null {
  const focus = root.get_root()?.get_focus() ?? null
  if (!focus || (focus !== root && !focus.is_ancestor(root))) return null
  return projectFieldAt(focus)
}

/** Store what is being typed below `root`: it is about to be left, played, saved or shown for something else. */
export function finishTyping(root: Gtk.Widget): void {
  for (const field of [...LEAVING]) if (field.isBelow(root)) field.commit()
  focusedField(root)?.commit()
}

/** Take the words out of the field below `root` that is being typed in, because what it is about is gone. */
export function takeTyping(root: Gtk.Widget): string {
  const state = focusedField(root)?.release()
  return state?.isTyped ? state.words : ''
}

function editableHost(widget: Gtk.Editable & Gtk.Widget): TextHost {
  const text = (widget.get_delegate() ?? widget) as Gtk.Text
  return {
    text,
    get: () => widget.get_text(),
    put: (words) => {
      const hadUndo = widget.enableUndo
      widget.enableUndo = false
      widget.set_text(words)
      widget.enableUndo = hadUndo
    },
    bounds: () => {
      const [isSelected, start, end] = widget.get_selection_bounds()
      const at = widget.get_position()
      return isSelected ? [start, end] : [at, at]
    },
    select: ([start, end]) => {
      if (start === end) widget.set_position(Math.min(start, widget.get_text().length))
      else widget.select_region(start, end)
    },
  }
}

function viewHost(view: Gtk.TextView): TextHost {
  const { buffer } = view
  return {
    text: view,
    get: () => buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), false),
    put: (words) => {
      buffer.begin_irreversible_action()
      buffer.set_text(words, -1)
      buffer.end_irreversible_action()
    },
    bounds: () => {
      const [, start, end] = buffer.get_selection_bounds()
      return [start.get_offset(), end.get_offset()]
    },
    select: ([start, end]) => {
      buffer.select_range(buffer.get_iter_at_offset(start), buffer.get_iter_at_offset(end))
    },
  }
}
