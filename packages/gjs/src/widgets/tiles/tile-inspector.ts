import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { CollisionPreset, collisionPresetOf, type SpriteDataSet, spriteCollisionRef } from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'
import { letMove } from '../../sprite/moving/let-move.ts'
import { SignalScope } from '../../utils/signal-scope.ts'

import { ProjectField } from '../common/project-field.ts'
import { sharedWords } from '../editor/picture-words.ts'
// The .blp's string list mirrors these positions.
import { SURFACE_KEYS, type SurfaceKey } from './surface-choices.ts'
import Template from './tile-inspector.blp'

/**
 * Typed view of the signals {@link TileInspector} registers, layered on the
 * parent's own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface TileInspectorSignals extends Adw.Bin.SignalSignatures {
  'collision-changed': (preset: string) => void
  /** One walks over the shown tile, whatever lies below, or no longer. */
  'bridge-changed': (on: boolean) => void
  'surface-changed': (surface: string) => void
  /** Somebody wrote what the shown tiles are, words with commas, where `shown` stood before. */
  'words-changed': (text: string, shown: string) => void
  /** Enter: the collected tiles have their words, and the next thing may come. */
  'collected-named': () => void
  /** Nothing more to collect. */
  'collecting-done': () => void
  /** "Draw a shape…" — the host opens the Full-view shape editor. */
  'shape-edit-requested': () => void
  /** Draw on the picture of the shown tile. */
  'draw-requested': () => void
  /** Delete the picture of the shown tile, all of it. */
  'delete-requested': () => void
}

/** The tile size of the sheet a sprite comes from, in pixels. */
export interface TileSize {
  width: number
  height: number
}

/** Fallback tile size when the host does not know the sheet's grid. */
const FALLBACK_TILE_SIZE: TileSize = { width: 16, height: 16 }

/**
 * Right-pane inspector for the Tiles view. Shows the selected tile's
 * properties from the active sprite-set definition: a preview image,
 * the sprite's id/name, the "Can the hero walk here?" pictogram group
 * (writes `def.solid` + `def.colliders`), and a Surface ComboRow
 * (writes `def.tileProperties.surface`).
 *
 * Mutations are emitted as signals — the host (`TilesView` / app
 * window) owns the actual data mutation + persistence path. Pattern
 * mirrors `CastInspector`: presentational, never touches state
 * directly.
 */
export class TileInspector extends Adw.Bin {
  declare _preview: Gtk.Picture
  declare _preview_frame: Gtk.Frame
  declare _title_label: Gtk.Label
  declare _draw_button: Gtk.Button
  declare _draw_words: Gtk.Label
  declare _delete_button: Gtk.Button
  declare _words_group: Adw.PreferencesGroup
  declare _words_row: Adw.EntryRow
  declare _done_button: Gtk.Button
  declare _collision_group: Adw.PreferencesGroup
  declare _properties_group: Adw.PreferencesGroup
  declare _collision_wrap: Adw.WrapBox
  declare _collision_whole: Adw.ToggleGroup
  declare _collision_halves: Adw.ToggleGroup
  declare _collision_corners: Adw.ToggleGroup
  declare _custom_hint: Gtk.Label
  declare _shape_button: Gtk.Button
  declare _bridge_row: Adw.SwitchRow
  declare _surface_row: Adw.ComboRow

