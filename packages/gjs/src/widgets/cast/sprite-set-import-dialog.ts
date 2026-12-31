import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { iterateSpriteGrid, type SpriteDataSet, type SpriteSetData, type SpriteSetKind } from '@pixelrpg/engine'
import { gettext as _, ngettext } from 'gettext'

import { discardChildren, signalsOf } from '../../utils/discard.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import type { DirectionRole } from './character-animation.ts'
import { CollisionPreview } from './collision-preview.ts'
import { choosePictures } from './choose-pictures.ts'
import { drawnArea, tidySheet } from './drawn-figure.model.ts'
import { isLargePicture } from './drawing.model.ts'
import { type PictureFile, readPictureFile, type StandingFigure, textureOf, pngOf } from './drawing-picture.ts'
import { DrawingSizeRow } from './drawing-size-row.ts'
import { FIGURE_ORDERS, type FigureRoles, figureLayoutFor, figureRoles } from './figure-guess.ts'
import { guessImport, type ImportGuess, type Look, type Picture } from './import-looks.ts'
import { PaperRow } from './paper-row.ts'
import { type Area, SheetView } from './sheet-view.ts'
import {
  cellOrigin,
  colliderBound,
  figureAnimations,
  gridDimensions,
  isUsableGrid,
  otherGuesses,
  type SheetSlicing,
  slugifySpriteSetName,
  type SpriteGrid,
  walkFrameMs,
} from './sprite-set-import.model.ts'

import Template from './sprite-set-import-dialog.blp'
import { enterPressesBlue } from '../common/enter-presses.ts'
import { calmNumberRow } from '../common/number-row.ts'
import { fillPlaceholders } from '../../utils/placeholders.ts'

// Referenced by name in the template — ensure the gtypes exist before it parses.
GObject.type_ensure(SheetView.$gtype)
GObject.type_ensure(CollisionPreview.$gtype)
GObject.type_ensure(DrawingSizeRow.$gtype)
GObject.type_ensure(PaperRow.$gtype)

/** The walking figure is shown towards each of these, in this order. */
const WALK_DIRECTIONS: ReadonlyArray<readonly [DirectionRole, string]> = [
  ['down', 'go-down-symbolic'],
  ['left', 'go-previous-symbolic'],
  ['up', 'go-up-symbolic'],
  ['right', 'go-next-symbolic'],
]
/** Cells smaller than this on screen would run together under their lines. */
const MIN_SHOWN_CELL = 14
const PICTURE_HEIGHT = 240
const THUMBNAIL_SIZE = 80
/** A thumbnail shows this many cells of the biggest guess, so all are compared on the same corner. */
const THUMBNAIL_CELLS = 3

/** Typed digits count after this pause: "10" on the way to "1080" is no size to cut by. */
const TYPING_PAUSE_MS = 400

/** The largest edge a picture may be cut at by hand while it is smaller itself. */
const MAX_CELL = 1024
/** What {@link SpriteSetImportDialog} hands back on "Import". */
export interface SpriteSetImportResult {
  /** Fully-assembled sprite-set descriptor (provisional id; the caller may rename). */
  data: SpriteSetData
  /** Absolute path of the source image the user picked — the caller copies it into the project. */
  sourcePath: string
  /** A picture changed on the way in, as PNG: this goes into the project instead of the file. */
  image?: Uint8Array
}

/**
 * Typed view of the signals {@link SpriteSetImportDialog} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface SpriteSetImportDialogSignals extends Adw.Dialog.SignalSignatures {
  'spriteset-imported': (result: SpriteSetImportResult) => void
}

/**
 * Dialog for importing a sprite sheet into the project. The user picks
 * a PNG and sees it with the lines it is cut along: the guess first, the
 * other guesses as small pictures, the numbers in a folded row. A walking
 * figure walks here as it will in the game. One collision box applies to
 * every sprite of a character sheet.
 *
 * Presentation-only: it loads the picked image into a `Gdk.Texture`
 * for the preview, but doesn't copy files or touch the project. On
 * "Import" it emits `spriteset-imported` with the assembled
 * {@link SpriteSetData} + the source path; the host controller does the
 * file copy + project registration (mirrors how {@link AddAnimationDialog}
 * emits data the cast controller persists).
 *
 * Responsive: ≥720sp puts the settings column beside the picture; narrower
 * stacks them and libadwaita presents the dialog as a bottom sheet.
 */
