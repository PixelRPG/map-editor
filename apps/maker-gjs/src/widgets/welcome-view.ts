import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _, ngettext } from 'gettext'
import { discard, MapPreview, ProjectHeroIcon, SignalScope, signalsOf, wholeTitle } from '@pixelrpg/gjs'
import { countAllGames } from '../services/all-games.ts'
import type { DiscoveredService } from '../services/lan-discovery-parse.ts'
import type { RecentProjectEntry } from '../services/recent-projects.ts'
import { forgetMissingRecents, loadRecentProjects } from '../services/recent-projects.ts'
import { STARTER_TEMPLATES } from '../services/templates.ts'
import { buildWelcomeRecents } from '../services/welcome-model.ts'

import type { GameMenuActions } from './game-menu-button.ts'
import type { PlaceNow } from '../services/run-guest.ts'
import { keptRunWords } from '../services/run-guest-sentences.ts'
import { buildNearbyGameRow } from './nearby-game-row.ts'
import { buildRecentProjectRow } from './recent-project-row.ts'
import { scrollToTop } from './scroll-to-top.ts'
import { buildContinueCard, buildTemplateCard } from './welcome-cards.ts'
import Template from './welcome-view.blp'

/**
 * Rows the Recent section lists below the Continue card. Four is the
 * cap REDESIGN § 4.1 gives the section as a whole; the Continue card
 * holds the newest project and is not repeated among them.
 */
const MAX_RECENT_ROWS = 4

GObject.type_ensure(ProjectHeroIcon.$gtype)
GObject.type_ensure(MapPreview.$gtype)

/**
 * Typed view of the signals {@link WelcomeView} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface WelcomeViewSignals extends Adw.Bin.SignalSignatures {
  'create-project': () => void
  'open-project': () => void
  'template-selected': (templateId: string) => void
  'recent-selected': (projectPath: string) => void
  'game-copy': (projectPath: string) => void
  'game-delete': (projectPath: string) => void
  'game-forget': (projectPath: string) => void
  'game-earlier': (projectPath: string) => void
  'deleted-games': () => void
  'session-selected': (service: DiscoveredService) => void
  'run-selected': () => void
}

/**
 * Welcome / home view — one scrolling column at every width
 * (REDESIGN § 4.1): hero, Continue card, the *Together* section, Recent
 * rows, then the "Start something new" cards.
 *
 * It used to be an `Adw.OverlaySplitView` whose 380 px recents sidebar
 * was REPARENTED inline below the hero on phone. The column reads the
 * same everywhere, so the split view, the reparenting and the
 * `inspector-collapsed` / `show-inspector` pair that drove it are gone
 * — `win.toggle-inspector` is unaffected, it is a property action over
 * the *window's* `show-inspector`, not this view's.
 *
 * What goes where comes from {@link buildWelcomeRecents}, which has its
 * own spec; this class only builds widgets for the answer.
 */
export class WelcomeView extends Adw.Bin {
  declare _scroller: Gtk.ScrolledWindow
  declare _together_section: Gtk.Box
  declare _continue_slot: Adw.Bin
  declare _templates_wrap: Adw.WrapBox
  declare _open_button: Gtk.Button
  declare _recents_section: Gtk.Box
  declare _recents_list: Gtk.ListBox
  declare _kept_run_list: Gtk.ListBox
  declare _kept_run_row: Adw.ActionRow
  declare _kept_run_arrow: Gtk.Image
  declare _sessions_list: Gtk.ListBox
  declare _nobody_nearby_row: Adw.ActionRow

  private _recentRows: Gtk.Widget[] = []
  /** `name` → row, so `service-gone` events can remove the right entry. */
  private _sessionRows = new Map<string, Adw.ActionRow>()

  private readonly _gameMenu: GameMenuActions = {
    onCopy: (path) => this.emit('game-copy', path),
    onDelete: (path) => this.emit('game-delete', path),
    onForget: (path) => this.emit('game-forget', path),
    onEarlier: (path) => this.emit('game-earlier', path),
  }

  private signals = new SignalScope()

