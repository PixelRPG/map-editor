import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { CharacterAnimation, CharacterDefinition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import Template from './cast-inspector.blp'
import { calmNumberRow } from '../common/number-row.ts'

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
  declare _edit_appearance_row: Adw.ActionRow
  declare _player_row: Adw.SwitchRow
  declare _speed_row: Adw.SpinRow
  declare _sheet_name_row: Adw.EntryRow
  declare _selected_anim_row: Adw.ActionRow
  declare _duration_row: Adw.SpinRow
  /** Set during host-driven refresh so input changes don't loop back. */
  private _silentUpdate = false
  private _fullView = false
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
    this._edit_appearance_row.set_subtitle(count === 1 ? _('Used by 1 character') : _(`Used by ${count} characters`))
  }

  /** Populate the sheet-mode name field (sheet detail). */
  setSheetName(name: string): void {
    this._silentUpdate = true
    try {
      this._sheet_name_row.set_text(name)
    } finally {
      this._silentUpdate = false
    }
  }

  /** Populate the sheet picker + select the character's current sheet. */
  setSheets(choices: CastSheetChoice[], selectedId: string | null): void {
    this._sheetIds = choices.map((c) => c.id)
    this._silentUpdate = true
    try {
      this._sheetModel.splice(
        0,
        this._sheetModel.get_n_items(),
        choices.map((c) => c.name),
      )
      const idx = selectedId ? this._sheetIds.indexOf(selectedId) : -1
      if (idx >= 0) this._sheet_row.set_selected(idx)
    } finally {
      this._silentUpdate = false
    }
  }

  setCharacter(character: CharacterDefinition | null): void {
    this._silentUpdate = true
    try {
      if (character) {
        this._name_row.set_text(character.name)
        this._player_row.set_active(character.isPlayer === true)
        this._speed_row.set_value(character.speedTilesPerSec ?? 6)
      } else {
        this._name_row.set_text('')
        this._player_row.set_active(false)
        this._speed_row.set_value(6)
      }
    } finally {
      this._silentUpdate = false
    }
  }

  setAnimation(animation: CharacterAnimation | null): void {
    this._silentUpdate = true
    try {
      if (animation) {
        this._selected_anim_row.set_subtitle(animation.id)
        // Sheet-mode duration row is a single value; per-frame durations
        // are edited in the timeline editor. Show the first frame's ms.
        this._duration_row.set_value(animation.frames[0]?.duration ?? 200)
        this._duration_row.set_sensitive(true)
      } else {
        this._selected_anim_row.set_subtitle('(none selected)')
        this._duration_row.set_value(200)
        this._duration_row.set_sensitive(false)
      }
    } finally {
      this._silentUpdate = false
    }
  }

  private _wire(): void {
    this._name_row.connect('changed', () => {
      if (this._silentUpdate) return
      this.emit('name-changed', this._name_row.get_text())
    })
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
    this._edit_appearance_row.connect('activated', () => {
      this.emit('edit-appearance-requested')
    })
    // `apply` (button / Enter), not `changed` — commit the rename once
    // rather than on every keystroke (each commit re-persists + refreshes).
    this._sheet_name_row.connect('apply', () => {
      if (this._silentUpdate) return
      this.emit('sheet-renamed', this._sheet_name_row.get_text())
    })
    this._duration_row.connect('notify::value', () => {
      if (this._silentUpdate) return
      this.emit('duration-changed', Math.round(this._duration_row.get_value()))
    })
    // Initial — no character yet means duration row is disabled.
    this._duration_row.set_sensitive(false)
  }
}

GObject.type_ensure(CastInspector.$gtype)
