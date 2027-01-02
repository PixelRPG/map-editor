import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type { ComponentData, ComponentSpecRegistry, EntityDefinition } from '@pixelrpg/engine'
import { isCharacterEntity } from '@pixelrpg/engine'
import {
  type AskingPlace,
  type ComponentRefOptions,
  type PeerDots,
  type PeerMarker,
  discardChildren,
  findAmong,
  finishTyping,
  presentPicturePicker,
  sayChosen,
  sayIfGone,
  scrollIntoView,
  UntilShown,
  withPicture,
} from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'
import type { AskOnMap } from '../services/action-asker.ts'
import type { AskForLock } from './objects/lock-dialog.ts'
import { ENTITY_TEMPLATES, type OfferedTemplate, templatesForView } from '../services/entity-templates.ts'
import { choicesFor, levelsFor, type OfferedChoices, withChoice, withLevel } from '../services/behaviour-choice.ts'
import { canBeCastMember } from '../services/entity-visuals.ts'
import { heroLookLast } from '../services/new-figure.ts'
import { loadFigures, loadPictureToCome } from '../services/starter-pack-catalog.ts'
import type { ThingMark } from '../services/tell-apart.ts'
import { groupThingsByCategory, type ThingGroup } from '../services/thing-categories.ts'
import {
  asksWhatIsInside,
  type NewThingAnswers,
  type NewThingOptions,
  presentNewThingDialog,
} from './objects/new-thing-dialog.ts'
import { presentOwnPicture } from './tiles/tiles-dialogs.ts'
import { DeletedRow } from './deleted-row.ts'
import type { ObjectDetailActions, ObjectDetailPane } from './objects/object-detail-pane.ts'
import { markText } from './find/found-row.ts'
import { buildObjectRow } from './objects/object-gallery.ts'
import { groupOfRows, LibrarySearch } from './library-search.ts'
import { ListHead } from './list-head.ts'
import { PageChoices } from './page-choices.ts'
import { ChooseSeveral } from './choose-several.ts'
import Template from './objects-view.blp'
import { RowContextMenu } from './row-context-menu.ts'

/**
 * Typed view of the signals {@link ObjectsView} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface ObjectsViewSignals extends Adw.Bin.SignalSignatures {
  'notify::active-item-id': (pspec: GObject.ParamSpec) => void
  'object-changed': (objectJson: string) => void
  'object-create-requested': (
    templateId: string,
    /** `null` when nobody was asked: the template's own answers stand. */
    answers: NewThingAnswers | null,
  ) => void
  'object-delete-requested': (defId: string) => void
  'object-rename-requested': (defId: string, name: string) => void
  'object-cast-toggle-requested': (defId: string, isCast: boolean) => void
  'detail-requested': () => void
  'detail-title': (title: string) => void
  'detail-gone': () => void
}

/**
 * The Library's **Things** gallery — the GENERAL lens over EVERY entity
 * definition in the project's `entityLibrary`; it lists the
 * non-character ones (characters live on their own chip), grouped by
 * `editorData.category` — Objects, then whatever a game system stamps.
 * {@link ObjectDetailPane} edits one raw through a name field + the
 * generated components editor; it lives in the `LibraryView` host's one
 * `Adw.NavigationSplitView` and is joined by {@link attachDetail}.
 *
 * The Characters chip is the specialised friendly lens over the
 * character subset. Pure view: all persistence / collab rides
 * `ObjectsController` via the emitted signals; the mode rail, the
 * header and the detail's "⋯" menu belong to the host.
 */
export class ObjectsView extends Adw.Bin {
  declare _list_stack: Gtk.Stack
  declare _objects_groups: Gtk.Box
  declare _deleted_row: DeletedRow
  declare _nothing_found: Gtk.Label
  declare _items_line: Gtk.Button
  declare _items_words: Gtk.Label
  declare _search_place: Adw.Clamp
  declare _none_slot: Gtk.Box