  static {
    GObject.registerClass(
      {
        GTypeName: 'WelcomeView',
        Template,
        InternalChildren: [
          'scroller',
          'together_section',
          'continue_slot',
          'templates_wrap',
          'open_button',
          'recents_section',
          'recents_list',
          'kept_run_list',
          'kept_run_row',
          'kept_run_arrow',
          'sessions_list',
          'nobody_nearby_row',
        ],
        Signals: {
          // The blank template card: scaffolds a copy of
          // `games/blank-starter` into a folder the user picks. It is
          // deliberately NOT `template-selected::blank-starter` —
          // opening the template in place would write into the repo's
          // own files (see `ProjectLifecycle.create`).
          'create-project': {},
          'open-project': {},
          'template-selected': { param_types: [GObject.TYPE_STRING] },
          'recent-selected': { param_types: [GObject.TYPE_STRING] },
          // From the menu of one game, with the path of its project file.
          'game-copy': { param_types: [GObject.TYPE_STRING] },
          'game-delete': { param_types: [GObject.TYPE_STRING] },
          'game-forget': { param_types: [GObject.TYPE_STRING] },
          'game-earlier': { param_types: [GObject.TYPE_STRING] },
          'deleted-games': {},
          // Emitted when the user picks a discovered LAN session.
          // Param: the same `DiscoveredService` shape the session
          // bus delivered — `SessionService.joinLan(service)` reads
          // every field straight off it.
          'session-selected': { param_types: [GObject.TYPE_JSOBJECT] },
          // Back to the run they got lost from.
          'run-selected': {},
        },
      },
      WelcomeView,
    )
  }

  declare connect: GObject.SignalMethods<this, WelcomeViewSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, WelcomeViewSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, WelcomeViewSignals>['emit']

  constructor() {
    super()
    this._buildTemplateCards()
  }

