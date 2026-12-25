import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation, CharacterDefinition } from '@pixelrpg/engine'
import { REQUIRED_ROLES } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import type { GdkSpriteSetResource } from '../../sprite/index.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import { cellAspectOf } from '../editor/tile-palette.geometry.ts'
import { TilePalette } from '../editor/tile-palette.ts'
import {
  type AnimationSpeed,
  freeAnimationName,
  MAX_FRAME_MS,
  MIN_FRAME_MS,
  reservedAnimationNames,
  sheetTileSize,
} from './add-animation-dialog.model.ts'
import { AnimationDraft } from './animation-draft.ts'
import { animationTitle } from './animation-title.ts'
import { OnionSkinPreview } from './onion-skin-preview.ts'
import { SequenceStrip } from './sequence-strip.ts'

import Template from './add-animation-dialog.blp'
import { enterPressesBlue } from '../common/enter-presses.ts'
import { calmNumberRow } from '../common/number-row.ts'

GObject.type_ensure(TilePalette.$gtype)
GObject.type_ensure(OnionSkinPreview.$gtype)
GObject.type_ensure(SequenceStrip.$gtype)

/**
 * Typed view of the signals {@link AddAnimationDialog} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface AddAnimationDialogSignals extends Adw.Dialog.SignalSignatures {
  'animation-created': (animation: CharacterAnimation) => void
  'animation-edited': (animationId: string, animation: CharacterAnimation) => void
}

/** What a tap on the sheet does. */
type SheetUse = 'add' | 'swap'

/**
 * The animation editor: the figure, the strip of its pictures, and what
 * can be done with the selected one.
 *
 * All edits go through one {@link AnimationDraft}; after each of them the
 * dialog shows the draft again ({@link _refresh}). Nothing reaches the
 * project before Save, and Save says nothing when nothing changed: every
 * write is broadcast as the whole sheet, over whatever a peer just did.
 *
 * Emits `animation-created` for a new custom animation and
 * `animation-edited` for one that was opened, an empty role included.
 */
export class AddAnimationDialog extends Adw.Dialog {
  declare _split: Adw.NavigationSplitView
  declare _edit_page: Adw.NavigationPage
  declare _sheet_page: Adw.NavigationPage
  declare _cancel_button: Gtk.Button
  declare _save_button: Gtk.Button
  declare _name_group: Adw.PreferencesGroup
  declare _name_row: Adw.EntryRow
  declare _onion_preview: OnionSkinPreview
  declare _undo_button: Gtk.Button
  declare _play_button: Gtk.Button
  declare _strip_viewport: Gtk.Viewport
  declare _sequence_strip: SequenceStrip
  declare _empty_hint: Gtk.Label
  declare _action_grid: Gtk.Grid
  declare _shorter_button: Gtk.Button
  declare _longer_button: Gtk.Button
  declare _earlier_button: Gtk.Button
  declare _later_button: Gtk.Button
  declare _copy_button: Gtk.Button
  declare _swap_button: Gtk.Button
  declare _remove_button: Gtk.Button
  declare _speed_box: Gtk.Box
  declare _speed_group: Adw.ToggleGroup
  declare _duration_row: Adw.SpinRow
  declare _duration_adjustment: Gtk.Adjustment
  declare _same_time_row: Adw.ButtonRow
  declare _onion_row: Adw.SwitchRow
  declare _palette: TilePalette

