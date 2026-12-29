import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { signalsOf } from '@pixelrpg/gjs'

/** So many pictures side by side still have their name below them on a phone. */
const PER_ROW = 3

/** More rows than this nobody takes in, and what one does would lie far below them: the others wait behind a button. */
const ROWS_AT_ONCE = 2

/** One of several to pick, `picture` with its name below. */
export function choiceButton(picture: Gtk.Widget, label: string, group: Gtk.ToggleButton | null): Gtk.ToggleButton {
  const content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 })
  content.append(picture)
  content.append(
    new Gtk.Label({
      label,
      // Small, and broken anywhere: one long word must not push the third one off a phone.
      cssClasses: ['caption'],
      wrap: true,
      wrapMode: Pango.WrapMode.WORD_CHAR,
      lines: 2,
      ellipsize: Pango.EllipsizeMode.END,
      justify: Gtk.Justification.CENTER,
      tooltipText: label,
    }),
  )
  return new Gtk.ToggleButton({ child: content, group })
}

/** Choices three in a row, the first six at once; below them the way to the others. */
export class ChoiceRows extends Gtk.Box {
  private readonly _laterRows: Gtk.Box[] = []
  private readonly _more: Gtk.Button | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgChoiceRows' }, ChoiceRows)
  }

  constructor(buttons: readonly Gtk.ToggleButton[], moreLabel: string) {
    super({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
    for (let start = 0; start < buttons.length; start += PER_ROW) {
      const row = new Gtk.Box({ spacing: 12, homogeneous: true })
      const own = buttons.slice(start, start + PER_ROW)
      for (const button of own) row.append(button)
      // A last row that is not full keeps the size of the others.
      if (start > 0) for (let n = own.length; n < PER_ROW; n++) row.append(new Gtk.Box())
      if (start >= PER_ROW * ROWS_AT_ONCE) this._laterRows.push(row)
      this.append(row)
    }
    if (this._laterRows.length === 0) return
    for (const row of this._laterRows) row.set_visible(false)
    this._more = new Gtk.Button({ label: moreLabel })
    signalsOf(this._more).connect(this._more, 'clicked', () => {
      this._showAll()
      // The button is gone, so the keys go on with the first one that was not there before.
      this._laterRows[0]?.child_focus(Gtk.DirectionType.TAB_FORWARD)
    })
    this.append(this._more)
  }

  /** Nobody should wonder which one is picked. */
  bringIntoSight(button: Gtk.ToggleButton): void {
    if (this._laterRows.some((row) => button.get_parent() === row)) this._showAll()
  }

  private _showAll(): void {
    for (const row of this._laterRows) row.set_visible(true)
    this._more?.set_visible(false)
  }
}

GObject.type_ensure(ChoiceRows.$gtype)