export class SpriteSetImportDialog extends Adw.Dialog {
  declare _cancel_button: Gtk.Button
  declare _import_button: Gtk.Button
  declare _name_row: Adw.EntryRow
  declare _file_row: Adw.ActionRow
  declare _choose_button: Gtk.Button
  declare _more_row: Adw.ButtonRow
  declare _width_row: Adw.SpinRow
  declare _height_row: Adw.SpinRow
  declare _spacing_row: Adw.SpinRow
  declare _margin_row: Adw.SpinRow
  declare _paper_row: PaperRow
  declare _size_row: DrawingSizeRow
  declare _hand_row: Adw.ExpanderRow
  declare _collision_row: Adw.SwitchRow
  declare _collider_x_row: Adw.SpinRow
  declare _collider_y_row: Adw.SpinRow
  declare _collider_w_row: Adw.SpinRow
  declare _collider_h_row: Adw.SpinRow
  declare _collision_group: Adw.PreferencesGroup
  declare _collision_preview: CollisionPreview
  declare _first_choose_button: Gtk.Button
  declare _settings_column: Gtk.Box
  declare _unreadable_label: Gtk.Label
  declare _sheet_view: SheetView
  declare _summary_label: Gtk.Label
  declare _doubt_label: Gtk.Label
  declare _walk_box: Gtk.Box
  declare _walk_row: Gtk.Box
  declare _turn_button: Gtk.Button
  declare _others_box: Gtk.Box
  declare _others_row: Gtk.Box

