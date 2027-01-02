import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation, CharacterDefinition } from '@pixelrpg/engine'
import { ngettext } from 'gettext'

import Template from './cast-inspector.blp'
import { DrawingSizeRow, type PictureSizes } from './drawing-size-row.ts'
import { type FigurePointsHost, presentFigurePoints } from './figure-points-dialog.ts'
import { calmNumberRow, followNumber } from '../common/number-row.ts'
import { ProjectField } from '../common/project-field.ts'
import { GONE_PICTURE_NAME } from '../editor/picture-row.ts'
import { millisecondsOf, secondsDigits, secondsOf } from '../common/seconds.ts'

GObject.type_ensure(DrawingSizeRow.$gtype)

/** A sprite sheet the character can be assigned to. */
export interface CastSheetChoice {
  id: string
  name: string
}

/**
 * Typed view of the signals {@link CastInspector} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface CastInspectorSignals extends Adw.Bin.SignalSignatures {
  'name-changed': (name: string) => void
  'player-changed': (isPlayer: boolean) => void
  'speed-changed': (tilesPerSec: number) => void
  'duration-changed': (durationMs: number) => void
  'sheet-changed': (spriteSetId: string) => void
  'own-picture-requested': () => void
  'sheet-renamed': (name: string) => void
  'edit-appearance-requested': () => void
}

/**
 * Right-pane inspector for the Cast view. Shows the selected
 * character's metadata + the selected animation's duration. Edits
 * are emitted as signals — the host applies the mutation against
 * the project data, then calls `setCharacter` / `setAnimation`
 * again to re-render.
 *
 * Character mode carries two groups, as § 4.4 splits them: **Basics**
 * (name, player toggle, speed in tiles/sec) and **Looks** (the
 * appearance picker and the deep link into that appearance's
 * animations). Sheet mode carries the sheet's name and the selected
 * animation's duration instead.
 */
