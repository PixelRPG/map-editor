import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { type ComponentData, sameJsonValue } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { withPicture } from './picture-picker.model.ts'
import { type PictureRow, pictureRow } from './picture-row.ts'
import { type LookParts, lookOf } from './state-look.model.ts'

const UNSEEN: ComponentData = { type: 'visual', spriteSetId: '', spriteId: 0 }

/** "Picture" on the card of a state: what the thing looks like then, as usual or with a picture of its own. */
export class StatePictureRow {
  readonly row: Adw.ActionRow
  private readonly _picture: PictureRow
  private readonly _asUsual = new Gtk.Button({
    iconName: 'edit-undo-symbolic',
    // Translators: a thing has other pictures while something is so, like an open chest. This button takes such a picture away again.
    tooltipText: _('Look as usual'),
    valign: Gtk.Align.CENTER,
    visible: false,
    cssClasses: ['flat'],
  })
  private _own: ComponentData | null = null
  private _usual: ComponentData | null = null
  private _isShown = false

  /** `onChanged` with the look it has of its own from now on; `null` for as usual. */
  constructor(
    private _refOptions: ComponentRefOptions,
    private readonly _tier: { readonly fullView: boolean; readonly isFixed: boolean },
    private _onChanged: (look: ComponentData | null) => void,
  ) {
    this._picture = pictureRow({
      refOptions: () => this._refOptions,
      setKey: 'spriteSetId',
      isFor: () => (typeof this._shown.animationId === 'string' ? 'somebody' : 'thing'),
      isFixed: _tier.isFixed,
      isBorrowed: () => !this._own,
      extra: this._asUsual,
      fullView: _tier.fullView,
      onPick: (pick, sheet) => {
        // Where it is drawn and how it moves stays as it was.
        const look = withPicture(this._shown, 'spriteSetId', pick, sheet.data)
        if (look) this._change(look)
      },
    })
    this.row = this._picture.row
    signalsOf(this.row).connect(this._asUsual, 'clicked', () => {
      // The button goes, and the keyboard would be nowhere.
      this.row.grab_focus()
      this._change(null)
    })
    // It reaches the card this row is in, which would then stay for ever, see `signalsOf`.
    signalsOf(this.row).onEnd(() => {
      this._onChanged = () => {}
    })
  }

  setRefOptions(options: ComponentRefOptions): void {
    this._refOptions = options
    this._draw()
  }

  /** Follow the thing, whoever changed it; `usual` is what it looks like otherwise. */
  show(state: LookParts, usual: ComponentData | null): void {
    const own = lookOf(state)
    const isSame = this._isShown && sameJsonValue([own, usual], [this._own, this._usual])
    this._own = own
    this._usual = usual
    if (isSame) return
    this._isShown = true
    this._draw()
  }

  private get _shown(): ComponentData {
    return this._own ?? this._usual ?? UNSEEN
  }

  private _change(look: ComponentData | null): void {
    this._own = look
    this._draw()
    this._onChanged(look)
  }

  private _draw(): void {
    this._asUsual.set_visible(!this._tier.isFixed && this._own !== null)
    // Translators: said below "Picture", of a thing that looks the same while something is so, like a sign after it was read.
    this._picture.show(this._shown, this._own ? undefined : _('As usual'))
  }
}