  /** The content half, joined by {@link attachDetail}. */
  private _detail: ObjectDetailPane | null = null
  private readonly _list = new UntilShown(this)
  private _page: UntilShown | null = null
  /** The templates on the page of an empty list, which on a phone is not in the detail. */
  private _tiles: UntilShown | null = null
  private _registry: ComponentSpecRegistry | null = null
  private _objects: EntityDefinition[] = []
  /** Whether the project's enemies are awake; see `_choicesOf`. */
  private _fights = true
  private _activeId: string | null = null
  private readonly _rows = new Map<string, Adw.ActionRow>()
  /** The thing that was open is gone; nothing is open until somebody picks, or it comes back. */
  private _goneId: string | null = null
  /** Set by the controller: what the lists of a thing offer, see {@link PageChoices}. */
  askRefOptions: () => ComponentRefOptions = () => ({})
  private readonly _choices = new PageChoices(() => ({
    ...this.askRefOptions(),
    askOnMap: (ask) => {
      if (this._activeId) this.askOnMap?.({ kind: 'entity', id: this._activeId }, ask)
    },
    askForLock: (onChosen, ask) => {
      if (this._activeId) this.askForLock?.(this._activeId, onChosen, ask)
    },
  }))
  /** Set by the window: where a teleport in a thing's list goes. */
  askOnMap: AskOnMap | null = null
  /** Set by the window: asks which item opens a door of the library. */
  askForLock: AskForLock | null = null
  /** Set by the window: opens the project's items, which are in the Game view. */
  openItems: () => void = () => {}
  /** Set by the controller: the picture that fits the name of an item. */
  pictureForName: NewThingOptions['pictureForName']
  /** Set by the controller: the page to draw a new thing on. */
  drawOwnLook: NewThingOptions['drawOwnLook']
  /** The sheet the hero wears. */
  heroLook: () => string | null = () => null
  /** Set by the controller: what the "+" chooser offers, see `offeredTemplates`. */
  askTemplates: () => readonly OfferedTemplate[] = () => ENTITY_TEMPLATES
  private _items: NewThingOptions['items'] = []
  private _switches: NewThingOptions['switches'] = []
  private _freeKey: NewThingOptions['freeKey']
  private _fullView = false
  private _collapsed = false
  /** The gallery's shared context menu, built on the first press. */
  private _rowContextMenu: RowContextMenu | null = null
  /** One presence cluster per listed thing, rebuilt with the rows. */
  private _peerDots = new Map<string, PeerDots>()
  /** Latest presence, re-applied to the rows a `setObjects` just replaced. */
  private _peerMarkers: ReadonlyMap<string, readonly PeerMarker[]> = new Map()

