import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Picture, TileOfPicture } from '@pixelrpg/drawing'
import { gettext as _ } from 'gettext'

import { discardChildren, signalsOf } from '../../utils/discard.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'
import { DoorPicture } from './door-picture.ts'

/** A column or a row: whether it may come more than once, and whether that can be said of it. */
export interface PullLine {
  readonly comesAgain: boolean
  readonly canComeAgain: boolean
}

export interface DrawnPull {
  /** Every column of it once. */
  readonly picture: Picture
  readonly columns: readonly PullLine[]
  readonly rows: readonly PullLine[]
  readonly door: TileOfPicture | null
}

/** How thick a handle is, for a finger. */
const THICK = 32
const GAP = 4
const LEAST_TILE = 24

interface DrawingSignals extends Adw.Bin.SignalSignatures {
  'column-tapped': (column: number) => void
  'row-tapped': (row: number) => void
  /** Somebody says the door is at this tile. */
  'door-tapped': (x: number, y: number) => void
}

/** A drawing with a handle beside each column and row of its tiles: the blue ones may come more than once. */
export class PulledDrawing extends Adw.Bin {
  private readonly _grid = new Gtk.Grid({ halign: Gtk.Align.CENTER, columnSpacing: GAP, rowSpacing: GAP })
  private readonly _picture = new DoorPicture()
  private _across: Gtk.ToggleButton[] = []
  private _down: Gtk.ToggleButton[] = []
  private _shown: DrawnPull | null = null
  private _space = 240
  /** Set while the page writes, so that nothing is tapped by it. */
  private _echo = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgPulledDrawing',
        Properties: {
          // How wide and how high the drawing may be.
          space: GObject.ParamSpec.int('space', null, null, GObject.ParamFlags.READWRITE, 100, 1000, 240),
        },
        Signals: {
          'column-tapped': { param_types: [GObject.TYPE_INT] },
          'row-tapped': { param_types: [GObject.TYPE_INT] },
          'door-tapped': { param_types: [GObject.TYPE_INT, GObject.TYPE_INT] },
        },
      },
      PulledDrawing,
    )
  }

  declare connect: GObject.SignalMethods<this, DrawingSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, DrawingSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, DrawingSignals>['emit']

  constructor(params: Partial<Adw.Bin.ConstructorProps> = {}) {
    super(params)
    this.set_child(this._grid)
    signalsOf(this._picture).connect(this._picture, 'tile-tapped', (_picture: DoorPicture, x: number, y: number) =>
      this.emit('door-tapped', x, y),
    )
  }

  get space(): number {
    return this._space ?? 240
  }

  set space(space: number) {
    if (this._space === space) return
    this._space = space
    this.notify('space')
    if (this._shown) this._resize(this._shown)
  }

  setPull(shown: DrawnPull): void {
    const { columns, rows } = shown
    const isNew = columns.length !== this._across.length || rows.length !== this._down.length
    this._shown = shown
    // The handle that was just tapped keeps the keyboard.
    if (isNew) this._build(columns.length, rows.length)
    this._picture.setPull(shown)
    this._resize(shown)
    this._echo = true
    for (const [handles, lines] of [
      [this._across, columns],
      [this._down, rows],
    ] as const) {
      handles.forEach((handle, at) => {
        handle.set_active(lines[at].comesAgain)
        handle.set_sensitive(lines[at].canComeAgain)
      })
    }
    this._echo = false
  }

  private _build(columns: number, rows: number): void {
    discardChildren(this._grid)
    this._across = Array.from({ length: columns }, (_one, at) => {
      // Translators: a button above a drawing of a house. Pressed, this column of it may come more than once as the house gets wider.
      const name = fillPlaceholders(_('Column %d may come more often'), at + 1)
      return this._handle(name, 'again-across-symbolic', () => this.emit('column-tapped', at))
    })
    this._down = Array.from({ length: rows }, (_one, at) => {
      // Translators: a button beside a drawing of a house. Pressed, this row of it may come more than once as the house gets taller.
      const name = fillPlaceholders(_('Row %d may come more often'), at + 1)
      return this._handle(name, 'again-down-symbolic', () => this.emit('row-tapped', at))
    })
    // In the order the Tab key goes.
    for (const [at, handle] of this._across.entries()) this._grid.attach(handle, at + 1, 0, 1, 1)
    for (const [at, handle] of this._down.entries()) this._grid.attach(handle, 0, at + 1, 1, 1)
    this._grid.attach(this._picture, 1, 1, columns, rows)
  }

  private _handle(name: string, icon: string, tapped: () => void): Gtk.ToggleButton {
    const handle = new Gtk.ToggleButton({
      child: new Gtk.Image({ iconName: icon, pixelSize: 16 }),
      tooltipText: name,
      cssClasses: ['pull-handle'],
    })
    handle.update_property([Gtk.AccessibleProperty.LABEL], [name])
    signalsOf(handle).connect(handle, 'toggled', () => {
      if (!this._echo) tapped()
    })
    return handle
  }

  private _resize({ picture, columns, rows }: DrawnPull): void {
    const [wide, tall] = [picture.width / columns.length, picture.height / rows.length]
    const dots = Math.max(1, Math.floor(this._space / Math.max(picture.width, picture.height)))
    // A handle has to hold a finger, also beside a picture of very many tiles.
    const zoom = Math.max(dots, LEAST_TILE / Math.min(wide, tall))
    this._picture.zoom = zoom
    for (const handle of this._across) handle.set_size_request(Math.round(wide * zoom) - GAP, THICK)
    for (const handle of this._down) handle.set_size_request(THICK, Math.round(tall * zoom) - GAP)
  }
}