  /** What the chosen files are taken for. */
  private _look: Look | null = null
  /** What somebody said about the paper; until then it goes from a drawing and stays on a sheet. */
  private _paperGoes: boolean | null = null
  private _files: readonly { readonly path: string; readonly file: PictureFile }[] = []
  private _hero: StandingFigure | null = null
  /** Somebody said how large; pixel art keeps its own size until then. */
  private _sizeChosen = false
  private _imageName = _('No file chosen')
  /** The name taken from the file, so the next file may replace it. */
  private _seededName = ''
  private _guesses: readonly ImportGuess[] = []
  /** How many times "It looks the wrong way" was pressed. */
  private _turns = 0
  private _walkViews: SheetView[] = []
  private _walkStep = 0
  private _walkTimer = 0
  private _shown = false
  private _typingTimer = 0
  /** The user typed a size: a guess must not replace it. */
  private _handSized = false
  /** Guard so programmatic spin updates don't re-trigger their own handlers. */
  private _syncing = false
  // What's being imported. Drives the title, wording, and whether the
  // shared-collision section is shown: a character sprite sheet shares
  // ONE collision box across its frames; a tileset's collision is
  // per-tile (set later in the Tiles inspector), so it has no box here.
  private _kind: SpriteSetKind = 'character'
  private _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgSpriteSetImportDialog',
        Template,
        InternalChildren: [
          'cancel_button',
          'import_button',
          'name_row',
          'file_row',
          'choose_button',
          'more_row',
          'width_row',
          'height_row',
          'spacing_row',
          'margin_row',
          'paper_row',
          'size_row',
          'hand_row',
          'collision_row',
          'collider_x_row',
          'collider_y_row',
          'collider_w_row',
          'collider_h_row',
          'collision_group',
          'collision_preview',
          'first_choose_button',
          'settings_column',
          'unreadable_label',
          'sheet_view',
          'summary_label',
          'doubt_label',
          'walk_box',
          'walk_row',
          'turn_button',
          'others_box',
          'others_row',
        ],
        Properties: {
          'image-name': GObject.ParamSpec.string(
            'image-name',
            'Image Name',
            'Basename of the chosen image, shown in the file row subtitle',
            GObject.ParamFlags.READWRITE,
            'No file chosen',
          ),
        },
        Signals: {
          'spriteset-imported': { param_types: [GObject.TYPE_JSOBJECT] },
        },
      },
      SpriteSetImportDialog,
    )
  }

  declare connect: GObject.SignalMethods<this, SpriteSetImportDialogSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, SpriteSetImportDialogSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, SpriteSetImportDialogSignals>['emit']

  constructor() {
    super()
    enterPressesBlue(this, (focus) => this._takeNumber(focus))
    calmNumberRow(this._width_row)
    calmNumberRow(this._height_row)
    calmNumberRow(this._spacing_row)
    calmNumberRow(this._margin_row)
    calmNumberRow(this._collider_x_row)
    calmNumberRow(this._collider_y_row)
    calmNumberRow(this._collider_w_row)
    calmNumberRow(this._collider_h_row)
    this._sheet_view.setLimits(PICTURE_HEIGHT, MIN_SHOWN_CELL)
    this._buildWalkViews()
    this._applyKind()
    this._refreshValidity()
  }

  vfunc_map(): void {
    super.vfunc_map?.()
    this._shown = true
    this._wireButtons()
    this._wireInputs()
    this._refreshWalk()
  }

  vfunc_unmap(): void {
    this._shown = false
    this._stopWalking()
    this._stopTyping()
    this._signals.disconnectAll()
    super.vfunc_unmap?.()
  }

  /** What's being imported. Callers set this to tailor the dialog to its domain. */
  get kind(): SpriteSetKind {
    return this._kind
  }

  set kind(value: SpriteSetKind) {
    if (this._kind === value) return
    this._kind = value
    this._applyKind()
  }

  /** Who a drawing is compared with. */
  set hero(value: StandingFigure | null) {
    this._hero = value
    this._refreshSize()
  }

  /**
   * Tailor the (shared) dialog to its kind: title, and no shared collision
   * box for tilesets (their collision is per tile, set after import).
   */
  private _applyKind(): void {
    const isCharacter = this._kind === 'character'
    this.set_title(isCharacter ? _('New figure') : _('New tiles'))
    this._collision_group.set_visible(isCharacter)
    this._more_row.set_visible(isCharacter)
    this._refresh()
  }

  get imageName(): string {
    return this._imageName ?? _('No file chosen')
  }

  set imageName(value: string) {
    if (this._imageName === value) return
    this._imageName = value
    this.notify('image-name')
  }

  private _wireButtons(): void {
    this._signals.connect(this._cancel_button, 'clicked', () => this.close())
    this._signals.connect(this._import_button, 'clicked', () => {
      const result = this._buildResult()
      if (!result) return
      this.emit('spriteset-imported', result)
      this.close()
    })
    this._signals.connect(this._choose_button, 'clicked', () => void this._chooseImage())
    this._signals.connect(this._more_row, 'activated', () => void this._chooseImage(true))
    this._signals.connect(this._first_choose_button, 'clicked', () => void this._chooseImage())
    // Not the dialog's `focus-widget`: that is asked before the page is laid out,
    // and then nothing in here has the keyboard, so Escape and Enter are lost.
    this._signals.connect(this._first_choose_button, 'map', () => this._first_choose_button.grab_focus())
    this._signals.connect(this._turn_button, 'clicked', () => {
      this._turns++
      this._refreshWalk()
    })
  }

  private _wireInputs(): void {
    this._signals.connect(this._name_row, 'changed', () => this._refreshValidity())
    this._signals.connect(this._size_row, 'size-chosen', () => {
      this._sizeChosen = true
    })
    this._signals.connect(this._paper_row, 'answered', (_row: PaperRow, goes: boolean) => {
      this._paperGoes = goes
      this._refresh()
    })
    const onSizeChanged = () => {
      if (this._syncing) return
      this._handSized = true
      this._refitCollider()
      this._refresh()
    }
    for (const row of [this._width_row, this._height_row, this._spacing_row, this._margin_row]) {
      this._signals.connect(row, 'notify::value', onSizeChanged)
      this._signals.connect(row, 'changed', () => this._readTyped(row))
    }

    const onColliderChanged = () => {
      if (this._syncing) return
      this._refreshPreview()
    }
    this._signals.connect(this._collision_row, 'notify::active', onColliderChanged)
    for (const row of [this._collider_x_row, this._collider_y_row, this._collider_w_row, this._collider_h_row]) {
      this._signals.connect(row, 'notify::value', onColliderChanged)
    }
  }

  /** Show what a typed number does to the picture without waiting for the field to be left. */
  private _readTyped(row: Adw.SpinRow): void {
    this._stopTyping()
    if (this._syncing || !/^\d+$/.test(row.get_text()) || Number(row.get_text()) === row.get_value()) return
    this._typingTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TYPING_PAUSE_MS, () => {
      this._typingTimer = 0
      row.update()
      return GLib.SOURCE_REMOVE
    })
  }

  private _stopTyping(): void {
    if (this._typingTimer === 0) return
    GLib.Source.remove(this._typingTimer)
    this._typingTimer = 0
  }

  /** Enter in a number only takes it: what it does to the picture is to be seen before the next Enter imports. */
  private _takeNumber(focus: Gtk.Widget): boolean {
    const row = focus.get_ancestor(Adw.SpinRow.$gtype) as Adw.SpinRow | null
    if (!row) return false
    row.update()
    this._import_button.grab_focus()
    return true
  }

  /** Ask for the file at once; the window opens when there is a picture to look at, and not at all when nobody chose one. */
  chooseFirst(parent: Gtk.Widget): void {
    // Whoever it is for is there already: no new figure comes of it.
    this.set_title(_('Own picture'))
    void this._chooseImage(false, parent.get_root() as Gtk.Window | null).then((isLoaded) => {
      if (isLoaded) this.present(parent)
    })
  }

  /** Ask for the picture, or for all pictures of a figure. With `isMore` they come behind those that are here. */
  private async _chooseImage(isMore = false, parent = this.get_root() as Gtk.Window | null): Promise<boolean> {
    const isMany = this._kind === 'character'
    const title = isMany ? _('Choose drawings') : _('Choose a picture')
    const paths = await choosePictures(parent, { title, isMany })
    return paths.length > 0 && this._loadImages(paths, isMore)
  }

  /** `false` when none of them can be read; what was chosen before stays then. */
  private _loadImages(paths: readonly string[], isMore = false): boolean {
    const files = paths.flatMap((path) => {
      const file = readPictureFile(path)
      return file ? [{ path, file }] : []
    })
    this._unreadable_label.set_visible(files.length < paths.length)
    if (files.length === 0) return false
    this._files = isMore ? [...this._files, ...files] : files
    this._guesses = guessImport(
      this._files.map(({ file }) => file),
      this._kind,
    )
    const [best] = this._guesses
    this._look = best.look
    this._paperGoes = null
    const names = this._files.map(({ path }) => GLib.path_get_basename(path))
    this.imageName = names.join(', ')
    // Seed the name from the filename (sans extension) unless one was typed.
    const name = this._name_row.get_text()
    if (name.trim().length === 0 || name === this._seededName) {
      this._seededName = sharedName(names.map((file) => file.replace(/\.[^.]+$/, '')))
      this._name_row.set_text(this._seededName)
    }
    this._turns = 0
    this._sizeChosen = false
    // A width typed for one picture says nothing about several.
    if (this._files.length > 1) this._handSized = false
    this._fitNumbers()
    if (!this._handSized) {
      this._setSlicing(best.slicing)
      this._hand_row.set_expanded(!best.sure)
    }
    // Reset the collider to the full cell on a fresh image.
    this._resetColliderToCell()
    const first = this._first_choose_button.get_visible()
    this._first_choose_button.set_visible(false)
    this._settings_column.set_visible(true)
    this._refresh()
    // The button that had the focus is gone: Enter now takes the guess.
    if (first) {
      this.set_focus(this._import_button)
      this._import_button.grab_focus()
    }
    return true
  }

  /** The numbers go up to the size of the picture. */
  private _fitNumbers(): void {
    const { width = 0, height = 0 } = this._look?.picked.pixels ?? {}
    this._width_row.get_adjustment().set_upper(Math.max(MAX_CELL, width))
    this._height_row.get_adjustment().set_upper(Math.max(MAX_CELL, height))
  }

  private get _isPaperGone(): boolean {
    return !!this._look?.cut && (this._paperGoes ?? this._look.isDrawn)
  }

  /** The picture as it goes into the project. */
  private get _picture(): Picture | null {
    return (this._isPaperGone ? this._look?.cut : this._look?.picked) ?? null
  }

  private get _texture(): Gdk.Texture | null {
    return this._picture?.texture ?? null
  }

  /** Write a guess into the size fields without counting it as typed. */
  private _setSlicing(slicing: Required<SheetSlicing>): void {
    this._syncing = true
    this._width_row.set_value(slicing.spriteWidth)
    this._height_row.set_value(slicing.spriteHeight)
    this._spacing_row.set_value(slicing.spacing)
    this._margin_row.set_value(slicing.margin)
    this._syncing = false
  }

  /** One of the small pictures was tapped. */
  private _take({ look, slicing }: ImportGuess): void {
    this._handSized = false
    this._turns = 0
    this._look = look
    this._fitNumbers()
    this._setSlicing(slicing)
    this._resetColliderToCell()
    this._refresh()
  }

  private get _spriteWidth(): number {
    return Math.max(1, Math.round(this._width_row.get_value()))
  }

  private get _spriteHeight(): number {
    return Math.max(1, Math.round(this._height_row.get_value()))
  }

  private get _spacing(): number {
    return Math.max(0, Math.round(this._spacing_row.get_value()))
  }

  private get _margin(): number {
    return Math.max(0, Math.round(this._margin_row.get_value()))
  }

  /** The slicing rule the whole dialog reads: cell size plus both gutters. */
  private _slicing(): Required<SheetSlicing> {
    return {
      spriteWidth: this._spriteWidth,
      spriteHeight: this._spriteHeight,
      spacing: this._spacing,
      margin: this._margin,
    }
  }

  /** How the current image divides at the chosen sprite size. */
  private _grid(): SpriteGrid {
    if (!this._look) return { columns: 0, rows: 0 }
    const { width, height } = this._look.picked.pixels
    return gridDimensions(width, height, this._slicing())
  }

  /** Redraw everything that hangs off the picture and the size. */
  private _refresh(): void {
    this._refreshPaper()
    this._refreshPicture()
    this._refreshSize()
    this._refreshOthers()
    this._refreshWalk()
    this._refreshPreview()
    this._refreshValidity()
  }

  private _refreshPaper(): void {
    const { picked, cut } = this._look ?? {}
    this._paper_row.set_visible(!!cut)
    if (picked && cut) this._paper_row.setPictures(picked.texture, cut.texture)
    this._paper_row.goes = this._isPaperGone
  }

  private _refreshPicture(): void {
    const texture = this._texture
    const grid = this._grid()
    const usable = texture !== null && isUsableGrid(grid)
    this._sheet_view.set_visible(texture !== null)
    // White on a white page would look the same with and without its paper.
    if (this._isPaperGone) this._sheet_view.add_css_class('paper-ground')
    else this._sheet_view.remove_css_class('paper-ground')
    this._sheet_view.setPicture(texture, null, usable ? this._slicing() : null)
    this._summary_label.set_visible(texture !== null)
    this._summary_label.set_label(usable ? this._summary(grid) : _('The size is bigger than the picture'))
    const current = JSON.stringify(this._slicing())
    const doubted = this._guesses.some(({ slicing, sure }) => !sure && JSON.stringify(slicing) === current)
    this._doubt_label.set_visible(!this._handSized && doubted)
    this._doubt_label.set_label(_('Not sure. Do the lines fit the pictures?'))
  }

  /** "24 × 12 tiles, 16 px each". */
  private _summary(grid: SpriteGrid): string {
    if (this._isWhole()) return _('One drawing')
    if (this._look?.isDrawn) return drawnCaption(grid)
    const count = grid.columns * grid.rows
    const text =
      this._kind === 'character'
        ? ngettext('%s × %s picture, %s pixels each', '%s × %s pictures, %s pixels each', count)
        : ngettext('%s × %s tile, %s pixels each', '%s × %s tiles, %s pixels each', count)
    return text
      .replace('%s', String(grid.columns))
      .replace('%s', String(grid.rows))
      .replace('%s', () => sizeText(this._slicing()))
  }

  /** One figure fills the whole picture. */
  private _isWhole(): boolean {
    const { columns, rows } = this._grid()
    const { spriteWidth, spriteHeight } = this._slicing()
    if (this._kind !== 'character' || columns * rows !== 1) return false
    const { width, height } = this._look?.picked.pixels ?? {}
    return spriteWidth === width && spriteHeight === height
  }

  /** Drawn by hand, as one picture or cut into several: it has no collision box. */
  private _isDrawing(): boolean {
    return this._isWhole() || (this._look?.isDrawn ?? false)
  }

  /** A drawing stands on its feet: the air under them goes, but the edge of pixel art stays as it was made. */
  private _isTrimmed(): boolean {
    return this._isDrawing() && (this._isPaperGone || isLargePicture(this._spriteWidth, this._spriteHeight))
  }

  /** The part of the picture that will stand on the map: a drawing without the air around it, else one cell. */
  private _standing(): Area {
    const slicing = this._slicing()
    const { spriteWidth: width, spriteHeight: height, margin } = slicing
    const picture = this._picture
    if (!picture || !this._isTrimmed()) return { x: margin, y: margin, width, height }
    const area = drawnArea(picture.pixels, slicing)
    return { ...area, x: area.x + margin, y: area.y + margin }
  }

  private _refreshSize(): void {
    const isDrawing = this._isDrawing()
    const isLarge = isLargePicture(this._spriteWidth, this._spriteHeight)
    const asks = this._kind === 'character' && isUsableGrid(this._grid()) && (isDrawing || isLarge)
    this._size_row.set_visible(asks)
    this._collision_group.set_visible(this._kind === 'character' && !isDrawing)
    if (!asks || !this._texture) return
    const area = this._standing()
    const drawnHeight = isLarge ? undefined : area.height
    this._size_row.setPicture(
      { texture: this._texture, area, worldHeight: drawnHeight, drawnHeight, hero: this._hero },
      this._sizeChosen,
    )
  }

  private _refreshOthers(): void {
    discardChildren(this._others_row)
    const texture = this._texture
    const picked = this._look?.picked
    const others = otherGuesses(this._guesses, this._slicing(), ({ look }) => look.picked !== picked)
    this._others_box.set_visible(others.length > 0)
    if (!texture) return
    const isCharacter = this._kind === 'character'
    const cells = [this._slicing(), ...others.map(({ slicing }) => slicing)]
    const corner = Math.max(...cells.map((s) => Math.max(s.spriteWidth, s.spriteHeight))) * THUMBNAIL_CELLS
    // A figure sheet is small enough to be shown whole.
    const area = isCharacter
      ? null
      : { x: 0, y: 0, width: Math.min(corner, texture.get_width()), height: Math.min(corner, texture.get_height()) }
    for (const guess of others) {
      const { look, slicing } = guess
      const view = new SheetView({ width_request: THUMBNAIL_SIZE })
      view.setLimits(THUMBNAIL_SIZE)
      const { texture: shown, pixels } = (this._isPaperGone && look.cut) || look.picked
      view.setPicture(shown, area, slicing)
      const grid = gridDimensions(pixels.width, pixels.height, slicing)
      // Name the gap when it is all that tells two guesses of one size apart.
      const gapped = slicing.spacing > 0 || slicing.spacing !== this._slicing().spacing
      const spaced = gapped ? fillPlaceholders(_('%s pixels, %s apart'), sizeText(slicing), slicing.spacing) : null
      const caption = isCharacter
        ? look.isDrawn
          ? drawnCaption(grid)
          : grid.columns * grid.rows === 1
            ? _('One picture')
            : gridCaption(grid, slicing.spacing)
        : (spaced ?? _('%s pixels').replace('%s', () => sizeText(slicing)))
      const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 })
      box.append(view)
      box.append(new Gtk.Label({ label: caption, wrap: true, css_classes: ['caption'] }))
      const button = new Gtk.Button({ child: box, css_classes: ['flat'] })
      button.update_property([Gtk.AccessibleProperty.LABEL], [caption])
      signalsOf(button).connect(button, 'clicked', () => {
        this._take(guess)
        // The tapped button is gone with the redraw.
        this._hand_row.grab_focus()
      })
      this._others_row.append(button)
    }
  }

  private _buildWalkViews(): void {
    for (const [, icon] of WALK_DIRECTIONS) {
      const view = new SheetView({ width_request: 64, css_classes: ['card'] })
      view.setLimits(96)
      this._walkViews.push(view)
      const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 })
      box.append(view)
      box.append(new Gtk.Image({ icon_name: icon }))
      this._walk_row.append(box)
    }
  }

  /** The cells of the figure as the picture is cut now, or `null` for anything else. */
  private _figure(): { roles: FigureRoles; turnable: boolean } | null {
    if (this._kind !== 'character' || !this._texture) return null
    const grid = this._grid()
    const found = figureLayoutFor(grid.columns, grid.rows)
    if (!found) return null
    const start = FIGURE_ORDERS.indexOf(found.order)
    const order = FIGURE_ORDERS[(start + this._turns) % FIGURE_ORDERS.length]
    const roles = figureRoles(found.layout, order, grid.columns)
    // Rows mean nothing when every direction has the same pictures.
    const turnable = roles['walk-down'][0] !== roles['walk-up'][0]
    return { roles, turnable }
  }

  private _refreshWalk(): void {
    const figure = this._figure()
    const walks = figure !== null && figure.roles['walk-down'].length > 1
    this._walk_box.set_visible(walks)
    this._turn_button.set_visible(figure?.turnable ?? false)
    this._stopWalking()
    if (!walks) return
    this._drawWalkStep()
    if (!this._shown) return
    const pause = walkFrameMs(figure.roles['walk-down'].length)
    this._walkTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, pause, () => {
      this._walkStep++
      this._drawWalkStep()
      return GLib.SOURCE_CONTINUE
    })
  }

  private _drawWalkStep(): void {
    const figure = this._figure()
    if (!figure) return
    const grid = this._grid()
    WALK_DIRECTIONS.forEach(([direction], i) => {
      const cells = figure.roles[`walk-${direction}`]
      const [x, y] = cellOrigin(cells[this._walkStep % cells.length], grid, this._slicing())
      const area = { x, y, width: this._spriteWidth, height: this._spriteHeight }
      this._walkViews[i].setPicture(this._texture, area, null)
    })
  }

  private _stopWalking(): void {
    if (this._walkTimer === 0) return
    GLib.Source.remove(this._walkTimer)
    this._walkTimer = 0
  }

  /** Push the collider and a standing cell into the zoomed preview. */
  private _refreshPreview(): void {
    const grid = this._grid()
    if (!this._texture || !isUsableGrid(grid)) {
      this._collision_preview.setCell(null, 0, 0, this._spriteWidth, this._spriteHeight)
      return
    }
    const standing = this._figure()?.roles['idle-down'][0] ?? 0
    const [x, y] = cellOrigin(standing, grid, this._slicing())
    this._collision_preview.setCell(this._texture, x, y, this._spriteWidth, this._spriteHeight)
    this._collision_preview.setCollider(
      Math.round(this._collider_x_row.get_value()),
      Math.round(this._collider_y_row.get_value()),
      Math.round(this._collider_w_row.get_value()),
      Math.round(this._collider_h_row.get_value()),
      // Tilesets have no shared collider, so never draw one in the preview.
      this._collision_row.get_active() && this._kind === 'character',
    )
  }

  /** Set the collider to cover the whole cell + sync the spin upper bounds. */
  private _resetColliderToCell(): void {
    const w = this._spriteWidth
    const h = this._spriteHeight
    this._syncColliderSpins([0, 0, w, h])
  }

  /** Clamp the existing collider to a (possibly resized) cell. */
  private _refitCollider(): void {
    const w = this._spriteWidth
    const h = this._spriteHeight
    this._syncColliderSpins([
      Math.min(this._collider_x_row.get_value(), w - 1),
      Math.min(this._collider_y_row.get_value(), h - 1),
      Math.min(this._collider_w_row.get_value(), w),
      Math.min(this._collider_h_row.get_value(), h),
    ])
  }

  /** Write `[x, y, w, h]` into the collider spins, bounded by the cell size. */
  private _syncColliderSpins(values: [number, number, number, number]): void {
    this._syncing = true
    const w = this._spriteWidth
    const h = this._spriteHeight
    const rows: Array<[Adw.SpinRow, number, number]> = [
      [this._collider_x_row, values[0], w],
      [this._collider_y_row, values[1], h],
      [this._collider_w_row, values[2], w],
      [this._collider_h_row, values[3], h],
    ]
    for (const [row, value, upper] of rows) {
      const bound = colliderBound(value, upper)
      const adjustment = row.get_adjustment()
      adjustment.set_upper(bound.upper)
      row.set_value(Math.max(adjustment.get_lower(), bound.value))
    }
    this._syncing = false
  }

  private _refreshValidity(): void {
    const hasImage = this._texture !== null
    const hasName = this._name_row.get_text().trim().length > 0
    this._import_button.set_sensitive(hasImage && hasName && isUsableGrid(this._grid()))
  }

  /** Assemble the descriptor the "Import" button hands out. */
  private _buildSpriteSetData(grid: SpriteGrid): SpriteSetData {
    const id = slugifySpriteSetName(this._name_row.get_text())
    // Tilesets carry no shared collider — collision is per-tile.
    const boxed = this._kind === 'character' && !this._isDrawing() && this._collision_row.get_active()
    const collider = boxed ? this._buildCollider() : null
    const figure = this._figure()
    const isLarge = this._kind === 'character' && isLargePicture(this._spriteWidth, this._spriteHeight)
    const sprites: SpriteDataSet[] = []
    for (const cell of iterateSpriteGrid({
      columns: grid.columns,
      rows: grid.rows,
      spriteWidth: this._spriteWidth,
      spriteHeight: this._spriteHeight,
      spacing: this._spacing,
      margin: this._margin,
    } as SpriteSetData)) {
      const sprite: SpriteDataSet = { id: cell.index, col: cell.col, row: cell.row }
      if (collider) sprite.colliders = [collider]
      sprites.push(sprite)
    }
    return {
      version: '1.0.0',
      id,
      name: this._name_row.get_text().trim() || id,
      kind: this._kind,
      image: { id: 'main', path: `${id}.png`, type: 'image' },
      spriteWidth: this._spriteWidth,
      spriteHeight: this._spriteHeight,
      columns: grid.columns,
      rows: grid.rows,
      margin: this._margin,
      spacing: this._spacing,
      sprites,
      ...(this._sizeChosen || isLarge ? { worldHeight: this._size_row.worldHeight } : {}),
      ...(figure ? { characterAnimations: figureAnimations(figure.roles) } : {}),
    }
  }

  private _buildCollider() {
    return {
      type: 'rectangle' as const,
      width: Math.round(this._collider_w_row.get_value()),
      height: Math.round(this._collider_h_row.get_value()),
      offset: {
        x: Math.round(this._collider_x_row.get_value()),
        y: Math.round(this._collider_y_row.get_value()),
      },
    }
  }

  private _buildResult(): SpriteSetImportResult | null {
    const grid = this._grid()
    const picture = this._picture
    if (!picture || !this._look || !isUsableGrid(grid)) return null
    const data = this._buildSpriteSetData(grid)
    const [{ path: sourcePath }] = this._files
    if (this._isTrimmed()) {
      const { picture: small, width, height } = tidySheet(picture.pixels, this._slicing())
      const size = { spriteWidth: width, spriteHeight: height, spacing: 0, margin: 0 }
      return { data: { ...data, ...size }, sourcePath, image: pngOf(textureOf(small)) }
    }
    const isChanged = this._isPaperGone || !this._look.isFile
    return { data, sourcePath, ...(isChanged ? { image: pngOf(picture.texture) } : {}) }
  }
}

