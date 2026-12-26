import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { ProjectField, signalsOf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { TextRow } from '../../services/texts-page.model.ts'
import { GrowingTextView } from './growing-text-view.ts'
import { usageTitle } from './usage-title.ts'

const ENTER_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_ISO_Enter])
const TAB_KEYS: ReadonlySet<number> = new Set([Gdk.KEY_Tab, Gdk.KEY_KP_Tab, Gdk.KEY_ISO_Left_Tab])
const OTHER_MODIFIERS = Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK

export interface TextFieldRowCallbacks {
  /** Store the words. */
  write(words: string): void
  undo(): void
  /** Enter was pressed and the words are stored: go on to the next text. */
  next(): void
  /** Tab or Shift+Tab was pressed: go to the field beside this one. Answers whether there is one. */
  step(by: 1 | -1): boolean
  /** The words changed under the cursor, so the field may have grown. */
  typed(): void
}

/** Whose text it is and where: "Keeper, Old mill". */
export function textOwnerTitle({ owner }: TextRow): string {
  if (owner.ownerKind === 'game') return _('Name of the game')
  // Translators: a map of the game, whose name follows; %s is that name.
  if (owner.ownerKind === 'map') return _('Map “%s”').replace('%s', () => owner.ownerName)
  // Translators: an item of the game, whose texts follow; %s is its name.
  const name = owner.ownerKind === 'item' ? _('Item “%s”').replace('%s', () => owner.ownerName) : usageTitle(owner)
  return owner.mapName && owner.mapName !== name ? `${name}, ${owner.mapName}` : name
}

/**
 * One text on the page of a language: the words to translate, and below them a
 * field that grows with what is typed, see {@link ProjectField}.
 */
export class TextFieldRow {
  readonly widget: Gtk.Box
  readonly field: Gtk.TextView
  private readonly original: Gtk.Label
  private readonly note: Gtk.Label
  /** What can be done with the row: say that its words stay, or take them back. */
  private readonly slot: Gtk.Stack
  private readonly input: ProjectField
  private composing = false

  constructor(
    readonly row: TextRow,
    private readonly callbacks: TextFieldRowCallbacks,
  ) {
    this.original = new Gtk.Label({
      xalign: 0,
      hexpand: true,
      wrap: true,
      // A name stands in line with the button beside it, a longer text right above its field.
      valign: row.isName ? Gtk.Align.CENTER : Gtk.Align.END,
    })
    this.original.set_wrap_mode(Pango.WrapMode.WORD_CHAR)

    const undo = new Gtk.Button({
      iconName: 'edit-undo-symbolic',
      tooltipText: _('Undo'),
      cssClasses: ['flat'],
      halign: Gtk.Align.END,
    })
    signalsOf(undo).connect(undo, 'clicked', () => {
      this.commit()
      this.callbacks.undo()
      this.field.grab_focus()
    })
    // The empty page keeps the button's place, or the original would wrap anew when it comes and goes.
    this.slot = new Gtk.Stack({ valign: Gtk.Align.START })
    this.slot.add_named(new Gtk.Box(), 'none')
    this.slot.add_named(undo, 'undo')
    if (row.isName) {
      const keep = new Gtk.Button({
        // Translators: a button beside a name, for one that is the same word in the other language.
        label: _('Stays as it is'),
        tooltipText: _('Ctrl+Enter'),
        cssClasses: ['flat', 'text-keep'],
      })
      signalsOf(keep).connect(keep, 'clicked', () => {
        const hadFocus = keep.has_focus
        this.keep()
        // The button is gone now, and the keyboard needs a place to go on from.
        if (hadFocus) undo.grab_focus()
      })
      this.slot.add_named(keep, 'keep')
    }

    const top = new Gtk.Box({ spacing: 6 })
    top.append(this.original)
    top.append(this.slot)

    this.field = new GrowingTextView({
      acceptsTab: false,
      hexpand: true,
      cssClasses: ['text-field'],
    })
    this.input = new ProjectField(this.field, { write: (words) => this.write(words) })
    this.input.reset(row.words)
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
    if (!this.row.isGone) this.input.commit()
  }

  /** Take the words as they are for this language, too. What somebody typed instead counts more. */
  private keep(): void {
    const { row, field } = this
    if (!row.isGone && !row.words && field.buffer.get_char_count() === 0) field.buffer.set_text(row.original, -1)
    this.commit()
  }

  private write(words: string): boolean {
    if (this.row.isGone) return false
    this.callbacks.write(words)
    if (this.row.isGone) return false
    this.input.show(this.row.words)
    // Blanks become no words, and a name that needs some keeps the ones it had.
    // Other words that were not stored stay in the field, for the next try.
    return words === this.row.words || words.trim() === ''
  }

  /** Bring everything but words being typed up to the project. */
  update(): void {
    const { row } = this
    if (this.original.get_label() !== row.original) this.original.set_label(row.original)
    if (!row.isGone) this.input.show(row.words)
    const canKeep = row.isName && !row.isGone && !row.words && row.original !== ''
    this.slot.set_visible_child_name(row.canUndo ? 'undo' : canKeep ? 'keep' : 'none')
    this.note.set_visible(row.isGone)
    this.field.set_editable(!row.isGone)
    if (row.isGone) this.widget.add_css_class('gone')
    else this.widget.remove_css_class('gone')
    const name = [row.original, textOwnerTitle(row)].filter(Boolean).join(' – ')
    this.field.update_property([Gtk.AccessibleProperty.LABEL], [name])
  }

  private listen(): void {
    const { field } = this
    signalsOf(field).connect(field.buffer, 'changed', () => {
      if (field.has_focus) this.callbacks.typed()
    })
    signalsOf(field).connect(field, 'preedit-changed', (_field: Gtk.TextView, preedit: string) => {
      this.composing = preedit !== ''
    })
    // Ahead of the field, which would take Enter for a new line. Tab passes by what lies between two
    // fields, where whoever types on would lose the words; Ctrl+Tab stops there, as everywhere in GTK.
    const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    signalsOf(field).connect(
      keys,
      'key-pressed',
      (_keys: Gtk.EventControllerKey, key: number, _code: number, state: number) => {
        if (TAB_KEYS.has(key) && !(state & OTHER_MODIFIERS) && !this.composing) {
          const isBack = key === Gdk.KEY_ISO_Left_Tab || (state & Gdk.ModifierType.SHIFT_MASK) !== 0
          return this.callbacks.step(isBack ? -1 : 1)
        }
        const wantsNewLine = (state & Gdk.ModifierType.SHIFT_MASK) !== 0
        if (!ENTER_KEYS.has(key) || wantsNewLine || this.composing) return false
        if (state & Gdk.ModifierType.CONTROL_MASK) this.keep()
        else this.commit()
        this.callbacks.next()
        return true
      },
    )
    field.add_controller(keys)
  }
}