  static {
    GObject.registerClass(
      {
        GTypeName: 'ObjectsView',
        Template,
        InternalChildren: [
          'list_stack',
          'deleted_row',
          'nothing_found',
          'objects_groups',
          'items_line',
          'items_words',
          'search_place',
          'none_slot',
        ],
        Properties: {
          // True on a phone, where the detail pane is out of sight.
          'inspector-collapsed': GObject.ParamSpec.boolean(
            'inspector-collapsed',
            'Inspector collapsed',
            'Whether the Library is collapsed to one pane (narrow)',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          'full-view': GObject.ParamSpec.boolean(
            'full-view',
            'Full view',
            'Whether the detail editor and the template chooser show everything — pushed from the Library host',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          // The detail's "⋯" menu lives in the Library host's header,
          // so the host binds its Delete item's `enabled` to this
          // rather than reaching into the gallery's selection state.
          'has-active': GObject.ParamSpec.boolean(
            'has-active',
            'Has active',
            'Whether a thing is currently open in the detail pane',
            GObject.ParamFlags.READABLE,
            false,
          ),
          // What the Library host announces as our awareness place.
          // A property rather than a signal so a late listener (the
          // window wires presence after construction) can still read
          // where we already are.
          'active-item-id': GObject.ParamSpec.string(
            'active-item-id',
            'Active item id',
            'Id of the thing currently open, for presence — empty when none',
            GObject.ParamFlags.READABLE,
            '',
          ),
        },
        Signals: {
          // Whole EntityDefinition JSON after an inspector edit.
          'object-changed': { param_types: [GObject.TYPE_STRING] },
          // A template id chosen in the "New thing" dialog, plus what was
          // settled on there; `null` from the empty state's tiles, which
          // create in one tap.
          'object-create-requested': { param_types: [GObject.TYPE_STRING, GObject.TYPE_JSOBJECT] },
          // Object id to delete.
          'object-delete-requested': { param_types: [GObject.TYPE_STRING] },
          // Object id + the new name.
          'object-rename-requested': { param_types: [GObject.TYPE_STRING, GObject.TYPE_STRING] },
          // Object id + whether it should be a Cast member (character).
          'object-cast-toggle-requested': { param_types: [GObject.TYPE_STRING, GObject.TYPE_BOOLEAN] },
          // Reveal the detail half (the host's split drills in when collapsed).
          'detail-requested': {},
          // What the host's detail header should be called.
          'detail-title': { param_types: [GObject.TYPE_STRING] },
          // What the detail showed was deleted here; there is nothing to look at but the list.
          'detail-gone': {},
        },
      },
      ObjectsView,
    )
  }

  declare connect: GObject.SignalMethods<this, ObjectsViewSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, ObjectsViewSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, ObjectsViewSignals>['emit']

  private readonly _search = new LibrarySearch({
    open: (id) => this.focusObject(id),
    shown: ({ typed, isNothing }) => {
      this._sayItems(typed, isNothing)
      this.several?.refresh()
    },
  })

  /** Several things at once; the controller says what can be done with them. */
  readonly several: ChooseSeveral = new ChooseSeveral(this, {
    listed: () => this._search.listed,
    open: () => this._activeId,
    toggled: () => this._markActive(),
    askPicture: (parent, shown, onChosen) => this._askPicture(parent, shown, onChosen),
  })

  /** The search and the order of the list; the window gives it its memory. */
  readonly head = new ListHead(this._search.entry, 'things', () => this._showInOrder())
  private _groups: readonly ThingGroup[] = []

  constructor() {
    super()
    this._search_place.set_child(this.head)
    this._items_line.connect('clicked', () => this.openItems())
    ;(this.get_child() as Gtk.Box).append(this.several)
  }

  private _askPicture(
    parent: Gtk.Widget,
    shown: ComponentData | null,
    onChosen: (look: (now: ComponentData) => ComponentData | null) => void,
  ): void {
    const { appearances, spriteSets, pictureSheet, searchedPictures, importPicture, drawPicture, drawOnPicture } =
      this._choices.now
    void presentPicturePicker(parent, {
      sets: appearances ?? spriteSets ?? [],
      load: (id) => pictureSheet?.(id) ?? Promise.resolve(null),
      searched: searchedPictures,
      current: { setId: String(shown?.spriteSetId ?? ''), data: shown ?? { type: 'visual' } },
      isFor: typeof shown?.animationId === 'string' ? 'somebody' : 'thing',
      importPicture,
      drawPicture,
      drawOnPicture,
      onPick: (pick, sheet) => onChosen((now) => withPicture(now, 'spriteSetId', pick, sheet.data)),
    })
  }

  /**
   * Join the two halves of the gallery → detail pattern. Called ONCE
   * from the `LibraryView` host's constructor, outside any map scope:
   * the pane and this gallery are mapped at different times (a collapsed
   * split unmaps the sidebar while the content shows), so the join
   * itself must outlive both.
   */
  attachDetail(detail: ObjectDetailPane): void {
    this._detail = detail
    this._page = new UntilShown(detail)
    this._tiles = new UntilShown(detail._none_page)
    detail.bindActions(this._detailActions())
    this._offerTemplates()
    this._placeEmptyPage()
    this._refreshDetail()
  }

  /** `pages`: where something can be brought back. */
  showDeleted(pages: ReadonlySet<string>): void {
    this._deleted_row.showFor(pages)
  }

  /** What the detail pane may ask for on behalf of the open thing. */
  private _detailActions(): ObjectDetailActions {
    return {
      rename: (name) => {
        if (this._activeId) this.emit('object-rename-requested', this._activeId, name)
      },
      setCast: (isCast) => {
        if (this._activeId) this.emit('object-cast-toggle-requested', this._activeId, isCast)
      },
      setBehaviour: (behaviour) => this._changeOpen((open) => withChoice(open, behaviour)),
      setLevel: (level) => this._changeOpen((open) => withLevel(open, level)),
      entityChanged: (json) => {
        const next = JSON.parse(json) as EntityDefinition
        // The library does not tell us of our own edits: "What it does" follows here, and its picks build on the new data.
        this._objects = this._objects.map((o) => (o.id === next.id ? next : o))
        if (next.id === this._activeId) this._detail?.setChoices(this._choicesOf(next), this._levelsOf(next))
        this.emit('object-changed', json)
      },
      // § 4.9: on the empty state one tap creates and opens the thing,
      // so the tiles do NOT detour through the dialog's name page. A chest
      // has something to ask.
      createFromTemplate: (templateId) => {
        const template = asksWhatIsInside(templateId) && this.askTemplates().find(({ id }) => id === templateId)
        if (template) this.presentNewThing(template)
        else this.emit('object-create-requested', templateId, null)
      },
      placeOnMap: () => {
        if (this._activeId) this.activate_action('win.place-thing', GLib.Variant.new_string(this._activeId))
      },
    }
  }

  private _changeOpen(change: (open: EntityDefinition) => EntityDefinition): void {
    const open = this._objects.find((o) => o.id === this._activeId)
    if (!open) return
    const next = change(open)
    // Our own edits do not come back through the library event, and the
    // components editor below still holds the old value — it would write
    // it back with its next edit — so show the new data right away.
    this._objects = this._objects.map((o) => (o.id === next.id ? next : o))
    this.emit('object-changed', JSON.stringify(next))
    this._refreshDetail()
  }

  vfunc_unmap(): void {
    // A `set_parent`ed popover is a real child and has to be taken off
    // by hand, or this widget is finalized with children attached.
    this._rowContextMenu?.dispose()
    this._rowContextMenu = null
    this.several.end()
    super.vfunc_unmap()
  }

  get inspectorCollapsed(): boolean {
    return this._collapsed ?? false
  }

  set inspectorCollapsed(value: boolean) {
    if (this._collapsed === value) return
    this._collapsed = value
    this.notify('inspector-collapsed')
    this._placeEmptyPage()
  }

  private _placeEmptyPage(): void {
    if (!this._detail) return
    const isInList = this._collapsed && !this._hasThings()
    this._detail.placeEmptyPage(this._none_slot, isInList)
    this._list_stack.set_visible(!isInList)
  }

  private _offerTemplates(): void {
    this._tiles?.fillWith(() => this._detail?.setTemplates(this._offeredTemplates()))
  }

  private _offeredTemplates(): OfferedTemplate[] {
    return templatesForView(this.askTemplates(), this._fullView)
  }

  get fullView(): boolean {
    return this._fullView ?? false
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
    this._offerTemplates()
    this._refreshDetail()
  }

  /** The project has other things to choose from: the lists of the open thing follow. */
  refreshRefOptions(): void {
    this._choices.changed()
    this._offerTemplates()
    if (this._openObject()) this._tellDetail((detail) => detail.setRefOptions(this._choices.now))
  }

  /** Show the action at `place` of the open thing; `then` runs once it is on screen. */
  revealAction(place: AskingPlace, then: () => void): void {
    this._page?.catchUp()
    this._detail?.revealAction(place, then)
  }

  /**
   * The components this project may edit — `effectiveComponentRegistry`,
   * so a component whose game system is switched off is not offered in
   * the Add menu. Data already on an entity is left untouched either way.
   */
  setComponentRegistry(registry: ComponentSpecRegistry): void {
    this._fights = 'hostile' in registry
    this._registry = registry
    this._tellDetail((detail) => detail.setRegistry(registry))
  }

  /** The project's items, its switches and the key no gate asks for yet, for the question a new gate or a new thing to pick up asks. */
  setItems({ items, switches, freeKey }: Pick<NewThingOptions, 'items' | 'switches' | 'freeKey'>): void {
    this._items = items
    this._switches = switches
    this._freeKey = freeKey
    this._search.again()
  }

  /** Items are made in the Game view, but looked for here: say how many there are, or how many the word finds. */
  private _sayItems(typed: string, isNothing: boolean): void {
    const count = findAmong(this._items.map(({ label }) => label))(typed).length
    this._items_line.set_visible(count > 0)
    this._items_words.set_label(
      ngettext('%d item, under Game › Items', '%d items, under Game › Items', count).replace('%d', String(count)),
    )
    this._nothing_found.set_visible(isNothing && count === 0)
  }

  /**
   * Replace the object list + rebuild the gallery, one group per category. `byPeer`: somebody else changed it.
   * `isOther`: they are of another project.
   */
  setObjects(objects: EntityDefinition[], byPeer = false, isOther = false): void {
    const open = this._objects.find((o) => o.id === this._activeId)
    const isGone = open !== undefined && !objects.some((o) => o.id === open.id)
    if (this._detail && isGone) sayIfGone(this._detail, open.name, byPeer)
    if (isOther) this.several.end()
    if (isOther) this.head.lookAgain()
    if (isOther) this._goneId = null
    else if (isGone) this._goneId = open.id
    // Maybe the next project's things: nothing of this one comes back.
    else if (objects.length === 0) this._goneId = null
    this._objects = objects
    // Characters live on their own page; Things lists what a map holds.
    const things = objects.filter((o) => !isCharacterEntity(o))
    const groups = groupThingsByCategory(things)
    this._groups = groups
    this._showInOrder()
    this._placeEmptyPage()
    // The vanish check runs against ALL objects, not just the things:
    // flipping the open thing into a character takes it out of the
    // gallery but should keep its detail open, mid-edit.
    if (this._activeId && !objects.some((o) => o.id === this._activeId)) this._setActive(null)
    // § 4.4: never a "No selection" pane — land on the first thing. Not where the
    // open one is gone: who was writing would go on in another, and who deleted it
    // would have the same button under the finger for the next. It opens again when it comes back.
    const shown = this._goneId ?? groups[0]?.things[0]?.id
    if (!this._activeId && objects.some((o) => o.id === shown)) this._setActive(shown)
    this._refreshDetail()
    if (isGone && !byPeer && !isOther) this.emit('detail-gone')
  }

  private _showInOrder(): void {
    this._list.fillWith(() => {
      this.head.count = this._groups.reduce((sum, { things }) => sum + things.length, 0)
      const groups = this._groups.map((group) => ({ ...group, things: this.head.sort(group.things) }))
      this._rebuildList(this.head.sortGroups(groups, ({ things }) => things.map(({ id }) => id)))
    })
  }

  vfunc_map(): void {
    if (this.head.lookAgain()) this._showInOrder()
    super.vfunc_map()
  }

  private _rebuildList(groups: readonly ThingGroup[]): void {
    discardChildren(this._objects_groups)
    this._peerDots.clear()
    this._rows.clear()
    this.several.forgetRows()
    const lines = groups.map((group) => {
      // msgid stays literal in `thing-categories.ts`; translated here.
      const widget = new Adw.PreferencesGroup({ title: _(group.label) })
      const rows = group.things.map((obj) => {
        const { row, peerDots } = buildObjectRow(obj, this._choices.now.pictureSheet, () => this._open(obj.id))
        this._rowMenu().attach(
          row,
          obj.id,
          // On a phone its page would cover the menu.
          () => this._collapsed || this._open(obj.id),
          () => this.several.isOn,
        )
        this.several.attach(row, obj.id)
        this._peerDots.set(obj.id, peerDots)
        this._rows.set(obj.id, row)
        return { id: obj.id, name: obj.name || obj.id, also: () => this._leads.get(obj.id) ?? '', row }
      })
      // Not above: what a row calls would hold the group, and the group its rows, for ever.
      for (const { row } of rows) widget.add(row)
      this._objects_groups.append(widget)
      // The group makes a list for its rows. There is no heading without a thing.
      return groupOfRows(widget, rows[0].row.get_parent() as Gtk.ListBox, rows)
    })
    this.refreshMarks()
    this._search.setGroups(lines)
    this._applyPeers()
    this._markActive()
    this.several.rowsAreBack()
    this._list_stack.set_visible_child_name(groups.length > 0 ? 'list' : 'empty')
  }

  /** What tells the things apart; set once by the window. */
  marksOf: ((things: readonly EntityDefinition[]) => ReadonlyMap<string, ThingMark>) | null = null

  /** By id, the names of the maps a door leads to. */
  private _leads: ReadonlyMap<string, string> = new Map()

  /** Something was put on a map, or leads somewhere else: only the second lines change. */
  refreshMarks(): void {
    const marks = this.marksOf?.(this._objects) ?? new Map<string, ThingMark>()
    this._leads = new Map([...marks].map(([id, { leadsTo }]) => [id, leadsTo.join(' ')]))
    for (const [id, row] of this._rows) {
      const mark = marks.get(id)
      row.set_subtitle(mark ? markText(mark) : '')
    }
  }

  /**
   * The gallery's one context menu. Lazy: the label goes through gettext,
   * and a field initializer would run it while the template is still
   * being built.
   */
  private _rowMenu(): RowContextMenu {
    if (!this._rowContextMenu) {
      this._rowContextMenu = new RowContextMenu(this, [
        { label: _('Copy'), action: 'win.copy-thing' },
        { label: _('Delete'), action: 'win.delete-thing' },
        ChooseSeveral.menuItem(),
      ])
    }
    return this._rowContextMenu
  }

  /** Select an object AND reveal its detail, with its row in sight. No-op if unknown. */
  focusObject(id: string): void {
    this._open(id)
    this._list.catchUp()
    this._search.reveal(id)
    scrollIntoView(() => this._rows.get(id) ?? null)
  }

  /** The same for a row that was tapped: the list stays where it is. */
  private _open(id: string): void {
    if (!this._objects.some((o) => o.id === id)) return
    this.head.use(id)
    this._setActive(id)
    this._refreshDetail()
    this.emit('detail-requested')
  }

  /**
   * Land on a freshly created thing: its detail, with "Place on map"
   * focused (§ 6.6). A distinct entry rather than a flag on
   * {@link focusObject}, because a plain row click must NOT move the
   * focus off the list the person is walking.
   */
  focusNewObject(id: string): void {
    if (!this._objects.some((o) => o.id === id)) return
    this.focusObject(id)
    // The detail stack page is swapped above; the button only takes
    // focus once it is mapped, which is the next idle at the earliest.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this._page?.catchUp()
      this._detail?.focusPrimaryAction()
      return GLib.SOURCE_REMOVE
    })
  }

