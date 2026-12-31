import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { SOUND_ROLES, type SoundRole } from '@pixelrpg/engine'
import {
  type ComponentRefOptions,
  discard,
  fillOnceOpen,
  promptRename,
  signalsOf,
  soundMakers,
  type SoundPickerRow,
  soundPickerRow,
  UntilShown,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { CheckupLink } from '../../services/game-checkup.model.ts'
import type { GameSoundsModel, SoundRow, SoundUsageRow } from '../../services/game-sounds.model.ts'
import { linkNaming, listedRowName } from '../../services/link-row.ts'
import { itemUsageSummary } from './items-list.ts'
import { type KeptRow, KeptRows } from './kept-rows.ts'
import { presentSoundInUse } from './sound-in-use.ts'
import { soundUsageWords } from './sound-words.ts'
import { UsageRow } from './usage-row.ts'

export interface SoundsPageCallbacks {
  rename(id: string, name: string): void
  remove(id: string): void
  setRole(role: SoundRole, soundId: string): void
  refOptions(): ComponentRefOptions
  open(link: CheckupLink): void
}

const TARGET_PX = 44

function boxedList(): Gtk.ListBox {
  return new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, cssClasses: ['boxed-list'] })
}

interface OwnSoundActions extends Pick<SoundsPageCallbacks, 'rename' | 'open'> {
  play(id: string): void
  remove(sound: SoundRow): void
}

/** One sound of one's own: listen, where it is played, another name, away with it. */
class OwnSoundRow implements KeptRow<SoundRow> {
  readonly widget = new Adw.ExpanderRow({ useMarkup: false, titleLines: 2, subtitleLines: 2 })
  private _sound: SoundRow
  /** `null` until the row was open once. */
  private _showInside: ((sound: SoundRow) => void) | null = null

  constructor(sound: SoundRow, page: OwnSoundActions) {
    this._sound = sound
    this.widget.set_name(listedRowName(sound.id))
    const play = new Gtk.Button({
      iconName: 'media-playback-start-symbolic',
      valign: Gtk.Align.CENTER,
      cssClasses: ['flat', 'circular'],
      widthRequest: TARGET_PX,
      heightRequest: TARGET_PX,
      tooltipText: _('Listen'),
    })
    signalsOf(this.widget).connect(play, 'clicked', () => page.play(this._sound.id))
    this.widget.add_prefix(play)
    this.show(sound)
    fillOnceOpen(this.widget, () => {
      this._showInside = this._fill(page)
      this._showInside(this._sound)
    })
  }

  private _fill(page: OwnSoundActions): (sound: SoundRow) => void {
    const rename = new Adw.ButtonRow({ title: _('Rename sound'), startIconName: 'document-edit-symbolic' })
    const remove = new Adw.ButtonRow({ title: _('Delete sound') })
    remove.add_css_class('destructive-action')
    const signals = signalsOf(this.widget)
    signals.connect(rename, 'activated', () => {
      const { id, name } = this._sound
      void promptRename(this.widget, { heading: _('Rename sound'), current: name }).then((next) => {
        if (next) page.rename(id, next)
      })
    })
    signals.connect(remove, 'activated', () => page.remove(this._sound))
    this.widget.add_row(rename)
    this.widget.add_row(remove)
    const usages = new KeptRows<SoundUsageRow>(
      () => rename.get_parent() as Gtk.ListBox,
      (usage) => usage.key,
      (usage) => new UsageRow(usage, soundUsageWords, (link) => page.open(linkNaming(link, this._sound.id))),
    )
    return ({ usages: places }) => usages.show(places)
  }

  show(sound: SoundRow): void {
    this._sound = sound
    const used = itemUsageSummary(sound.usages.length)
    this.widget.set_title(sound.name)
    this.widget.set_subtitle(sound.kind === 'music' ? `${_('Music')} · ${used}` : used)
    this._showInside?.(sound)
  }
}

/**
 * Game › Sounds: the sounds somebody put into the game, the ways to more, and
 * what the whole game sounds like where no thing says it for itself.
 */