  vfunc_map(): void {
    super.vfunc_map()
    this.signals.connect(this._open_button, 'clicked', () => this.emit('open-project'))
    this.signals.connect(this._kept_run_row, 'activated', () => this.emit('run-selected'))
    // On idle: the page's last focus comes back after this and pulls its card into view.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      if (this.get_mapped()) this._beginAtTop()
      return GLib.SOURCE_REMOVE
    })
  }

  /** The title in sight, and the keyboard on the big card: the own game, else a new one, not on "Join". */
  private _beginAtTop(): void {
    const card = this._continue_slot.get_visible() ? this._continue_slot : this._templates_wrap
    card.child_focus(Gtk.DirectionType.TAB_FORWARD)
    scrollToTop(this._scroller)
  }

  vfunc_unmap(): void {
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }

  /**
   * Render the persisted recents list: the newest surviving project as
   * the Continue card, the next few as rows, and one "Tidy up" row when
   * bookmarks point at files that are gone. Passing an empty array
   * leaves the whole Recent section hidden — the templates below it are
   * what a first-time user needs, and an empty list says nothing.
   * `games` is how many there are in all: when that is more than fit here, a
   * row leads to them. `areDeleted`: some are in the bin, and a row leads to those.
   *
   * Rows come from {@link buildRecentProjectRow}, shared with that dialog.
   */
  setRecentProjects(recents: RecentProjectEntry[], games: number, areDeleted = false): void {
    for (const row of this._recentRows) discard(this._recents_list, row)
    this._recentRows = []
    this._continue_slot.set_child(null)

    const model = buildWelcomeRecents(recents, MAX_RECENT_ROWS, games)

    if (model.continueProject) {
      const card = buildContinueCard(
        model.continueProject,
        (path) => this.emit('recent-selected', path),
        this._gameMenu,
      )
      this._continue_slot.set_child(card)
    }
    this._continue_slot.set_visible(model.continueProject !== null)

    for (const recent of model.rows) {
      const row = buildRecentProjectRow(recent, (path) => this.emit('recent-selected', path), this._gameMenu)
      this._recents_list.append(row)
      this._recentRows.push(row)
    }
    if (model.allCount > 0) this._appendAllGamesRow(model.allCount)
    if (model.missingCount > 0) this._appendTidyRow(model.missingCount, areDeleted)
    if (areDeleted) this._appendDeletedRow()

    this._recents_section.set_visible(this._recentRows.length > 0)
  }

  /** The run they had a place in: the way back, or that nobody waits there any more. `null` = none. */
  setKeptRun(run: PlaceNow | null): void {
    const row = this._kept_run_row
    if (run) {
      const { title, more } = keptRunWords(run)
      row.set_title(title)
      row.set_subtitle(more)
      row.set_activatable(!run.isOver)
      row.set_focusable(!run.isOver)
      this._kept_run_arrow.set_visible(!run.isOver)
    }
    this._keepBelowStill(() => this._kept_run_list.set_visible(run !== null))
  }

  /**
   * Add a row to the "Together" list. Idempotent — a second call
   * with the same `service.name` updates the existing row instead of
   * duplicating it.
   *
   * Avahi resolves the same service once per network interface ×
   * protocol (e.g. lo+eth0+wlan0 × IPv4+IPv6), so a single peer
   * normally fires 3-6 `service-discovered` events with identical
   * `name`. Dedup-by-name collapses them to a single visible row.
   */
  addDiscoveredService(service: DiscoveredService): void {
    const existing = this._sessionRows.get(service.name)
    const action = buildNearbyGameRow(service, () => this.emit('session-selected', service))
    // As high as the row it takes the place of.
    action.heightRequest = this._nobody_nearby_row.get_height() || -1

    // Adw.ActionRow IS a Gtk.ListBoxRow (via Adw.PreferencesRow) —
    // no Gtk.ListBoxRow wrapper is created on append. The earlier
    // `action.get_parent() instanceof Gtk.ListBoxRow` check returned
    // false for that reason, so the map never got populated and the
    // dedup at the top silently failed — every Avahi resolve event
    // accumulated a fresh row. Store the action directly.
    this._sessionRows.set(service.name, action)
    this._keepBelowStill(() => {
      if (existing) discard(this._sessions_list, existing)
      this._sessions_list.append(action)
    })
  }

  /** Remove a row previously added via {@link addDiscoveredService}. */
  removeDiscoveredService(serviceName: string): void {
    const row = this._sessionRows.get(serviceName)
    if (!row) return
    this._sessionRows.delete(serviceName)
    this._keepBelowStill(() => discard(this._sessions_list, row))
  }

  /** Drop every discovered row — host typically calls this on stopBrowsing. */
  clearDiscoveredServices(): void {
    const rows = [...this._sessionRows.values()]
    this._sessionRows.clear()
    this._keepBelowStill(() => {
      for (const row of rows) discard(this._sessions_list, row)
    })
  }

  /**
   * A game is found in the moment somebody taps a card further down. The first one
   * takes the place of a row that was there before; for more of them the page
   * scrolls by as much as the list grows, so the card stays under the finger.
   */
  private _keepBelowStill(change: () => void): void {
    const width = this._sessions_list.get_width()
    const height = () => this._together_section.measure(Gtk.Orientation.VERTICAL, width)[1]
    const before = width > 0 ? height() : 0
    change()
    this._nobody_nearby_row.set_visible(this._sessionRows.size === 0)
    if (width <= 0) return
    const grown = height() - before
    if (grown === 0) return
    const way = this._scroller.get_vadjustment()
    way.set_upper(Math.max(way.get_page_size(), way.get_upper() + grown))
    way.set_value(way.get_value() + grown)
  }

  private _appendAllGamesRow(count: number): void {
    const row = new Adw.ButtonRow({
      title: _('All my games (%d)').replace('%d', String(count)),
      end_icon_name: 'go-next-symbolic',
      action_name: 'win.open-recent-projects',
    })
    this._recents_list.append(row)
    this._recentRows.push(row)
  }

  private _appendDeletedRow(): void {
    const row = new Adw.ButtonRow({ title: _('Deleted games'), end_icon_name: 'go-next-symbolic' })
    signalsOf(row).connect(row, 'activated', () => this.emit('deleted-games'))
    this._recents_list.append(row)
    this._recentRows.push(row)
  }

  private _appendTidyRow(missingCount: number, areDeleted: boolean): void {
    const label = ngettext(
      '%d game could not be found — Tidy up',
      '%d games could not be found — Tidy up',
      missingCount,
    ).replace('%d', String(missingCount))
    const tidy = wholeTitle(new Adw.ButtonRow({ title: label }))
    tidy.connect('activated', () => {
      forgetMissingRecents()
      this.setRecentProjects(loadRecentProjects(), countAllGames(), areDeleted)
    })
    this._recents_list.append(tidy)
    this._recentRows.push(tidy)
  }

  private _buildTemplateCards(): void {
    // `Adw.WrapBox` does the row/column math from each card's natural
    // width: two side by side on the desktop, stacked on a phone.
    for (const template of STARTER_TEMPLATES) {
      const card = buildTemplateCard(template, (picked) => {
        if (picked.isBlank === true) this.emit('create-project')
        else this.emit('template-selected', picked.id)
      })
      this._templates_wrap.append(card)
    }
  }
}

GObject.type_ensure(WelcomeView.$gtype)
