import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { signalsOf } from '../../utils/discard.ts'
import { TARGET_PX } from './choice-picker-row.ts'

/** A phone on its side, or the keyboard on its screen. In px: what stands above the pictures is as high with any letters. */
const LOW = 'max-height: 479px'
/** Low, and wide enough for words in the header and for the set beside the search. */
const LOW_AND_WIDE = `${LOW} and min-width: 480px`

const MARGINS = { marginStart: 12, marginEnd: 12, marginBottom: 6 }

/** A way to a picture of one's own. */
export interface OwnPictureButton {
  readonly button: Gtk.Button
  readonly content: Adw.ButtonContent
  readonly label: string
}

export interface PickerRowParts {
  readonly own: readonly OwnPictureButton[]
  /** The set to choose from, with what belongs beside it. */
  readonly ofSet: Gtk.Widget
  /** The field and what stands beside it; nothing where there is nothing to search by. */
  readonly search: readonly Gtk.Widget[]
}

/**
 * The rows above the pictures of the picture dialog. A low window has room for
 * one of them, or two where it is narrow. So the ways to a picture of one's own
 * go into the header there, and the set stands beside the search.
 */
export class PickerRows {
  private readonly header = new Adw.HeaderBar()
  // One below the other where large letters leave no room for both.
  private readonly ownRow = new Adw.WrapBox({
    childSpacing: 6,
    lineSpacing: 6,
    justify: Adw.JustifyMode.FILL,
    justifyLastLine: true,
    ...MARGINS,
  })
  private readonly setRow = new Adw.Bin(MARGINS)
  private readonly searchRow = new Gtk.Box({ spacing: 12, ...MARGINS })
  private low = false

  constructor(
    view: Adw.ToolbarView,
    private readonly parts: PickerRowParts,
  ) {
    for (const { button } of parts.own) this.ownRow.append(button)
    this.setRow.set_child(parts.ofSet)
    for (const part of parts.search) this.searchRow.append(part)
    const rows = [this.header, this.ownRow, this.setRow, ...(parts.search.length > 0 ? [this.searchRow] : [])]
    for (const row of rows) view.add_top_bar(row)
    this.arrange(false, false)
  }

  get isLow(): boolean {
    return this.low
  }

  /** Arrange the rows anew whenever `dialog` gets low or high. */
  follow(dialog: Adw.Dialog, onArranged: () => void): void {
    const [narrowLow, wideLow] = [LOW, LOW_AND_WIDE].map((size) =>
      Adw.Breakpoint.new(Adw.BreakpointCondition.parse(size)),
    )
    dialog.add_breakpoint(narrowLow)
    dialog.add_breakpoint(wideLow)
    signalsOf(dialog).connect(dialog, 'notify::current-breakpoint', () => {
      const now = dialog.currentBreakpoint
      this.arrange(now !== null, now === wideLow)
      onArranged()
    })
  }

  private arrange(low: boolean, wide: boolean): void {
    this.low = low
    this.ownRow.set_visible(!low && this.parts.own.length > 0)
    for (const own of this.parts.own) this.placeOwn(own, low, low && !wide)
    this.placeSet(low && wide && this.parts.search.length > 0)
  }

  private placeOwn({ button, content, label }: OwnPictureButton, low: boolean, isIconOnly: boolean): void {
    const isInHeader = button.get_ancestor(Adw.HeaderBar.$gtype) !== null
    if (low !== isInHeader) {
      if (isInHeader) this.header.remove(button)
      else this.ownRow.remove(button)
      if (low) this.header.pack_start(button)
      else this.ownRow.append(button)
    }
    // The header is not higher for them, or the row of pictures under it would be gone.
    button.set_size_request(-1, low ? -1 : TARGET_PX)
    content.set_label(isIconOnly ? '' : label)
    button.set_tooltip_text(isIconOnly ? label : null)
  }

  private placeSet(isBesideSearch: boolean): void {
    const { ofSet } = this.parts
    if (isBesideSearch === (ofSet.get_parent() === this.searchRow)) return
    if (isBesideSearch) {
      this.setRow.set_child(null)
      this.searchRow.prepend(ofSet)
    } else {
      this.searchRow.remove(ofSet)
      this.setRow.set_child(ofSet)
    }
    this.setRow.set_visible(!isBesideSearch)
  }
}