  /** Whether a thing is open in the detail — see the `has-active` property. */
  get hasActive(): boolean {
    return this._activeId !== null
  }

  /** Id of the open thing, for presence. Empty when the detail is idle. */
  get activeItemId(): string {
    return this._activeId ?? ''
  }

  /**
   * Show who has each thing open, keyed by thing id (§ 4.7).
   *
   * Kept and re-applied after a `setObjects`, because the two arrive
   * independently — a rename rebuilds the list and would otherwise drop
   * every dot until the next peer navigation.
   */
  setPeerMarkers(byId: ReadonlyMap<string, readonly PeerMarker[]>): void {
    this._peerMarkers = byId
    this._applyPeers()
  }

  private _applyPeers(): void {
    for (const [id, dots] of this._peerDots) dots.setPeers(this._peerMarkers.get(id) ?? [])
  }

  /** The rows are in one list per group, and a list only knows a selection of its own. */
  private _markActive(): void {
    // Then the chosen ones are marked.
    if (this.several.isOn) return
    for (const [id, row] of this._rows) {
      const isActive = id === this._activeId
      if (isActive) row.set_state_flags(Gtk.StateFlags.SELECTED, false)
      else row.unset_state_flags(Gtk.StateFlags.SELECTED)
      sayChosen(row, isActive)
    }
  }