  private _character: CharacterDefinition | null = null
  private _spriteSet: GdkSpriteSetResource | null = null
  private _draft = new AnimationDraft()
  /** Id of the animation that was opened, `null` for a new one. */
  private _editingId: string | null = null
  private _fullView = false
  private _sheetUse: SheetUse = 'add'
  private _playing = true
  /** The picture the figure shows. */
  private _shown = 0
  private _timer = 0
  /** The controls are being set from the draft, not by a person. */
  private _syncing = false
  private _signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgAddAnimationDialog',
        Template,
        InternalChildren: [
          'split',
          'edit_page',
          'sheet_page',
          'cancel_button',
          'save_button',
          'name_group',
          'name_row',
          'onion_preview',
          'undo_button',
          'play_button',
          'strip_viewport',
          'sequence_strip',
          'empty_hint',
          'action_grid',
          'shorter_button',
          'longer_button',
          'earlier_button',
          'later_button',
          'copy_button',
          'swap_button',
          'remove_button',
          'speed_box',
          'speed_group',
          'duration_row',
          'duration_adjustment',
          'same_time_row',
          'onion_row',
          'palette',
        ],
        Properties: {
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Whether times in milliseconds and the onion skin are offered',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
        Signals: {
          'animation-created': { param_types: [GObject.TYPE_JSOBJECT] },
          // The ORIGINAL id first: the host finds the entry to replace by
          // it even when the name was changed.
          'animation-edited': { param_types: [GObject.TYPE_STRING, GObject.TYPE_JSOBJECT] },
        },
      },
      AddAnimationDialog,
    )
  }

  declare connect: GObject.SignalMethods<this, AddAnimationDialogSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, AddAnimationDialogSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, AddAnimationDialogSignals>['emit']

  constructor() {
    super()
    enterPressesBlue(this)
    calmNumberRow(this._duration_row)
    this._duration_adjustment.configure(MIN_FRAME_MS, MIN_FRAME_MS, MAX_FRAME_MS, 10, 100, 0)
    this._addUndoKey()
  }

  get fullView(): boolean {
    return this._fullView ?? false
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
    this._syncOnion()
  }

  /**
   * Open the dialog on an animation, or on none to make a new one. A role
   * keeps its name, so it shows no name field.
   */
  setContext(
    character: CharacterDefinition,
    spriteSet: GdkSpriteSetResource | null,
    existingAnimation?: CharacterAnimation,
  ): void {
    this._character = character
    this._spriteSet = spriteSet
    this._editingId = existingAnimation?.id ?? null
    this._draft = new AnimationDraft(existingAnimation ?? null)

    const isRole = (REQUIRED_ROLES as readonly string[]).includes(this._editingId ?? '')
    const title = this._editingId === null ? _('New animation') : animationTitle(this._editingId)
    this.set_title(title)
    this._edit_page.set_title(title)
    this._name_group.set_visible(!isRole)
    this._name_row.set_text(this._name())

    this._sequence_strip.setSpriteSet(spriteSet)
    this._palette.tileSize = sheetTileSize(cellAspectOf(spriteSet?.spriteSheet?.sprites[0]))
    if (spriteSet?.spriteSheet) this._palette.setFromSpriteSheet(spriteSet.spriteSheet)
    else this._palette.setTiles([])
    this._shown = 0
    this._syncOnion()
    this._refresh()
  }

  vfunc_map(): void {
    super.vfunc_map?.()
    this._wireHeader()
    this._wireFigure()
    this._wireStrip()
    this._wireActions()
    this._wireTiming()
    this._wireSheet()
    this._schedule()
    this._sequence_strip.focusSelected()
  }

  vfunc_unmap(): void {
    this._signals.disconnectAll()
    this._stopTimer()
    super.vfunc_unmap?.()
  }

  vfunc_closed(): void {
    this._stopTimer()
    super.vfunc_closed?.()
  }

  private _wireHeader(): void {
    this._signals.connect(this._cancel_button, 'clicked', () => this.close())
    this._signals.connect(this._save_button, 'clicked', () => this._save())
  }

  private _wireFigure(): void {
    this._signals.connect(this._undo_button, 'clicked', () => this._edit(() => this._draft.undo()))
    this._signals.connect(this._play_button, 'clicked', () => this._setPlaying(!this._playing))
    this._signals.connect(this._onion_row, 'notify::active', () => this._syncOnion())
  }

  private _wireStrip(): void {
    const strip = this._sequence_strip
    this._signals.connect(strip, 'picture-selected', (_s: SequenceStrip, index: number) => this._select(index))
    this._signals.connect(strip, 'picture-moved', (_s: SequenceStrip, from: number, gap: number) =>
      this._edit(() => this._draft.move(from, gap)),
    )
    this._signals.connect(strip, 'picture-inserted', (_s: SequenceStrip, gap: number, spriteId: number) =>
      this._edit(() => this._draft.insert(gap, spriteId)),
    )
    this._signals.connect(strip, 'add-requested', () => this._openSheet('add'))
    this._signals.connect(strip, 'remove-requested', () => this._edit(() => this._draft.remove()))
    this._signals.connect(strip, 'play-toggled', () => this._setPlaying(!this._playing))
  }

  private _wireActions(): void {
    const edits: [Gtk.Button, () => boolean][] = [
      [this._shorter_button, () => this._draft.nudge(-1)],
      [this._longer_button, () => this._draft.nudge(1)],
      [this._earlier_button, () => this._draft.shift(-1)],
      [this._later_button, () => this._draft.shift(1)],
      [this._copy_button, () => this._draft.copy()],
      [this._remove_button, () => this._draft.remove()],
    ]
    for (const [button, edit] of edits) this._signals.connect(button, 'clicked', () => this._edit(edit))
    this._signals.connect(this._swap_button, 'clicked', () => this._openSheet('swap'))
  }

  private _wireTiming(): void {
    this._signals.connect(this._speed_group, 'notify::active-name', () => {
      const speed = this._speed_group.get_active_name() as AnimationSpeed | null
      if (speed) this._edit(() => this._draft.setSpeed(speed))
    })
    this._signals.connect(this._duration_adjustment, 'value-changed', () => {
      this._edit(() => this._draft.setDuration(this._draft.selected, Math.round(this._duration_adjustment.value)))
    })
    this._signals.connect(this._same_time_row, 'activated', () => {
      const time = this._draft.selectedFrame?.duration
      if (time !== undefined) this._edit(() => this._draft.setAllDurations(time))
    })
  }

  private _wireSheet(): void {
    this._signals.connect(this._palette, 'tile-selected', (_p: TilePalette, spriteId: number) => this._pick(spriteId))
    this._signals.connect(this._palette, 'tile-drag-started', (_p: TilePalette, spriteId: number) =>
      this._sequence_strip.armInsert(spriteId),
    )
    this._signals.connect(this._palette, 'tile-drag-ended', () => this._sequence_strip.disarm())
    // Going back without a pick must not leave the next tap swapping.
    this._signals.connect(this._split, 'notify::show-content', () => {
      if (!this._split.get_show_content()) this._useSheetTo('add')
    })
  }

  /** Ctrl+Z belongs to this dialog while it is open, with or without a step left. */
  private _addUndoKey(): void {
    const keys = new Gtk.ShortcutController()
    keys.add_shortcut(
      new Gtk.Shortcut({
        trigger: Gtk.ShortcutTrigger.parse_string('<Primary>z'),
        action: Gtk.CallbackAction.new(() => {
          this._edit(() => this._draft.undo())
          // Passed on, it would undo something on the map behind the dialog.
          return true
        }),
      }),
    )
    this.add_controller(keys)
  }

  /** Run one edit of the draft and show what it left behind. */
  private _edit(change: () => boolean): void {
    if (this._syncing) return
    const changed = change()
    // A control that asked for something impossible goes back, too.
    if (changed && !this._playing) this._shown = this._draft.selected
    this._refresh()
  }

  /** Select a picture and stop on it: it is what the person wants to look at. */
  private _select(index: number): void {
    this._draft.select(index)
    this._shown = this._draft.selected
    this._setPlaying(false)
    this._refresh()
  }

  private _openSheet(use: SheetUse): void {
    this._useSheetTo(use)
    this._split.set_show_content(true)
    // With the keyboard the next step is on the sheet, far from this button.
    this._palette.child_focus(Gtk.DirectionType.TAB_FORWARD)
  }

  private _useSheetTo(use: SheetUse): void {
    this._sheetUse = use
    this._sheet_page.set_title(use === 'swap' ? _('Swap picture') : _('Add a picture'))
    const current = this._draft.selectedFrame
    if (use === 'swap' && current) this._palette.selectTile(current.spriteId)
    else this._palette.clearSelection()
  }

  private _pick(spriteId: number): void {
    const use = this._sheetUse
    this._edit(() => (use === 'swap' ? this._draft.swap(spriteId) : this._draft.append(spriteId)))
    this._useSheetTo('add')
    this._split.set_show_content(false)
    this._sequence_strip.focusSelected()
  }

  /** Show the draft: the strip, the figure, and what can be done now. */
  private _refresh(): void {
    const { frames, selected, selectedFrame, durations } = this._draft
    this._syncing = true
    this._sequence_strip.setFrames(frames)
    this._sequence_strip.select(selected)
    this._onion_preview.setFrames(
      frames.map((f) => this._spriteSet?.getSprite(f.spriteId)?.createPaintable({ keepAspectRatio: true }) ?? null),
    )
    this._empty_hint.set_visible(!selectedFrame)
    this._action_grid.set_visible(selectedFrame !== null)
    this._undo_button.set_sensitive(this._draft.canUndo)
    this._shorter_button.set_sensitive(this._draft.canNudge(-1))
    this._longer_button.set_sensitive(this._draft.canNudge(1))
    this._earlier_button.set_sensitive(this._draft.canShift(-1))
    this._later_button.set_sensitive(this._draft.canShift(1))
    // One picture has no speed: it stands still at any.
    this._speed_box.set_visible(frames.length > 1)
    this._play_button.set_sensitive(frames.length > 1)
    this._speed_group.set_active_name(this._draft.speed)
    this._duration_row.set_sensitive(selectedFrame !== null)
    this._duration_adjustment.set_value(selectedFrame?.duration ?? MIN_FRAME_MS)
    this._same_time_row.set_sensitive(new Set(durations).size > 1)
    this._syncing = false
    this._save_button.set_sensitive(frames.length > 0)
    this._showSelected()
    this._show(this._shown < frames.length ? this._shown : 0)
    this._schedule()
  }

  /** Bring the selected picture into view once its new size is known. */
  private _showSelected(): void {
    let frames = 0
    this._sequence_strip.add_tick_callback(() => {
      if (++frames < 2) return GLib.SOURCE_CONTINUE
      this._strip_viewport.scroll_to(this._sequence_strip.selectedWidget, null)
      return GLib.SOURCE_REMOVE
    })
  }

  private _syncOnion(): void {
    this._onion_preview.setOnion(this.fullView && this._onion_row.get_active())
  }

  private _setPlaying(playing: boolean): void {
    this._playing = playing
    this._show(this._shown)
    this._schedule()
  }

  private _show(index: number): void {
    this._shown = index
    this._onion_preview.setCurrentIndex(index)
    const playing = this._playing && this._draft.frameCount > 1
    this._play_button.set_icon_name(playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic')
    this._sequence_strip.setPlaying(playing ? index : -1)
  }

  /** Wait out the shown picture's own time, then show the next one. */
  private _schedule(): void {
    this._stopTimer()
    const { durations } = this._draft
    if (!this._playing || durations.length < 2 || !this.get_mapped()) return
    const wait = Math.max(MIN_FRAME_MS, durations[this._shown] ?? MIN_FRAME_MS)
    this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, wait, () => {
      this._timer = 0
      this._show((this._shown + 1) % durations.length)
      this._schedule()
      return GLib.SOURCE_REMOVE
    })
  }

  private _stopTimer(): void {
    if (this._timer === 0) return
    GLib.Source.remove(this._timer)
    this._timer = 0
  }

  /** `typed` as a name nobody has yet; with none typed the one it had, or one for a new animation. */
  private _name(typed = ''): string {
    const known = this._spriteSet?.data?.characterAnimations ?? this._character?.animations ?? []
    const reserved = reservedAnimationNames(REQUIRED_ROLES, known, this._editingId)
    return freeAnimationName(typed, this._editingId ?? _('New animation'), reserved)
  }

  private _save(): void {
    const id = this._name(this._name_row.get_text())
    if (this._draft.frameCount > 0 && this._draft.isChanged(id)) {
      const animation = this._draft.build(id)
      if (this._editingId !== null) this.emit('animation-edited', this._editingId, animation)
      else this.emit('animation-created', animation)
    }
    this.close()
  }
}

GObject.type_ensure(AddAnimationDialog.$gtype)