export class SoundsPage extends Adw.Bin {
  private readonly _list = boxedList()
  private readonly _ways = boxedList()
  private readonly _empty = new Gtk.Label({
    label: _('You have no sounds of your own yet. Bark like a dog, knock on the table, whistle!'),
    wrap: true,
    xalign: 0,
    cssClasses: ['dim-label'],
  })
  private readonly _roles = new Adw.PreferencesGroup({ title: _('Everywhere in the game') })
  private _roleRows: Partial<Record<SoundRole, SoundPickerRow>> = {}
  private _callbacks: SoundsPageCallbacks | null = null
  /** What the rows for the whole game were made from; they are made anew only when that changes. */
  private _rolesKey = ''
  private readonly _untilShown = new UntilShown(this)
  private readonly _rows = new KeptRows<SoundRow>(
    () => this._list,
    ({ id }) => id,
    (sound) => this._makeRow(sound),
  )

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgSoundsPage' }, SoundsPage)
  }

  constructor() {
    super()
    const own = new Adw.PreferencesGroup({ title: _('Your sounds') })
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 })
    // The ways first: a new sound must not push "Record a sound…" under the mouse that just added it.
    for (const child of [this._ways, this._empty, this._list]) box.append(child)
    own.add(box)
    const page = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      spacing: 24,
      marginTop: 18,
      marginBottom: 24,
      marginStart: 12,
      marginEnd: 12,
    })
    page.append(own)
    page.append(this._roles)
    this.set_child(
      new Gtk.ScrolledWindow({
        hscrollbarPolicy: Gtk.PolicyType.NEVER,
        child: new Adw.Clamp({ maximumSize: 600, tighteningThreshold: 500, child: page }),
      }),
    )
    this.connect('unmap', () => this._callbacks?.refOptions().stopSound?.())
  }

  bindCallbacks(callbacks: SoundsPageCallbacks): void {
    this._callbacks = callbacks
    const ways = [
      ...soundMakers(callbacks.refOptions(), 'sfx'),
      ...soundMakers({ importSound: callbacks.refOptions().importSound }, 'music').map((way) => ({
        ...way,
        title: _('Add music…'),
      })),
    ]
    for (const { title, icon, run } of ways) {
      const row = new Adw.ButtonRow({ title, startIconName: icon ?? 'list-add-symbolic' })
      // The new sound is a row of this page: there is nobody to hand it to.
      row.connect('activated', () => run(row, () => {}))
      this._ways.append(row)
    }
  }

  setData(model: GameSoundsModel | null): void {
    this.set_sensitive(model !== null)
    this._untilShown.fillWith(() => this._show(model))
  }

  private _show(model: GameSoundsModel | null): void {
    const own = model?.own ?? []
    this._rows.show(own)
    this._list.set_visible(own.length > 0)
    this._empty.set_visible(own.length === 0)
    if (model) this._showRoles(model)
  }

  private _makeRow(sound: SoundRow): KeptRow<SoundRow> {
    const callbacks = this._callbacks as SoundsPageCallbacks
    return new OwnSoundRow(sound, {
      rename: callbacks.rename,
      open: callbacks.open,
      play: (id) => callbacks.refOptions().previewSound?.(id),
      remove: (row) => {
        if (row.usages.length > 0) presentSoundInUse(this, row)
        else callbacks.remove(row.id)
      },
    })
  }

  private _showRoles({ roles, isOn }: GameSoundsModel): void {
    const callbacks = this._callbacks
    if (!callbacks) return
    this._roles.set_description(isOn ? '' : _('Sounds are switched off. You can switch them on under Rules.'))
    const options = callbacks.refOptions()
    const shown = SOUND_ROLES.filter((role) => roles[role] !== undefined)
    const key = JSON.stringify([shown, options.sounds ?? []])
    if (key !== this._rolesKey) this._makeRoles(options, roles, callbacks)
    this._rolesKey = key
    for (const role of shown) this._roleRows[role]?.select(roles[role] ?? '')
  }

  private _makeRoles(
    options: ComponentRefOptions,
    roles: GameSoundsModel['roles'],
    callbacks: SoundsPageCallbacks,
  ): void {
    for (const { row } of Object.values(this._roleRows)) discard(this._roles, row)
    this._roleRows = {}
    for (const role of SOUND_ROLES) {
      const sound = roles[role]
      if (sound === undefined) continue
      const title = soundUsageWords({ via: role, mapName: null })
      const picker = soundPickerRow(options, 'sfx', sound, title, (id) => callbacks.setRole(role, id), {
        none: _('No sound'),
        place: `game-sound-${role}`,
      })
      this._roleRows[role] = picker
      this._roles.add(picker.row)
    }
  }
}