  private _setActive(id: string | null): void {
    // Words typed for the thing shown until now are stored for that one.
    if (id !== this._activeId && this._detail) finishTyping(this._detail)
    const had = this._activeId !== null
    const was = this._activeId
    this._activeId = id
    if (id !== null) this._goneId = null
    this._markActive()
    if (had !== (id !== null)) this.notify('has-active')
    if (was !== id) this.notify('active-item-id')
  }

  /**
   * Delete a thing, or the open one when no id is given. Asked first only when
   * it stands on a map: the controller's toast carries the Undo, which is both less
   * friction for the common case and a real way back from a mistake.
   * Public — the entry is `win.delete-thing`, so the detail's "⋯" and a
   * row's context menu share one path.
   */
  deleteThing(id?: string): void {
    const target = id || this._activeId
    if (!target) return
    if (!this._objects.some((o) => o.id === target)) return
    this.emit('object-delete-requested', target)
  }

  /**
   * Put the detail on the page the current state calls for: the open
   * thing, the "pick one" placeholder, or — when the project holds no
   * things at all — the onboarding page with the template tiles.
   */
  private _refreshDetail(): void {
    const open = this._openObject()
    const named = open ? open.name || open.id : null
    this.emit('detail-title', named || (this._hasThings() ? _('Thing') : _('Things')))
    this._page?.fillWith(() => this._fillDetail())
  }

