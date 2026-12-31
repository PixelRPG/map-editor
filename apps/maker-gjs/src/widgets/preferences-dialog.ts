import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { N_ } from '@pixelrpg/engine'
import { appendCard, calmScale, ColourDot, discardWhenClosed, makeTogether, SignalScope } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { COLLAB_COLOURS } from '../services/collab-identity.ts'
import type { PlayerOptionsService } from '../services/player-options.service.ts'
import type { CollabIdentityService } from '../services/collab-identity.service.ts'
import type { CoachMarksService } from '../services/coach-marks.service.ts'
import type { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { THEME_PREFERENCES } from '../services/theme-preference.ts'
import type { ThemeService } from '../services/theme.service.ts'
import type { UiTierService } from '../services/ui-tier.service.ts'
import Template from './preferences-dialog.blp'

/** Eight dots without a word are one and the same to somebody who hears them. */
const COLOUR_NAMES: Readonly<Record<(typeof COLLAB_COLOURS)[number], string>> = {
  '#3da1ff': N_('Blue'),
  '#33d17a': N_('Green'),
  '#f6d32d': N_('Yellow'),
  '#ff7800': N_('Orange'),
  '#e01b24': N_('Red'),
  '#dc74a0': N_('Pink'),
  '#986a44': N_('Brown'),
  '#33c7de': N_('Turquoise'),
}

/** Diameter of a swatch in the colour popover — a comfortable phone target. */
const SWATCH_PX = 24

/**
 * App preferences. One page, five groups (REDESIGN.md § 4.8):
 *
 * - **View** — the Color Scheme row (Auto · Light · Dark) bound to the
 *   {@link ThemeService}, its row order mirroring `THEME_PREFERENCES`,
 *   and the Full view switch bound to the {@link UiTierService} (one of
 *   the tier's three entry points, with the primary-menu check item and
 *   the "Show N more settings" row).
 * - **Editing** — defaults a session starts from, bound to the
 *   {@link EditorDefaultsService}.
 * - **Sound** — three volumes, Mute and the sound captions, bound to the
 *   {@link PlayerOptionsService} (the same keys the engine reads).
 * - **Together** — who this user is to everyone else, bound to the
 *   {@link CollabIdentityService}. These are *settings*, not session
 *   controls: who is here right now and how to invite them live in the
 *   Together dialog (§ 4.7).
 *
 * - **Help** — "Show tips again", which empties the seen list of the
 *   {@link CoachMarksService}.
 */
export class PreferencesDialog extends Adw.PreferencesDialog {
  static {
    GObject.registerClass(
      {
        GTypeName: 'PreferencesDialog',
        Template,
        InternalChildren: [
          'theme_row',
          'full_view_row',
          'show_grid_row',
          'volume_master_row',
          'volume_music_row',
          'volume_effects_row',
          'volume_master_adjustment',
          'volume_music_adjustment',
          'volume_effects_adjustment',
          'volume_master_scale',
          'volume_music_scale',
          'volume_effects_scale',
          'audio_muted_row',
          'sound_cue_row',
          'collab_group',
          'collab_name_row',
          'collab_colour_button',
          'collab_nearby_row',
          'collab_assistant_row',
          'show_tips_row',
        ],
      },
      PreferencesDialog,
    )
  }

  private declare _theme_row: Adw.ComboRow
  private declare _full_view_row: Adw.SwitchRow
  private declare _show_grid_row: Adw.SwitchRow
  private declare _volume_master_row: Adw.PreferencesRow
  private declare _volume_music_row: Adw.PreferencesRow
  private declare _volume_effects_row: Adw.PreferencesRow
  private declare _volume_master_adjustment: Gtk.Adjustment
  private declare _volume_music_adjustment: Gtk.Adjustment
  private declare _volume_effects_adjustment: Gtk.Adjustment
  private declare _volume_master_scale: Gtk.Scale
  private declare _volume_music_scale: Gtk.Scale
  private declare _volume_effects_scale: Gtk.Scale
  private declare _audio_muted_row: Adw.SwitchRow
  private declare _sound_cue_row: Adw.SwitchRow
  private declare _collab_group: Adw.PreferencesGroup
  private declare _collab_name_row: Adw.EntryRow
  private declare _collab_colour_button: Gtk.MenuButton
  private declare _collab_nearby_row: Adw.SwitchRow
  private declare _collab_assistant_row: Adw.SwitchRow
  private declare _show_tips_row: Adw.ButtonRow

  private readonly signals = new SignalScope()
  private themeService: ThemeService | null = null
  /** Suppresses the name row's `changed` while this dialog writes into it. */
  private writingName = false

  constructor(params: Partial<Adw.PreferencesDialog.ConstructorProps> = {}) {
    super(params)
    discardWhenClosed(this)
    calmScale(this._volume_master_scale)
    calmScale(this._volume_music_scale)
    calmScale(this._volume_effects_scale)
    // Each opening builds a new dialog, and what its handlers hold would keep the closed one.
    this.connect('closed', () => this.signals.disconnectAll())
  }

  /** Building with a friend has another name while the open game is one for several. */
  setPlayers(players: number): void {
    this._collab_group.set_title(makeTogether(players))
  }

  /** Bind the dialog to the app's theme service; call before presenting. */
  setThemeService(service: ThemeService): void {
    this.themeService = service
    this._theme_row.set_selected(Math.max(0, THEME_PREFERENCES.indexOf(service.theme)))
  }

  /** Bind the Full view switch to the tier service, both ways; call before presenting. */
  setUiTierService(service: UiTierService): void {
    service.bind_property(
      'full-view',
      this._full_view_row,
      'active',
      GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.BIDIRECTIONAL,
    )
  }

  /** "Show tips again" re-arms the first-run coach marks; call before presenting. */
  setCoachMarks(service: CoachMarksService, options: Pick<PlayerOptionsService, 'forgetWalking'>): void {
    this.signals.connect(this._show_tips_row, 'activated', () => {
      service.reset()
      options.forgetWalking()
      this.add_toast(new Adw.Toast({ title: _('Tips will show on your next new game') }))
    })
  }

  /**
   * Bind the Editing group to the defaults service, both ways; call
   * before presenting. Writing here does NOT touch the live
   * `win.toggle-grid` state — the preference is what the NEXT session
   * opens with, so changing it mid-map does not yank the grid out from
   * under the user.
   */
  setEditorDefaults(service: EditorDefaultsService): void {
    service.bind_property(
      'show-grid',
      this._show_grid_row,
      'active',
      GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.BIDIRECTIONAL,
    )
  }

  /**
   * Bind the Sound group to the player options service, both ways; call
   * before presenting. Muting leaves the sliders editable (so a volume can
   * be set up before unmuting) and only dims them, so the person sees why
   * nothing is audible without losing the controls.
   */
  setAudioSettings(service: PlayerOptionsService): void {
    const both = GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.BIDIRECTIONAL
    service.bind_property('volume-master', this._volume_master_adjustment, 'value', both)
    service.bind_property('volume-music', this._volume_music_adjustment, 'value', both)
    service.bind_property('volume-effects', this._volume_effects_adjustment, 'value', both)
    service.bind_property('muted', this._audio_muted_row, 'active', both)
    service.bind_property('cue-visible', this._sound_cue_row, 'active', both)

    for (const row of [this._volume_master_row, this._volume_music_row, this._volume_effects_row]) {
      service.bind_property_full(
        'muted',
        row,
        'opacity',
        GObject.BindingFlags.SYNC_CREATE,
        (_binding, muted: boolean) => [true, muted ? 0.5 : 1],
        null,
      )
    }
  }

  /**
   * Bind the Together group to the identity service; call before
   * presenting.
   *
   * The name row is seeded once and then only ever *written* — never
   * synced back from `notify::display-name`. For an empty name the
   * service answers a neutral one, and syncing that back would refill the entry under a
   * user who is in the middle of clearing it.
   */
  setCollabIdentity(service: CollabIdentityService): void {
    this.writingName = true
    this._collab_name_row.set_text(service.displayName)
    this.writingName = false
    this.signals.connect(this._collab_name_row, 'changed', () => {
      if (this.writingName) return
      service.displayName = this._collab_name_row.get_text()
    })

    this._collab_colour_button.set_child(new ColourDot(service.colour, SWATCH_PX))
    this._collab_colour_button.set_popover(this.buildColourPopover(service))
    this.signals.connect(service, 'notify::colour', () => {
      const dot = this._collab_colour_button.get_child()
      if (dot instanceof ColourDot) dot.setColor(service.colour)
    })

    service.bind_property(
      'visible-nearby',
      this._collab_nearby_row,
      'active',
      GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.BIDIRECTIONAL,
    )
    service.bind_property(
      'assistant-enabled',
      this._collab_assistant_row,
      'active',
      GObject.BindingFlags.SYNC_CREATE | GObject.BindingFlags.BIDIRECTIONAL,
    )
  }

  /**
   * The eight palette swatches, four per line.
   *
   * A popover and not eight buttons in the row itself: at phone width
   * the row has well under 200px to spare beside its title, and a
   * squeezed swatch is a missed tap. Toggle buttons rather than a
   * `Gtk.ColorDialogButton` because the palette is a whitelist — it is
   * what keeps peers apart and leaves the AI's purple unclaimed.
   */
  private buildColourPopover(service: CollabIdentityService): Gtk.Popover {
    const popover = new Gtk.Popover()
    const grid = new Gtk.FlowBox({
      max_children_per_line: 4,
      min_children_per_line: 4,
      row_spacing: 6,
      column_spacing: 6,
      selection_mode: Gtk.SelectionMode.NONE,
      homogeneous: true,
    })
    let group: Gtk.ToggleButton | null = null
    for (const colour of COLLAB_COLOURS) {
      const button = new Gtk.ToggleButton({
        active: colour === service.colour,
        css_classes: ['circular', 'flat'],
        tooltip_text: _(COLOUR_NAMES[colour]),
        child: new ColourDot(colour, SWATCH_PX),
      })
      if (group) button.set_group(group)
      else group = button
      this.signals.connect(button, 'toggled', () => {
        if (button.get_active()) {
          service.colour = colour
          popover.popdown()
        }
      })
      appendCard(grid, button)
    }
    popover.set_child(grid)
    return popover
  }

  _onThemeSelected(): void {
    const service = this.themeService
    if (!service) return
    const selected = THEME_PREFERENCES[this._theme_row.selected]
    // Guard both the sync-back during setThemeService and out-of-range
    // selections; assigning the current value is a no-op upstream too.
    if (selected && selected !== service.theme) {
      service.theme = selected
    }
  }
}

GObject.type_ensure(PreferencesDialog.$gtype)
