import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'
import { discardWhenClosed, SignalScope } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { DiscoveredService } from '../services/lan-discovery-parse.ts'
import { normaliseJoinCode } from '../services/welcome-model.ts'
import Template from './join-dialog.blp'
import { buildNearbyGameRow, describeNearbyGame } from './nearby-game-row.ts'

/** Typed view of the signals {@link JoinDialog} registers, on top of the parent's own. */
export interface JoinDialogSignals extends Adw.Dialog.SignalSignatures {
  /** A room id, out of a code or a link. */
  'code-entered': (roomId: string) => void
  'game-picked': (service: DiscoveredService) => void
}

/**
 * "Join a game": the games nearby and a field for a code, from the start page
 * and from an open game. It holds no session state; {@link busy} and
 * {@link problem} are told to it by the `JoinController`.
 */
export class JoinDialog extends Adw.Dialog {
  declare _nearby_group: Adw.PreferencesGroup
  declare _nobody_row: Adw.ActionRow
  declare _code_row: Adw.EntryRow
  declare _problem_label: Gtk.Label
  declare _join_button: Gtk.Button
  declare _spinner: Adw.Spinner
  declare _open_game_label: Gtk.Label

  static {
    GObject.registerClass(
      {
        GTypeName: 'JoinDialog',
        Template,
        InternalChildren: [
          'nearby_group',
          'nobody_row',
          'code_row',
          'problem_label',
          'join_button',
          'spinner',
          'open_game_label',
        ],
        Signals: {
          'code-entered': { param_types: [GObject.TYPE_STRING] },
          'game-picked': { param_types: [GObject.TYPE_JSOBJECT] },
        },
      },
      JoinDialog,
    )
  }

  declare connect: GObject.SignalMethods<this, JoinDialogSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, JoinDialogSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, JoinDialogSignals>['emit']

  private readonly _scope = new SignalScope()
  private readonly _games = new Map<string, { row: Adw.ActionRow; service: DiscoveredService }>()
  private _busy = false

  constructor({ hasOpenGame = false } = {}) {
    super()
    discardWhenClosed(this)
    this._open_game_label.set_visible(hasOpenGame)
    this._refresh()
  }

  vfunc_map(): void {
    super.vfunc_map()
    this._scope.connect(this._code_row, 'changed', () => {
      this.problem = null
      this._refresh()
    })
    this._scope.connect(this._code_row, 'entry-activated', () => this._submit())
    this._scope.connect(this._join_button, 'clicked', () => this._submit())
  }

  vfunc_unmap(): void {
    this._scope.disconnectAll()
    super.vfunc_unmap()
  }

  get code(): string {
    return this._code_row.get_text()
  }

  set code(text: string) {
    this._code_row.set_text(text)
    this._refresh()
  }

  /** On the way in: nothing else can be started, and the text stays. */
  get busy(): boolean {
    return this._busy
  }

  set busy(busy: boolean) {
    this._busy = busy
    this._spinner.set_visible(busy)
    this._code_row.set_sensitive(!busy)
    this._nearby_group.set_sensitive(!busy)
    this._refresh()
  }

  get problem(): string | null {
    return this._problem_label.get_label() || null
  }

  /** Why the last try did not work. Gone with the next key. */
  set problem(sentence: string | null) {
    this._problem_label.set_label(sentence ?? '')
    // Not after a tap on a game in the list: a phone would open its keyboard.
    if (sentence === null || this.code === '') return
    this._code_row.grab_focus()
    // Focus selects it all, and the next key would replace what is to be mended.
    this._code_row.set_position(-1)
  }

  /** Avahi reports a game once per network interface: one name is one row. */
  addGame(service: DiscoveredService): void {
    const known = this._games.get(service.name)
    if (known) {
      known.service = service
      describeNearbyGame(known.row, service)
      known.row.set_sensitive(true)
      return
    }
    const game = { service, row: buildNearbyGameRow(service, () => this.emit('game-picked', game.service)) }
    this._games.set(service.name, game)
    this._nobody_row.set_visible(false)
    this._nearby_group.add(game.row)
  }

  /** It keeps its place while the dialog is open, or a tap would land in the game below. */
  removeGame(name: string): void {
    const row = this._games.get(name)?.row
    row?.set_subtitle(_('This game is not there any more.'))
    row?.set_sensitive(false)
  }

  private _submit(): void {
    const roomId = normaliseJoinCode(this.code)
    if (roomId && !this._busy) this.emit('code-entered', roomId)
  }

  private _refresh(): void {
    this._join_button.set_sensitive(!this._busy && normaliseJoinCode(this.code) !== null)
  }
}

GObject.type_ensure(JoinDialog.$gtype)
