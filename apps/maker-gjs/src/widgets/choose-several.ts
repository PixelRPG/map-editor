import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { ComponentData } from '@pixelrpg/engine'
import { sayChosen, signalsOf } from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import { Chosen } from '../services/chosen.ts'
import { type ManyActions, partOf, sharedValue } from '../services/many-at-once.ts'
import type { RowMenuItem } from './row-context-menu.ts'
import { DEFAULT_SPEED, presentSpeedOfMany, speedWords } from './speed-of-many.ts'

const HELD = Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.SHIFT_MASK
const PRESSING = new Set([Gdk.KEY_space, Gdk.KEY_KP_Space, Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_ISO_Enter])

type NewLook = (now: ComponentData) => ComponentData | null

/** The list the rows are in. */
export interface ChoosingHost {
  /** The rows to be seen, from top to bottom. */
  listed(): readonly string[]
  /** The one whose page is open. */
  open(): string | null
  /** Choosing began or is over: the row of the open one is marked only when nobody chooses. */
  toggled(isOn: boolean): void
  /** Ask what all of them look like. `shown` is how they look now, `null` where they differ. */
  askPicture(parent: Gtk.Widget, shown: ComponentData | null, onChosen: (look: NewLook) => void): void
}

interface Row {
  readonly row: Gtk.ListBoxRow
  tick: Gtk.CheckButton | null
}

/**
 * Several rows of a list of the Library at once: the ticks on the rows, and the bar below the list that
 * says how many there are and what can be done with all of them. It is in sight only while somebody
 * chooses. Ctrl or Shift with a click begins it, and "Choose several" in the menu of a row
 * ({@link menuItem}) for a finger and for the keys. A plain click or tap does what it always did until then.
 */
export class ChooseSeveral extends Gtk.Box {
  private readonly _chosen = new Chosen()
  private readonly _rows = new Map<string, Row>()
  private readonly _count = new Gtk.Label({ xalign: 0, wrap: true, cssClasses: ['heading'] })
  private readonly _note = new Gtk.Label({ xalign: 0, wrap: true, cssClasses: ['caption', 'dim-label'] })
  private readonly _picture = new BarButton(_('Picture'))
  private readonly _speed = new BarButton(_('Speed'))
  private readonly _delete = new BarButton(_('Delete'))