export class CastInspector extends Adw.Bin {
  declare _basics_group: Adw.PreferencesGroup
  declare _looks_group: Adw.PreferencesGroup
  declare _sheet_group: Adw.PreferencesGroup
  declare _duration_group: Adw.PreferencesGroup
  declare _name_row: Adw.EntryRow
  declare _sheet_row: Adw.ComboRow
  declare _own_picture_row: Adw.ButtonRow
  declare _size_row: DrawingSizeRow
  declare _points_row: Adw.ActionRow
  declare _edit_appearance_row: Adw.ActionRow
  declare _player_row: Adw.SwitchRow
  declare _speed_row: Adw.SpinRow
  declare _sheet_name_row: Adw.EntryRow
  declare _selected_anim_row: Adw.ActionRow
  declare _duration_row: Adw.SpinRow
  /** Set during host-driven refresh so input changes don't loop back. */
  private _silentUpdate = false
  private _fullView = false
  private _characterId = ''
  private readonly _name: ProjectField
  private readonly _sheetName: ProjectField
  private _points: { readonly host: FigurePointsHost; readonly id: string } | null = null
  private _sheetIds: string[] = []
  private _sheetModel = new Gtk.StringList()

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgCastInspector',
        Template,
        InternalChildren: [
          'basics_group',
          'looks_group',
          'sheet_group',
          'duration_group',
          'name_row',
          'sheet_row',
          'own_picture_row',
          'size_row',
          'points_row',
          'edit_appearance_row',
          'player_row',
          'speed_row',
          'sheet_name_row',
          'selected_anim_row',
          'duration_row',
        ],
        Properties: {
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Whether the view tier offers the Graphics chip the appearance row deep-links into',
            GObject.ParamFlags.READWRITE,
            false,
          ),
        },
        Signals: {
          'name-changed': { param_types: [GObject.TYPE_STRING] },
          'player-changed': { param_types: [GObject.TYPE_BOOLEAN] },
          'speed-changed': { param_types: [GObject.TYPE_INT] },
          'duration-changed': { param_types: [GObject.TYPE_INT] },
          'sheet-changed': { param_types: [GObject.TYPE_STRING] },
          'own-picture-requested': {},
          // The sheet's display name was edited (sheet mode). Payload is
          // the new name; the host renames + re-persists the sheet.
          'sheet-renamed': { param_types: [GObject.TYPE_STRING] },
          // The "Edit animations" deep-link row was activated (character
          // mode). The host drills into the appearance's detail page.
          'edit-appearance-requested': {},
        },
      },
      CastInspector,
    )
  }

  declare connect: GObject.SignalMethods<this, CastInspectorSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, CastInspectorSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, CastInspectorSignals>['emit']

  constructor() {
    super()
    this._name = new ProjectField(this._name_row, { isName: true, write: (name) => this.emit('name-changed', name) })
    this._sheetName = new ProjectField(this._sheet_name_row, {
      isName: true,
      write: (name) => this.emit('sheet-renamed', name),
    })
    calmNumberRow(this._speed_row)
    calmNumberRow(this._duration_row)
    this._sheet_row.set_model(this._sheetModel)
    this._wire()
  }

  get fullView(): boolean {
    return this._fullView ?? false
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
  }

  /**
   * `'character'` shows the character's own groups (Basics + Looks) +
   * hides the animation-duration group; `'sheet'` does the inverse. Lets
   * the one widget serve both the Character detail and the Sprite-sheet
   * detail.
   */
  setMode(mode: 'character' | 'sheet'): void {
    this._basics_group.set_visible(mode === 'character')
    this._looks_group.set_visible(mode === 'character')
    this._sheet_group.set_visible(mode === 'sheet')
    this._duration_group.set_visible(mode === 'sheet')
  }

  /**
   * Set the "Edit animations" row's subtitle to the share count —
   * "Used by N characters" tells the user an animation edit affects
   * every character wearing this appearance.
   */
  setAppearanceUsage(count: number): void {
    this._edit_appearance_row.set_subtitle(
      ngettext('Used by %d character', 'Used by %d characters', count).replace('%d', String(count)),
    )
  }

  /** Offer how large the pictures of the character's sheet stand, where that is a question. */
  setSize(sizes: PictureSizes | undefined, spriteSetId: string): void {
    void this._size_row.showSheet(sizes, spriteSetId)
  }

  /** Offer to put the hand and the head of the character's sheet right, where somebody holds things. */
  setPoints(host: FigurePointsHost | undefined, spriteSetId: string): void {
    this._points = host?.isAsked(spriteSetId) ? { host, id: spriteSetId } : null
    this._points_row.set_visible(this._points !== null)
  }

  private async _askPoints(): Promise<void> {
    const asked = this._points
    const figure = await asked?.host.read(asked.id)
    if (!asked || !figure || asked !== this._points) return
    presentFigurePoints(this, figure, {
      save: (from, to) => asked.host.change(asked.id, from, to),
      watch: (tell) => asked.host.watch(asked.id, tell),
    })
  }

  /** Populate the sheet-mode name field (sheet detail). */
  setSheetName(name: string): void {
    this._sheetName.show(name)
  }

  /** Populate the sheet picker + select the character's current sheet. */
  setSheets(choices: CastSheetChoice[], selectedId: string | null): void {
    this._sheetIds = choices.map((c) => c.id)
    this._silentUpdate = true
    try {
      const names = choices.map((c) => c.name)
      const shown = names.map((_name, i) => this._sheetModel.get_string(i))
      // New entries close the list somebody has open.
      if (names.length !== this._sheetModel.get_n_items() || names.some((name, i) => name !== shown[i])) {
        this._sheetModel.splice(0, this._sheetModel.get_n_items(), names)
      }
      const idx = selectedId ? this._sheetIds.indexOf(selectedId) : -1
      // One whose pictures are gone has none of these, and each of them can be picked.
      this._sheet_row.set_selected(idx >= 0 ? idx : Gtk.INVALID_LIST_POSITION)
      this._sheet_row.set_name(selectedId && idx < 0 ? GONE_PICTURE_NAME : '')
    } finally {
      this._silentUpdate = false
    }
  }

  setCharacter(character: CharacterDefinition | null): void {
    this._silentUpdate = true
    try {
      if (character) {
        this._showName(character.id, character.name)
        this._player_row.set_active(character.isPlayer === true)
        const speed = character.speedTilesPerSec ?? 6
        followNumber(this._speed_row, () => this._quietly(() => this._speed_row.set_value(speed)))
      } else {
        this._showName('', '')
        this._player_row.set_active(false)
        this._speed_row.set_value(6)
      }
    } finally {
      this._silentUpdate = false
    }
  }

  /** The name of another character comes in even where the cursor is; the old one's is stored by then. */
  private _showName(id: string, name: string): void {
    if (id === this._characterId) this._name.show(name)
    else this._name.reset(name)
    this._characterId = id
  }

  private _quietly(run: () => void): void {
    const wasSilent = this._silentUpdate
    this._silentUpdate = true
    run()
    this._silentUpdate = wasSilent
  }

  private _showDuration(ms: number): void {
    this._duration_row.set_digits(secondsDigits(ms))
    this._duration_row.set_value(secondsOf(ms))
  }

  setAnimation(animation: CharacterAnimation | null): void {
    this._silentUpdate = true
    try {
      if (animation) {
        this._selected_anim_row.set_subtitle(animation.id)
        // Sheet-mode duration row is a single value; per-frame durations
        // are edited in the timeline editor. Show the first frame's ms.
        this._showDuration(animation.frames[0]?.duration ?? 200)
        this._duration_row.set_sensitive(true)
      } else {
        this._selected_anim_row.set_subtitle('(none selected)')
        this._showDuration(200)
        this._duration_row.set_sensitive(false)
      }
    } finally {
      this._silentUpdate = false
    }
  }

  private _wire(): void {
    this._player_row.connect('notify::active', () => {
      if (this._silentUpdate) return
      this.emit('player-changed', this._player_row.get_active())
    })
    this._speed_row.connect('notify::value', () => {
      if (this._silentUpdate) return
      this.emit('speed-changed', Math.round(this._speed_row.get_value()))
    })
    this._sheet_row.connect('notify::selected', () => {
      if (this._silentUpdate) return
      const idx = this._sheet_row.get_selected()
      const id = idx >= 0 && idx < this._sheetIds.length ? this._sheetIds[idx] : null
      if (id) this.emit('sheet-changed', id)
    })
    this._own_picture_row.connect('activated', () => this.emit('own-picture-requested'))
    this._points_row.connect('activated', () => void this._askPoints())
    this._edit_appearance_row.connect('activated', () => {
      this.emit('edit-appearance-requested')
    })
    this._duration_row.connect('notify::value', () => {
      if (this._silentUpdate) return
      this.emit('duration-changed', millisecondsOf(this._duration_row.get_value()))
    })
    // Initial — no character yet means duration row is disabled.
    this._duration_row.set_sensitive(false)
  }
}

GObject.type_ensure(CastInspector.$gtype)