/** What the names of the files begin with: "Dog" for "Dog 1" and "Dog 2". */
function sharedName([first, ...others]: readonly string[]): string {
  if (others.length === 0) return first
  const letters = [...first]
  const differs = letters.findIndex((letter, i) => others.some((name) => [...name][i] !== letter))
  const shared = differs < 0 ? first : letters.slice(0, differs).join('')
  return shared.replace(/[\s\d_.()-]+$/, '') || first
}

/** How many figures a drawn page is cut into. */
function drawnCaption({ columns, rows }: SpriteGrid): string {
  const count = columns * rows
  return count === 1 ? _('One drawing') : ngettext('%s picture', '%s pictures', count).replace('%s', String(count))
}

/** "4 × 4", and the gap when there is one: two guesses can count the same. */
function gridCaption({ columns, rows }: SpriteGrid, spacing: number): string {
  if (spacing === 0) return `${columns} × ${rows}`
  return _('%s × %s, %s pixels apart')
    .replace('%s', String(columns))
    .replace('%s', String(rows))
    .replace('%s', String(spacing))
}

/** "16", or "16 × 32" for a cell that is not square. */
function sizeText({ spriteWidth, spriteHeight }: Required<SheetSlicing>): string {
  return spriteWidth === spriteHeight ? String(spriteWidth) : `${spriteWidth} × ${spriteHeight}`
}

GObject.type_ensure(SpriteSetImportDialog.$gtype)