  /** Set once by the controller of the list. */
  actions: ManyActions | null = null

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgChooseSeveral' }, this)
  }

  /** `view` holds the list, and hears the keys. */
  constructor(
    private readonly _view: Gtk.Widget,
    private readonly _host: ChoosingHost,
  ) {
    super({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, visible: false, cssClasses: ['choose-several'] })
    this.append(this._firstLine())
    const buttons = new Adw.WrapBox({
      childSpacing: 6,
      lineSpacing: 6,
      justify: Adw.JustifyMode.FILL,
      justifyLastLine: true,
    })
    for (const button of [this._picture, this._speed, this._delete]) buttons.append(button)
    this.append(buttons)
    this._picture.connect('clicked', () => this._askPicture())
    this._speed.connect('clicked', () => this._askSpeed())
    this._delete.connect('clicked', () => this.actions?.delete(this._chosen.ids))
    this._delete.add_css_class('error')

    const begin = Gio.SimpleAction.new('begin', new GLib.VariantType('s'))
    begin.connect('activate', (_action, id) => {
      if (id) this._press(id.get_string()[0], 0)
    })
    const group = new Gio.SimpleActionGroup()
    group.add_action(begin)
    _view.insert_action_group('several', group)
    _view.add_controller(this._keysOfTheList())
  }

  /** The entry of the menu every row has. */
  static menuItem(): RowMenuItem {
    return { label: _('Choose several'), action: 'several.begin' }
  }

  get isOn(): boolean {
    return this.visible
  }

  /** The list is about to be built anew. */
  forgetRows(): void {
    this._rows.clear()
  }

  /** `row` stands for `id`. */
  attach(row: Gtk.ListBoxRow, id: string): void {
    this._rows.set(id, { row, tick: null })
    const signals = signalsOf(row)
    // Before the list, which would open the row.
    const click = new Gtk.GestureClick({
      button: Gdk.BUTTON_PRIMARY,
      propagationPhase: Gtk.PropagationPhase.CAPTURE,
    })
    // Only when it is let go: a finger that scrolls has touched a row as well.
    signals.connect(click, 'released', (gesture: Gtk.GestureClick, _times: number, x: number, y: number) => {
      const held = gesture.get_current_event_state() & HELD
      if ((!held && !this.isOn) || !row.contains(x, y)) return
      gesture.set_state(Gtk.EventSequenceState.CLAIMED)
      this._press(id, held)
      row.grab_focus()
    })
    row.add_controller(click)
    const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
    signals.connect(keys, 'key-pressed', (_k: unknown, keyval: number, _code: number, state: Gdk.ModifierType) => {
      // The list would take it, and do nothing: it knows of one row.
      if (this._takesAll(keyval, state)) return true
      const held = state & HELD
      if (!PRESSING.has(keyval) || (!held && !this.isOn)) return false
      this._press(id, held)
      return true
    })
    row.add_controller(keys)
  }

  /** All rows are there again; who is gone is not chosen any more. With the last of them choosing is over. */
  rowsAreBack(): void {
    const had = this._chosen.ids.length
    this._chosen.keepOnly((id) => this._rows.has(id))
    if (had > 0 && this._chosen.ids.length === 0) this.end()
    this.refresh()
  }

  /** What is chosen was changed, or a search shows other rows. */
  refresh(): void {
    if (this.isOn) this._show()
  }

  end(): void {
    if (!this.isOn) return
    const hadFocus = this.get_root()?.get_focus()?.is_ancestor(this) === true
    const last = this._chosen.ids.at(-1)
    this._chosen.clear()
    this.set_visible(false)
    for (const { row, tick } of this._rows.values()) {
      tick?.set_visible(false)
      mark(row, false)
    }
    this._host.toggled(false)
    if (hadFocus && last && this._view.get_mapped()) this._rows.get(last)?.row.grab_focus()
  }

  private _press(id: string, held: number): void {
    if (held & Gdk.ModifierType.SHIFT_MASK) this._chosen.reach(id, this._host.listed(), this._host.open())
    else this._chosen.toggle(id)
    this._begin()
    this._show()
  }

  private _begin(): void {
    if (this.isOn) return
    this.set_visible(true)
    this._host.toggled(true)
  }

  private _all(): void {
    this._chosen.add(this._host.listed())
    this._show()
  }

  private _firstLine(): Gtk.Widget {
    const close = new Gtk.Button({
      iconName: 'window-close-symbolic',
      tooltipText: _('Stop choosing'),
      valign: Gtk.Align.CENTER,
      cssClasses: ['flat'],
    })
    close.connect('clicked', () => this.end())
    // Translators: a button that chooses every row of the list.
    const all = new Gtk.Button({ label: _('Choose all'), valign: Gtk.Align.CENTER, cssClasses: ['flat'] })
    all.connect('clicked', () => this._all())
    const words = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL,
      hexpand: true,
      valign: Gtk.Align.CENTER,
    })
    words.append(this._count)
    words.append(this._note)
    const line = new Gtk.Box({ spacing: 6 })
    for (const part of [close, words, all]) line.append(part)
    return line
  }

  /** Escape and Ctrl+A belong to the list only while somebody chooses. */
  private _keysOfTheList(): Gtk.EventController {
    const keys = new Gtk.EventControllerKey()
    keys.connect('key-pressed', (_k, keyval, _code, state) => {
      if (!this.isOn) return false
      if (keyval !== Gdk.KEY_Escape) return this._takesAll(keyval, state)
      this.end()
      return true
    })
    return keys
  }

  private _takesAll(keyval: number, state: Gdk.ModifierType): boolean {
    const isAll = Gdk.keyval_to_lower(keyval) === Gdk.KEY_a && (state & HELD) === Gdk.ModifierType.CONTROL_MASK
    if (!isAll || !this.isOn) return false
    this._all()
    return true
  }

  private _show(): void {
    for (const [id, one] of this._rows) {
      one.tick ??= tickOn(one.row)
      one.tick.set_visible(true)
      one.tick.set_active(this._chosen.has(id))
      mark(one.row, this._chosen.has(id))
    }
    const { ids } = this._chosen
    const words = ngettext('%d chosen', '%d chosen', ids.length).replace('%d', String(ids.length))
    if (words !== this._count.label) this.announce(words, Gtk.AccessibleAnnouncementPriority.MEDIUM)
    this._count.set_label(words)
    this._showNote(ids)
    this._showButtons(ids)
  }

  /** What one cannot see, but would wonder about. */
  private _showNote(ids: readonly string[]): void {
    const listed = new Set(this._host.listed())
    const away = ids.filter((id) => !listed.has(id)).length
    const hero = ids.find((id) => this.actions?.isHero(id))
    const notes = [
      // Translators: %d of the chosen rows are not in the list because of a search.
      ...(away > 0 ? [ngettext('%d of them not in this list', '%d of them not in this list', away)] : []),
      // Translators: %s is the name of the figure one plays.
      ...(hero ? [_('You play “%s”. Leave it out to delete the others.')] : []),
    ]
    this._note.set_label(
      notes
        .join('\n')
        .replace('%d', String(away))
        .replace('%s', () => (hero && this.actions?.entity(hero)?.name) || ''),
    )
    this._note.set_visible(notes.length > 0)
  }

  private _showButtons(ids: readonly string[]): void {
    const looks = this._parts('visual')
    this._picture.set_visible(looks !== null)
    const isAlike = sharedValue((looks ?? []).map(lookOf)) !== null
    this._picture.tell(ids.length < 2 ? '' : isAlike ? _('all the same') : _('different'))
    const speeds = this._speeds()
    this._speed.set_visible(speeds !== null)
    this._speed.tell(speedWords(sharedValue(speeds ?? [])))
    this._delete.set_sensitive(ids.length > 0 && !ids.some((id) => this.actions?.isHero(id)))
  }

  /** The `part` of each of them, `null` unless all have it. */
  private _parts(part: 'visual' | 'movement'): ComponentData[] | null {
    const parts = this._chosen.ids.map((id) => partOf(this.actions?.entity(id) ?? null, part))
    return parts.length > 0 && parts.every((one) => one !== undefined) ? (parts as ComponentData[]) : null
  }

  private _speeds(): number[] | null {
    return this._parts('movement')?.map(({ tilesPerSec }) => Number(tilesPerSec ?? DEFAULT_SPEED)) ?? null
  }

  private _askPicture(): void {
    const { ids } = this._chosen
    const looks = this._parts('visual') ?? []
    const shown = sharedValue(looks.map(lookOf)) && looks[0]
    this._host.askPicture(this._picture, shown || null, (look) => this._change(ids, 'visual', look))
  }

  private _askSpeed(): void {
    const { ids } = this._chosen
    presentSpeedOfMany(this._speed, this._speeds() ?? [], (tilesPerSec) =>
      this._change(ids, 'movement', (now) => ({ ...now, tilesPerSec })),
    )
  }

  private _change(ids: readonly string[], part: 'visual' | 'movement', look: NewLook): void {
    this.actions?.change(ids, part, look)
    this.refresh()
  }
}

