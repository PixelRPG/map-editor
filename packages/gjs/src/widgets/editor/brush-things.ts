import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { findAmong } from '../../utils/find-words.ts'
import { scrollRectToStart } from '../../utils/scroll-into-view.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import { SEARCHABLE_FROM, searchField } from './searchable-choices.ts'
import { TilePalette } from './tile-palette.ts'

import Template from './brush-things.blp'

GObject.type_ensure(TilePalette.$gtype)

/** One placeable library object shown in the page's Things grid. */
export interface ObjectBrushDescriptor {
  /** Library entity id (string — unlike numeric tile ids). */
  id: string
  name?: string
  /** Sprite thumbnail; falls back to {@link ObjectBrushDescriptor.color}. */
  paintable?: Gdk.Paintable | null
  /** Solid fallback swatch colour (e.g. the def's marker colour). */
  color?: string
}

/** Typed view of the signals {@link BrushThings} registers. */
export interface BrushThingsSignals extends Adw.Bin.SignalSignatures {
  'thing-chosen': (defId: string) => void
}

/** The corner of a widget. */
const NO_RECT = { x: 0, y: 0, width: 0, height: 0 }

/**
 * The page "Things" of the Brush page: a grid of what stands in the Library,
 * with a search once there are many, and the name of the chosen one above it.
 */
export class BrushThings extends Adw.Bin {
  declare _chosen_name: Gtk.Label
  declare _search_place: Adw.Bin
  declare _palette: TilePalette
  declare _not_found: Gtk.Label
  declare _empty: Gtk.Label

  private _things: readonly ObjectBrushDescriptor[] = []
  /** Those of them in the grid: all, or the ones the word in the search finds, the best first. */
  private _shown: readonly ObjectBrushDescriptor[] = []
  private _find: (typed: string) => number[] = () => []
  private _chosenId: string | null = null
  /** There from as many things on as in the Library's list. */
  private readonly _search = searchField(() => this._palette.child_focus(Gtk.DirectionType.TAB_FORWARD))
  private _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgBrushThings',
        Template,
        InternalChildren: ['chosen_name', 'search_place', 'palette', 'not_found', 'empty'],
        Signals: { 'thing-chosen': { param_types: [GObject.TYPE_STRING] } },
      },
      BrushThings,
    )
  }

  declare connect: GObject.SignalMethods<this, BrushThingsSignals>['connect']
  declare emit: GObject.SignalMethods<this, BrushThingsSignals>['emit']

  constructor() {
    super()
    this._search_place.set_child(this._search)
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._signals.connect(this._palette, 'tile-selected', (_p: TilePalette, at: number) =>
      this._choose(this._shown[at]),
    )
    this._signals.connect(this._search, 'search-changed', () => {
      this._show()
      // What it finds is below the edge of a phone's half-open sheet else.
      if (this._word) scrollRectToStart(() => ({ widget: this._search, rect: NO_RECT }), 6)
    })
    this._signals.connect(this._search, 'activate', () => {
      const first = this._shown[0]
      if (!first || !this._word) return
      this._palette.selectTile(0)
      // The letters are tools again.
      this._palette.child_focus(Gtk.DirectionType.TAB_FORWARD)
      this._choose(first)
    })
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  /** Show other things, with none of them chosen. */
  setThings(things: readonly ObjectBrushDescriptor[]): void {
    this._things = [...things]
    this._find = findAmong(things.map(({ name }) => name ?? ''))
    const isLong = things.length >= SEARCHABLE_FROM
    if (!isLong) this._search.set_text('')
    this._search_place.set_visible(isLong)
    this._empty.set_visible(things.length === 0)
    this._chosenId = null
    this._show()
    this._sayName()
  }

  /** Mark the one that is in the hand, without `thing-chosen`; `null` for none. Answers whether it is there. */
  select(id: string | null): boolean {
    const isThere = this._things.some((thing) => thing.id === id)
    this._chosenId = isThere ? id : null
    this._sayName()
    if (isThere && !this._shown.some((thing) => thing.id === id)) {
      this._search.set_text('')
      this._show()
    } else this._mark()
    return isThere
  }

  private get _word(): string {
    return this._search.get_text().trim()
  }

  /** Fill the grid with what the search finds. The chosen one stays the chosen one, on show or not. */
  private _show(): void {
    this._shown = this._find(this._word).map((i) => this._things[i])
    this._palette.setTiles(
      this._shown.map(({ name, color, paintable }, id) => ({ id, name, color, paintable: paintable ?? undefined })),
    )
    this._not_found.set_visible(this._things.length > 0 && this._shown.length === 0)
    this._mark()
  }

  private _mark(): void {
    const at = this._shown.findIndex(({ id }) => id === this._chosenId)
    if (at < 0) this._palette.clearSelection()
    else this._palette.selectTile(at)
  }

  private _choose(chosen: ObjectBrushDescriptor | undefined): void {
    if (!chosen) return
    this._chosenId = chosen.id
    this._sayName()
    this.emit('thing-chosen', chosen.id)
  }

  /** The chosen thing's name above the grid. */
  private _sayName(): void {
    const name = this._things.find(({ id }) => id === this._chosenId)?.name
    this._chosen_name.set_label(name ?? _('Choose a thing'))
    if (name) this._chosen_name.remove_css_class('dim-label')
    else this._chosen_name.add_css_class('dim-label')
    this._chosen_name.set_visible(this._things.length > 0)
  }
}

GObject.type_ensure(BrushThings.$gtype)
