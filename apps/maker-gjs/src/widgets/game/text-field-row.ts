import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { gettext as _ } from 'gettext'

import type { TextRow } from '../../services/texts-page.model.ts'
import { GrowingTextView } from './growing-text-view.ts'
import { usageTitle } from './usage-title.ts'

const ENTER_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_ISO_Enter])

export interface TextFieldRowCallbacks {
  /** Store the words. */
  write(words: string): void
  undo(): void
  /** Enter was pressed and the words are stored: go on to the next text. */
  next(): void
  /** The words changed under the cursor, so the field may have grown. */
  typed(): void
}

/** Whose text it is and where: "Keeper, Old mill". */
export function textOwnerTitle({ owner }: TextRow): string {
  // Translators: an item of the game, whose texts follow; %s is its name.
  const name = owner.ownerKind === 'item' ? _('Item “%s”').replace('%s', () => owner.ownerName) : usageTitle(owner)
  return owner.mapName && owner.mapName !== name ? `${name}, ${owner.mapName}` : name
}

/**
 * One text on the page of a language: the words to translate, and below them a
 * field that grows with what is typed. It stores when it is left or on Enter,
 * and follows the project only while nobody has changed it.
 */
export class TextFieldRow {
  readonly widget: Gtk.Box
  readonly field: Gtk.TextView
  private readonly original: Gtk.Label
  private readonly note: Gtk.Label
  private readonly undoSlot: Gtk.Stack
  /** What the project holds, as the field last showed it. */
  private stored: string
  private composing = false

  constructor(
    readonly row: TextRow,
    private readonly callbacks: TextFieldRowCallbacks,
  ) {
    this.stored = row.words
    this.original = new Gtk.Label({ xalign: 0, hexpand: true, wrap: true, valign: Gtk.Align.END })
    this.original.set_wrap_mode(Pango.WrapMode.WORD_CHAR)

    const undo = new Gtk.Button({ iconName: 'edit-undo-symbolic', tooltipText: _('Undo'), cssClasses: ['flat'] })
    undo.connect('clicked', () => {
      this.commit()
      this.callbacks.undo()
      this.field.grab_focus()
    })
    // The empty page keeps the button's place, or the original would wrap anew when it comes and goes.
    this.undoSlot = new Gtk.Stack({ valign: Gtk.Align.START })
    this.undoSlot.add_named(new Gtk.Box(), 'none')
    this.undoSlot.add_named(undo, 'undo')

    const top = new Gtk.Box({ spacing: 6 })
    top.append(this.original)
    top.append(this.undoSlot)

    this.field = new GrowingTextView({
      acceptsTab: false,
      hexpand: true,
      cssClasses: ['text-field'],
    })
    this.showWords(row.words)
    this.listen()

    this.note = new Gtk.Label({
      xalign: 0,
      wrap: true,
      cssClasses: ['dim-label', 'caption'],
      label: _('This text is no longer in the game.'),
      visible: false,
    })

    this.widget = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
    for (const part of [top, this.field, this.note]) this.widget.append(part)
    this.update()
  }

  /** Store what was typed; a field nobody changed stores nothing. */
  commit(): void {
    const words = this.words()
    if (words === this.stored || this.row.isGone) return
    this.callbacks.write(words)
    if (this.row.isGone) return
    this.stored = this.row.words
    // Blanks become no words, and a name that needs some keeps the ones it had.
    // Other words that were not stored stay in the field, for the next try.
    if (words !== this.row.words && words.trim() === '') this.showWords(this.row.words)
  }

  /** Bring everything but words being typed up to the project. */
  update(): void {
    const { row } = this
    if (this.original.get_label() !== row.original) this.original.set_label(row.original)
    if (!row.isGone && row.words !== this.stored) {
      const isTouched = this.words() !== this.stored
      this.stored = row.words
      if (!isTouched) this.showWords(row.words)
    }
    this.undoSlot.set_visible_child_name(row.canUndo ? 'undo' : 'none')
    this.note.set_visible(row.isGone)
    this.field.set_editable(!row.isGone)
    if (row.isGone) this.widget.add_css_class('gone')
    else this.widget.remove_css_class('gone')
    const name = [row.original, textOwnerTitle(row)].filter(Boolean).join(' – ')
    this.field.update_property([Gtk.AccessibleProperty.LABEL], [name])
  }

  private words(): string {
    const { buffer } = this.field
    return buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), false)
  }

  /** Not something typed: Ctrl+Z in the field must not bring back what was there before. */
  private showWords(words: string): void {
    const { buffer } = this.field
    buffer.begin_irreversible_action()
    buffer.set_text(words, -1)
    buffer.end_irreversible_action()
  }

  private listen(): void {
    const { field } = this
    field.buffer.connect('changed', () => {
      if (field.has_focus) this.callbacks.typed()
    })
    field.connect('preedit-changed', (_field: Gtk.TextView, preedit: string) => {
      this.composing = preedit !== ''
    })
    const focus = new Gtk.EventControllerFocus()
    focus.connect('leave', () => this.commit())
    field.add_controller(focus)
    // Ahead of the field, which would take Enter for a new line.
    const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    keys.connect('key-pressed', (_keys: Gtk.EventControllerKey, key: number, _code: number, state: number) => {
      const wantsNewLine = (state & Gdk.ModifierType.SHIFT_MASK) !== 0
      if (!ENTER_KEYS.has(key) || wantsNewLine || this.composing) return false
      this.commit()
      this.callbacks.next()
      return true
    })
    field.add_controller(keys)
  }
}