/** What two have to share to look the same. */
const lookOf = ({ spriteSetId, spriteId, animationId }: ComponentData) => ({ spriteSetId, spriteId, animationId })

/** A button that says below its name what all of them have now. */
class BarButton extends Gtk.Button {
  private readonly _now = new Gtk.Label({ visible: false, cssClasses: ['caption', 'dim-label'] })

  static {
    GObject.registerClass({ GTypeName: 'PixelRpgBarButton' }, this)
  }

  constructor(name: string) {
    super({ hexpand: true })
    const words = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER })
    words.append(new Gtk.Label({ label: name }))
    words.append(this._now)
    this.set_child(words)
  }

  tell(now: string): void {
    this._now.set_label(now)
    this._now.set_visible(now !== '')
  }
}

function mark(row: Gtk.ListBoxRow, isChosen: boolean): void {
  if (isChosen) row.set_state_flags(Gtk.StateFlags.SELECTED, false)
  else row.unset_state_flags(Gtk.StateFlags.SELECTED)
  sayChosen(row, isChosen)
}

/** The row itself is what one presses, and says whether it is chosen. */
function tickOn(row: Gtk.ListBoxRow): Gtk.CheckButton {
  const tick = new Gtk.CheckButton({
    canTarget: false,
    canFocus: false,
    valign: Gtk.Align.CENTER,
    accessibleRole: Gtk.AccessibleRole.PRESENTATION,
  })
  if (row instanceof Adw.ActionRow) row.add_prefix(tick)
  else (row.get_child() as Gtk.Box).prepend(tick)
  return tick
}

GObject.type_ensure(ChooseSeveral.$gtype)