  private _openObject(): EntityDefinition | undefined {
    return this._objects.find((o) => o.id === this._activeId)
  }

  private _hasThings(): boolean {
    return this._objects.some((o) => !isCharacterEntity(o))
  }

  /** Tell the detail one thing where somebody sees it; else it gets everything when it is shown. */
  private _tellDetail(tell: (detail: ObjectDetailPane) => void): void {
    if (this._detail?.get_mapped()) tell(this._detail)
    else this._refreshDetail()
  }

  private _fillDetail(): void {
    const detail = this._detail
    if (!detail) return
    if (this._registry) detail.setRegistry(this._registry)
    const object = this._openObject()
    if (object) {
      detail.showObject({
        object,
        canBeCast: canBeCastMember(object),
        isCast: isCharacterEntity(object),
        behaviour: this._choicesOf(object),
        level: this._levelsOf(object),
        refOptions: this._choices.now,
      })
    } else if (this._hasThings()) detail.showEmpty()
    else detail.showNoThings()
  }

  /** An enemy of a project that does not fight is asleep: its behaviour is kept and not asked for. */
  private _choicesOf({ components, states, editorData }: EntityDefinition): OfferedChoices | null {
    if (!this._fights && components.some(({ type }) => type === 'hostile')) return null
    return choicesFor({ id: editorData?.template ?? '', components, states })
  }

