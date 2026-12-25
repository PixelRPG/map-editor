import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import { type StarterPackCard, StarterPackShelf } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import Template from './add-graphics-dialog.blp'

GObject.type_ensure(StarterPackShelf.$gtype)

export interface AddGraphicsDialogSignals extends Adw.Dialog.SignalSignatures {
  'pack-selected': (packId: string) => void
  /** A sheet of the game that the open map does not have yet. */
  'sheet-selected': (spriteSetId: string) => void
  'import-requested': () => void
}

/**
 * The choice behind the Tilesets "+" and the "+" beside a map's tilesets: a
 * sheet the game has already, a starter pack or the child's own image.
 * Presentation only — it names the pick and closes itself; the
 * host runs `win.add-starter-pack` or the import dialog.
 */
export class AddGraphicsDialog extends Adw.Dialog {
  declare _own_shelf: StarterPackShelf
  declare _shelf: StarterPackShelf
  declare _import_row: Adw.ButtonRow

  static {
    GObject.registerClass(
      {
        GTypeName: 'AddGraphicsDialog',
        Template,
        InternalChildren: ['own_shelf', 'shelf', 'import_row'],
        Signals: {
          'pack-selected': { param_types: [GObject.TYPE_STRING] },
          'sheet-selected': { param_types: [GObject.TYPE_STRING] },
          'import-requested': {},
        },
      },
      AddGraphicsDialog,
    )
  }

  declare connect: GObject.SignalMethods<this, AddGraphicsDialogSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, AddGraphicsDialogSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, AddGraphicsDialogSignals>['emit']

  constructor() {
    super()
    this._shelf.lockAdded = true
    this._shelf.connect('pack-selected', (_s: StarterPackShelf, packId: string) => {
      this.emit('pack-selected', packId)
      this.close()
    })
    this._own_shelf.connect('pack-selected', (_s: StarterPackShelf, spriteSetId: string) => {
      this.emit('sheet-selected', spriteSetId)
      this.close()
    })
    this._import_row.connect('activated', () => {
      this.emit('import-requested')
      this.close()
    })
  }

  /** Offer what the open map can still get: the game's own sheets, and packs to paint with. */
  offerForMap(sheets: readonly StarterPackCard[], packs: readonly StarterPackCard[]): void {
    this.set_title(_('More tiles'))
    this._own_shelf.setCards(sheets)
    this._shelf.lockAdded = false
    this._shelf.setCards(packs)
  }

  /** The packs to offer; one the project already holds shows as added. */
  setPacks(cards: readonly StarterPackCard[]): void {
    this._shelf.setCards(cards)
  }
}