  private _sprite: SpriteDataSet | null = null
  private _tileSize: TileSize = FALLBACK_TILE_SIZE
  private readonly _words: ProjectField
  /** The tiles the words in the row are for. */
  private _named = ''
  private _isCollecting = false
  private _isStoring = false
  private _fullView = false
  private _isPhone = false
  private _isOfOneTile = true
  private _canDraw = false
  private _canDelete = false
  /** Set during host-driven refresh so input changes don't loop back. */
  private _silentUpdate = false
  private _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgTileInspector',
        Template,
        InternalChildren: [
          'preview',
          'preview_frame',
          'title_label',
          'draw_button',
          'draw_words',
          'delete_button',
          'words_group',
          'words_row',
          'done_button',
          'collision_group',
          'properties_group',
          'collision_wrap',
          'collision_whole',
          'collision_halves',
          'collision_corners',
          'custom_hint',
          'shape_button',
          'bridge_row',
          'surface_row',
        ],
        Properties: {
          title: GObject.ParamSpec.string('title', 'Title', 'What it is about', GObject.ParamFlags.READABLE, ''),
        },
        Signals: {
          'collision-changed': { param_types: [GObject.TYPE_STRING] },
          'bridge-changed': { param_types: [GObject.TYPE_BOOLEAN] },
          'surface-changed': { param_types: [GObject.TYPE_STRING] },
          'words-changed': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          'collected-named': {},
          'collecting-done': {},
          'shape-edit-requested': {},
          'draw-requested': {},
          'delete-requested': {},
        },
      },
      TileInspector,
    )
  }

  declare connect: GObject.SignalMethods<this, TileInspectorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, TileInspectorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, TileInspectorSignals>['emit']

  constructor() {
    super()
    // Belt-and-suspenders: re-apply the no-shrink + fixed-size policy
    // in code. Blueprint sets the same properties but in practice
    // GTK / Adw negotiates the Picture down to ~1 px wide inside the
    // surrounding Frame / ScrolledWindow on first allocation
    // (observed: preview = 1 px in #48). Mirrors the same fix in
    // `floating-top-bar.ts`'s tile_swatch constructor.
    this._preview.set_can_shrink(false)
    this._preview.set_content_fit(Gtk.ContentFit.FILL)
    this._preview.set_size_request(80, 80)
    letMove(this._preview)
    this._preview.set_hexpand(false)
    this._preview.set_vexpand(false)
    this._preview.set_halign(Gtk.Align.CENTER)
    this._preview.set_valign(Gtk.Align.CENTER)
    this._words = new ProjectField(this._words_row, {
      // The next tap in the grid may take in one more tile for the same words.
      isOpen: () => this._isCollecting,
      write: (text, shown) => {
        this._isStoring = true
        this.emit('words-changed', text, shown)
        this._isStoring = false
      },
    })
  }

  /** Store what was typed for the shown tiles: they are about to change, or to go. */
  finishWords(): void {
    this._words.commit()
  }

  /**
   * Whether the inspector has the room for the shape editor.
   *
   * Full view only, per § 6.4: the editor magnifies a tile to a few
   * hundred pixels, which neither the tablet nor the phone pane can
   * give it. Hiding the button rather than greying it out keeps a
   * narrow inspector from advertising a surface it cannot open.
   */
  get fullView(): boolean {
    return this._fullView
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this._refreshShapeButton()
  }

  /**
   * The three pictogram groups, in reading order. One logical choice
   * split across three widgets only because a toggle group cannot wrap
   * — see the .blp.
   */
  private get _collisionGroups(): Adw.ToggleGroup[] {
    return [this._collision_whole, this._collision_halves, this._collision_corners]
  }

  /**
   * The preset the pictograms currently mark, or `null` when the tile's
   * shape is a custom one no pictogram describes.
   */
  get activeCollisionName(): string | null {
    for (const group of this._collisionGroups) {
      const name = group.get_active_name()
      if (name) return name
    }
    return null
  }

  vfunc_map(): void {
    super.vfunc_map()
    for (const group of this._collisionGroups) {
      this._signals.connect(group, 'notify::active-name', () => this._onCollisionToggled(group))
    }
    this._signals.connect(this._shape_button, 'clicked', () => {
      if (this._sprite) this.emit('shape-edit-requested')
    })
    this._signals.connect(this._draw_button, 'clicked', () => this.emit('draw-requested'))
    this._signals.connect(this._delete_button, 'clicked', () => this.emit('delete-requested'))
    this._signals.connect(this._words_row, 'entry-activated', () => {
      this._words.commit()
      if (this._isCollecting && this._words_row.get_text()) this.emit('collected-named')
    })
    this._signals.connect(this._done_button, 'clicked', () => this.emit('collecting-done'))
    this._signals.connect(this._bridge_row, 'notify::active', () => {
      if (!this._silentUpdate && this._sprite) this.emit('bridge-changed', this._bridge_row.get_active())
    })
    this._signals.connect(this._surface_row, 'notify::selected', () => {
      if (this._silentUpdate || !this._sprite) return
      const key = SURFACE_KEYS[this._surface_row.get_selected()] ?? null
      // GObject signals expect concrete types — emit '' for "none" so
      // listeners can `value || undefined` cleanly.
      this.emit('surface-changed', key ?? '')
    })
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    super.vfunc_unmap()
  }

  /**
   * A pictogram was picked. Clearing the other two groups re-enters this
   * handler with `active-name = null`, which the early return absorbs —
   * so the cross-group exclusion needs no re-entrancy flag of its own.
   */
  private _onCollisionToggled(source: Adw.ToggleGroup): void {
    if (this._silentUpdate || !this._sprite) return
    const name = source.get_active_name()
    // `null` means a group was unset, which happens when a sibling takes
    // the choice or while showing a Custom shape — never a user answer,
    // so there is nothing to write back.
    if (!name) return
    for (const group of this._collisionGroups) {
      if (group !== source) group.set_active_name(null)
    }
    this._custom_hint.set_visible(false)
    this.emit('collision-changed', name)
  }

  /**
   * Mark `name` in whichever group owns it and clear the rest. Asking
   * each group for the toggle keeps the whole-tile / half / corner
   * membership in the .blp instead of a second list here.
   */
  private _showCollision(name: string | null): void {
    for (const group of this._collisionGroups) {
      const owns = name !== null && group.get_toggle_by_name(name) !== null
      group.set_active_name(owns ? name : null)
    }
  }

  /** Enable or grey out all three pictogram groups at once. */
  private _setCollisionSensitive(sensitive: boolean): void {
    for (const group of this._collisionGroups) group.set_sensitive(sensitive)
  }

  private _refreshShapeButton(): void {
    this._shape_button.set_visible(this._fullView)
    this._shape_button.set_sensitive(this._sprite !== null)
  }

  /**
   * Show the tiles somebody collects to say what they are together: a tree is
   * more than one. Only that question is asked of several.
   */
  setCollected(sprites: readonly SpriteDataSet[]): void {
    this._sprite = null
    this._showParts(false)
    this._setTitle(
      sprites.length > 0
        ? ngettext('%d tile', '%d tiles', sprites.length).replace('%d', String(sprites.length))
        : _('Tap all the tiles that belong to it'),
    )
    this._showWords(sprites, true)
  }

  /** What it is about: the card around it on a phone has this in its header. */
  get title(): string {
    return this._title_label?.get_label() ?? ''
  }

  private _setTitle(title: string): void {
    this._title_label.set_label(title)
    this.notify('title')
  }

  /** On a phone the tile is in sight just above, and the card says the title: the place is for the questions. */
  setPhone(isPhone: boolean): void {
    this._isPhone = isPhone
    this._title_label.set_visible(!isPhone)
    this._showParts(this._isOfOneTile)
  }

  /** What the button to draw on the shown picture says, `null` where one cannot. */
  setDrawing(words: string | null): void {
    this._canDraw = words !== null
    if (words) this._draw_words.set_label(words)
    this._showPictureButtons()
  }

  /** Whether the shown picture can be deleted by itself. */
  setDeletable(canDelete: boolean): void {
    this._canDelete = canDelete
    this._showPictureButtons()
  }

  private _showPictureButtons(): void {
    const isOfPicture = this._isOfOneTile && this._sprite !== null
    this._draw_button.set_visible(this._canDraw && isOfPicture)
    this._delete_button.set_visible(this._canDelete && isOfPicture)
  }

  private _showParts(ofOneTile: boolean): void {
    this._isOfOneTile = ofOneTile
    this._preview_frame.set_visible(ofOneTile && !this._isPhone)
    this._showPictureButtons()
    for (const part of [this._collision_group, this._properties_group]) part.set_visible(ofOneTile)
  }

  /** What the words are for. Beside one tile the question says enough, and the walls are to stay in sight. */
  private _wordsHint(sprites: readonly SpriteDataSet[]): string | null {
    // Translators: "Table" and "Stall" are words somebody writes for a tile; use the first words of "Table tables desk furniture" and "Stall market shop".
    const counter = _('One can talk over a "Table" or a "Stall" to whoever stands behind it.')
    if (!this._isOfOneTile) {
      const search = _('With a word you find it again when you paint. You can write more than one, with commas.')
      return `${search} ${counter}`
    }
    const isCounter = sprites.map((sprite) => spriteCollisionRef(sprite)).some((ref) => ref.solid && ref.isCounter)
    return isCounter ? counter : null
  }

  private _showWords(sprites: readonly SpriteDataSet[], isCollecting = false): void {
    const words = sharedWords(sprites.map(({ tags = [] }) => tags)).join(', ')
    const named = sprites.map(({ id }) => id).join()
    const isSame = named === this._named && isCollecting === this._isCollecting
    // One more tile was forgotten: the word already typed is for it as well.
    const isKept = isCollecting && this._isCollecting && this._words.isTouched
    this._named = named
    this._words_group.set_description(this._wordsHint(sprites))
    this._isCollecting = isCollecting
    if (this._isStoring) this._words.show(words)
    else if (!isKept) {
      if (isSame) this._words.show(words)
      else this._words.reset(words)
    }
    this._words_row.set_sensitive(sprites.length > 0)
    this._done_button.set_visible(isCollecting && sprites.length > 0)
  }

  /**
   * Update the inspector to reflect a different sprite. Pass `null`
   * to show the "no tile selected" placeholder state.
   */
  setSprite(sprite: SpriteDataSet | null, paintable: Gdk.Paintable | null, tileSize?: TileSize): void {
    this._sprite = sprite
    this._showParts(true)
    this._showWords(sprite ? [sprite] : [])
    this._tileSize = tileSize ?? FALLBACK_TILE_SIZE
    this._silentUpdate = true
    try {
      this._bridge_row.set_active(sprite?.tileProperties?.carries === true)
      this._bridge_row.set_sensitive(sprite !== null)
      if (sprite) {
        this._preview.set_paintable(paintable)
        const name = sprite.name ?? _('Tile %d').replace('%d', String(sprite.id))
        this._setTitle(name)
        const preset = collisionPresetOf(sprite, this._tileSize.width, this._tileSize.height)
        const custom = preset === CollisionPreset.Custom
        // No pictogram describes a custom shape, so none is active and
        // a hint says why — picking one would be a silent data loss.
        this._showCollision(custom ? null : preset)
        this._setCollisionSensitive(true)
        this._custom_hint.set_visible(custom)
        const surfaceValue = (sprite.tileProperties?.surface ?? null) as SurfaceKey | null
        const surfaceIdx = SURFACE_KEYS.indexOf(surfaceValue)
        this._surface_row.set_selected(surfaceIdx >= 0 ? surfaceIdx : 0)
        this._surface_row.set_sensitive(true)
        this._surface_row.set_subtitle(
          preset === CollisionPreset.Free
            ? _('The sound of steps, and which tiles are water.')
            : _('Water makes it a well: things can be thrown in.'),
        )
      } else {
        this._preview.set_paintable(null)
        this._setTitle(_('No tile selected'))
        this._showCollision(null)
        this._setCollisionSensitive(false)
        this._custom_hint.set_visible(false)
        this._surface_row.set_selected(0)
        this._surface_row.set_sensitive(false)
      }
      this._refreshShapeButton()
    } finally {
      this._silentUpdate = false
    }
  }
}

GObject.type_ensure(TileInspector.$gtype)