  private _levelsOf(object: EntityDefinition): OfferedChoices | null {
    return this._fights ? levelsFor(object) : null
  }

  /**
   * Present the two-page "New thing" dialog (§ 6.6) — template grid,
   * then the name. Public: the "New thing" row lives in the Library
   * host's sidebar. `only` skips the grid. `beforeCreate` runs once
   * somebody made up their mind: the dialog also opens above a map.
   *
   * The names it steps past are EVERY entry in the library, characters
   * included: one project, one namespace, and a thing called "Hero"
   * beside the hero is the confusion the suggestion exists to avoid.
   */
  presentNewThing(only?: OfferedTemplate, beforeCreate: () => void = () => {}): void {
    presentNewThingDialog(
      this,
      {
        templates: this._offeredTemplates(),
        existingNames: this._objects.map((o) => o.name),
        pictureSheet: this._choices.now.pictureSheet,
        pictures: this._choices.now,
        pictureForName: this.pictureForName,
        drawOwnLook: this.drawOwnLook,
        items: this._items,
        switches: this._switches,
        freeKey: this._freeKey,
        pictureToCome: loadPictureToCome,
        figuresOf: (templateId) => heroLookLast(loadFigures(templateId), this.heroLook()),
        heroLook: this.heroLook(),
        askOwnPicture: (parent, onChosen) => presentOwnPicture(parent, onChosen, this._choices.now.pictureSizes),
      },
      (templateId, answers) => {
        beforeCreate()
        this.emit('object-create-requested', templateId, answers)
      },
      only,
    )
  }
}

GObject.type_ensure(DeletedRow.$gtype)
