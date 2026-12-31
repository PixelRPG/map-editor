import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type {
  CharacterAnimation,
  CharacterDefinition,
  ComponentData,
  ComponentSpecRegistry,
  EntityDefinition,
  MirrorSide,
} from '@pixelrpg/engine'
import {
  type AskingPlace,
  type ComponentRefOptions,
  type GdkSpriteSetResource,
  type PeerMarker,
  SignalScope,
  discard,
  type NewPicture,
  type SpriteSetChoice,
  finishTyping,
  FRIENDS,
  presentReferencePicker,
  sayIfGone,
  scrollIntoView,
  standingPicture,
  UntilShown,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'
import type { AskOnMap } from '../services/action-asker.ts'

import {
  countSheetUsers,
  filterCharactersByRole,
  animationToOpen,
  findCharacterById,
  findCharacterBySheet,
  type RoleFilter,
  shouldShowRoleFilter,
} from '../services/cast-view-model.ts'
import { type NewFigureActions, presentAnimationDialog, presentNewFigure } from './cast/cast-dialogs.ts'
import type { NewFigureAnswers } from './cast/new-figure-dialog.ts'
import type { DrawOwnLook } from './objects/figure-choice.ts'
import type { CastDetailActions, CastDetailPane } from './cast/cast-detail-pane.ts'
import { wireRoleFilter, wireRosterSelection } from './cast/cast-view.wiring.ts'
import { CastRosterRow } from './cast/roster-row.ts'
import { ChooseSeveral } from './choose-several.ts'
import Template from './cast-view.blp'
import { DeletedRow } from './deleted-row.ts'
import { groupOfRows, LibrarySearch } from './library-search.ts'
import { ListHead } from './list-head.ts'
import { RowContextMenu } from './row-context-menu.ts'

type AddAnimation = (sheetId: string, animation: CharacterAnimation, pictures: readonly NewPicture[]) => void
type EditAnimation = (
  sheetId: string,
  originalId: string,
  animation: CharacterAnimation,
  pictures: readonly NewPicture[],
) => void

/**
 * Typed view of the signals {@link CastView} registers, layered on the parent's
 * own so inherited signals keep their argument lists.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface CastViewSignals extends Adw.Bin.SignalSignatures {
  'notify::active-item-id': (pspec: GObject.ParamSpec) => void
  'character-entity-changed': (entityJson: string) => void
  'detail-requested': () => void
  'detail-title': (title: string) => void
  'detail-gone': () => void
}

/**
 * The Library's **Characters** gallery — a characters-only lens (the
 * friendly hero / NPC roster): a filterable character LIST. The rich
 * detail pane (animated preview + stat summary + editable inspector)
 * is a {@link CastDetailPane} in the `LibraryView` host's one
 * `Adw.NavigationSplitView`, joined by {@link attachDetail} so each
 * half connects its handlers in its own `vfunc_map` (a collapsed split
 * unmaps the sidebar while the detail shows).
 *
 * The host owns the navigation: this widget asks for the detail with
 * `detail-requested` and names it with `detail-title`.
 *
 * Animation authoring lives in the detail: its action×direction matrix
 * edits the character's appearance animations directly. The raw
 * sprite-sheet *asset* (import / delete / glance) lives on the
 * **Graphics** page; the Looks group's "Edit animations" row deep-links
 * there for asset management (Full view only, like the page it opens).
 *
 * Mutations land via host-supplied callbacks (`bindCallbacks`) so the
 * application window stays the single owner of project data.
 */
export class CastView extends Adw.Bin {
  // ── Roster ──────────────────────────────────────────────────────
  declare _roster_list: Gtk.ListBox
  declare _roster_empty: Gtk.Label
  declare _none_slot: Gtk.Box
  declare _deleted_row: DeletedRow
  declare _role_filter: Adw.ToggleGroup
  declare _nothing_found: Gtk.Label
  declare _search_place: Adw.Bin

  /** The content half, joined by {@link attachDetail}. */
  private _detail: CastDetailPane | null = null
  private readonly _roster = new UntilShown(this)
  private _page: UntilShown | null = null
  private _filter: RoleFilter = 'all'
  private _characters: CharacterDefinition[] = []
  private _sheets: SpriteSetChoice[] = []
  private _activeCharacterId: string | null = null
  /** The character that was open is gone; nobody is open until somebody picks, or they come back. */
  private _goneId: string | null = null
  private _spriteSetsById = new Map<string, GdkSpriteSetResource | null>()
  /** charId → its roster row, so selection + active-id stay in sync. */
  private _rows = new Map<string, CastRosterRow>()
  private signals = new SignalScope()
  private _fullView = false
  private _collapsed = false
  /** The roster's shared context menu, built on the first press. */
  private _rowContextMenu: RowContextMenu | null = null
  /** Latest presence, re-applied to the rows a rebuild just replaced. */
  private _peerMarkers: ReadonlyMap<string, readonly PeerMarker[]> = new Map()

  private _onRenameRequested: ((charId: string, name: string) => void) | null = null
  private _onSetPlayerRequested: ((charId: string, isPlayer: boolean) => void) | null = null
  private _onGetCharacterEntity: ((charId: string) => EntityDefinition | null) | null = null
  /** Set by the window: where a teleport in a character's list goes. */
  askOnMap: AskOnMap | null = null
  private _onGetRefOptions: (() => ComponentRefOptions) | null = null
  private _onGetComponentRegistry: (() => ComponentSpecRegistry) | null = null
  private _onAskCanCarry: ((charId: string) => boolean) | null = null
  private _onSetSpeedRequested: ((charId: string, tilesPerSec: number) => void) | null = null
  private _onChangeSheetRequested: ((charId: string, sheetId: string) => void) | null = null
  private _onDeleteCharacterRequested: ((charId: string) => void) | null = null
  private _onListSpriteSets: (() => SpriteSetChoice[]) | null = null
  private _onDrawOwnLook: DrawOwnLook | null = null
  private _onCreateFigure: ((answers: NewFigureAnswers) => void) | null = null
  private _onListNames: (() => string[]) | null = null
  private _onLoadSpriteSetPreview: ((id: string) => Promise<GdkSpriteSetResource | null>) | null = null
  // Sheet-owned animation mutators — the matrix authors the character's
  // appearance animations directly in the Cast detail now (moved here
  // from the Sheets view). `sheetId` is the character's spriteSetId.
  private _onAddAnimation: AddAnimation | null = null
  private _onEditAnimation: EditAnimation | null = null
  private _onMirrorSide: ((sheetId: string, side: MirrorSide) => void) | null = null
  private _onClearAnimation: ((sheetId: string, animId: string) => void) | null = null
  /**
   * True while {@link _rebuildRoster} is restoring the selection
   * highlight. `Gtk.ListBox.select_row` emits `row-selected` exactly
   * like a click, and the click path drills a collapsed split into the
   * detail — which is how the phone landed in a character's sheet
   * straight after `win.mode library`, with no one having picked anyone.
   */
  private _syncingSelection = false

  static {
    GObject.registerClass(
      {
        GTypeName: 'CastView',
        Template,
        InternalChildren: [
          'roster_list',
          'roster_empty',
          'none_slot',
          'deleted_row',
          'role_filter',
          'nothing_found',
          'search_place',
        ],
        Properties: {
          // Pushed down from the Library host so the dialogs this view
          // presents inherit the window's tier.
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
            'Whether the dialogs this view presents show their advanced rows',
            GObject.ParamFlags.READWRITE,
            false,
          ),
          // The detail's "⋯" menu lives in the Library host's header, so
          // the host binds its Delete item's `enabled` to this rather
          // than reaching into the roster's selection state.
          'has-active': GObject.ParamSpec.boolean(
            'has-active',
            'Has active',
            'Whether a character is currently open in the detail pane',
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
            'Id of the character currently open, for presence — empty when none',
            GObject.ParamFlags.READABLE,
            '',
          ),
        },
        Signals: {
          'character-entity-changed': { param_types: [GObject.TYPE_STRING] },
          'detail-requested': {},
          'detail-title': { param_types: [GObject.TYPE_STRING] },
          // See `ObjectsView`.
          'detail-gone': {},
        },
      },
      CastView,
    )
  }

  private readonly _search = new LibrarySearch({
    open: (id) => this._selectCharacter(id),
    shown: ({ isTyped, isNothing }) => {
      this._nothing_found.set_visible(isNothing)
      this._role_filter.set_visible(!isTyped && shouldShowRoleFilter(this._characters.length))
      this.several?.refresh()
    },
  })

  /** Several figures at once; the controller says what can be done with them. */
  readonly several: ChooseSeveral = new ChooseSeveral(this, {
    listed: () => this._search.listed,
    open: () => this._activeCharacterId,
    toggled: (isOn) => {
      // The list marks one row by itself; now the chosen ones are marked.
      this._roster_list.set_selection_mode(isOn ? Gtk.SelectionMode.NONE : Gtk.SelectionMode.SINGLE)
      if (!isOn) this._markActive()
    },
    askPicture: (parent, shown, onChosen) => this._askAppearance(parent, shown, onChosen),
  })

  /** The search and the order of the roster; the window gives it its memory. */
  readonly head = new ListHead(this._search.entry, 'people', () => this._roster.fillWith(() => this._rebuildRoster()))

  constructor() {
    super()
    this._search_place.set_child(this.head)
    ;(this.get_child() as Gtk.Box).append(this.several)
  }

  private _pictureOfAppearance(id: string): Gtk.Image {
    const image = new Gtk.Image({ iconName: 'avatar-default-symbolic', pixelSize: 40 })
    void this._onLoadSpriteSetPreview?.(id).then((sheet) => {
      const picture = standingPicture(sheet)
      if (picture) image.set_from_paintable(picture)
    })
    return image
  }

  /** Whoever walks has the pictures for it on a sheet of its own, so a sheet is what one chooses here. */
  private _askAppearance(
    parent: Gtk.Widget,
    shown: ComponentData | null,
    onChosen: (look: (now: ComponentData) => ComponentData | null) => void,
  ): void {
    presentReferencePicker(
      parent,
      {
        title: _('Appearance'),
        options: this._sheets.map(({ id, name }) => ({ value: id, label: name })),
        selected: String(shown?.spriteSetId ?? ''),
        icon: 'avatar-default-symbolic',
        pictureOf: (id) => this._pictureOfAppearance(id),
      },
      (spriteSetId) => onChosen((now) => ({ ...now, spriteSetId })),
    )
  }

  declare connect: GObject.SignalMethods<this, CastViewSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, CastViewSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, CastViewSignals>['emit']

  /**
   * Join this gallery to its {@link CastDetailPane}. Called once, from
   * the `LibraryView` host's constructor: the pane's own handlers live
   * in ITS `vfunc_map`, so the gestures it reports must be connected
   * outside any map scope — a collapsed split unmaps this half while
   * the detail is on screen.
   */
  attachDetail(detail: CastDetailPane): void {
    this._detail = detail
    this._page = new UntilShown(detail)
    detail.bindActions(this._detailActions())
    this._placeEmptyPage()
    this._refreshActive()
  }

  private _detailActions(): CastDetailActions {
    return {
      rename: (name) => this._withActiveCharacter((id) => this._onRenameRequested?.(id, name)),
      setPlayer: (isPlayer) => this._withActiveCharacter((id) => this._onSetPlayerRequested?.(id, isPlayer)),
      setSpeed: (tilesPerSec) => this._withActiveCharacter((id) => this._onSetSpeedRequested?.(id, tilesPerSec)),
      changeSheet: (sheetId) => this._withActiveCharacter((id) => this._onChangeSheetRequested?.(id, sheetId)),
      editAppearance: () => this._editAppearance(),
      importOwnPicture: () =>
        this._withActiveCharacter((id) =>
          this._onGetRefOptions?.().importPicture?.(this, ({ spriteSetId }) =>
            this._onChangeSheetRequested?.(id, spriteSetId),
          ),
        ),
      placeOnMap: () => this._placeActiveOnMap(),
      drawFigure: () => this._drawActive(),
      addAnimation: () => this._presentAnimationDialog(null),
      editAnimation: (animId) => this._presentAnimationDialog(animId),
      clearAnimation: (animId) => this._clearAnimation(animId),
      mirrorSide: (side) => this._mirrorSide(side),
      entityChanged: (json) => this.emit('character-entity-changed', json),
    }
  }

  /** `pages`: where something can be brought back. */
  showDeleted(pages: ReadonlySet<string>): void {
    this._deleted_row.showFor(pages)
  }

  vfunc_map(): void {
    if (this.head.lookAgain()) this._roster.fillWith(() => this._rebuildRoster())
    super.vfunc_map()

    wireRoleFilter(this.signals, this._role_filter, (filter) => this._setFilter(filter))
    const select = (charId: string) => {
      if (!this._syncingSelection) this._selectCharacter(charId)
    }
    wireRosterSelection(this.signals, this._roster_list, select, () => this.emit('detail-requested'))
  }

  vfunc_unmap(): void {
    this.signals.disconnectAll()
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
    const isEmpty = this._characters.length === 0
    this._detail.placeEmptyPage(this._none_slot, isEmpty && this._collapsed)
    this._roster_empty.set_visible(isEmpty && !this._collapsed)
  }

  get fullView(): boolean {
    return this._fullView ?? false
  }

  set fullView(value: boolean) {
    if (this._fullView === value) return
    this._fullView = value
    this.notify('full-view')
  }

  presentNewCharacterDialog(): void {
    presentNewFigure(this, this._newFigureActions())
  }

  /** Select a character AND reveal its detail (creation landing + tooling drill-in), with its row in sight. */
  focusCharacter(id: string): void {
    this._selectCharacter(id)
    this._roster.catchUp()
    // Somebody of the other kind is made while only the one kind is listed.
    if (!this._isListed(id)) this._role_filter.set_active_name('all')
    this._search.reveal(id)
    scrollIntoView(() => this._rows.get(id) ?? null)
  }

  /**
   * Select the first character wearing `sheetId` and reveal its detail —
   * the animation matrix is the authoring home for an appearance's
   * animations. Returns `false` when no character uses the appearance yet
   * (an orphan sheet), so the caller can surface that instead of silently
   * doing nothing. Entry for the Sheets view's "edit in Cast" jump +
   * `win.edit-appearance`.
   */
  focusCharacterBySheet(sheetId: string): boolean {
    const character = findCharacterBySheet(this._characters, sheetId)
    if (!character) return false
    this._selectCharacter(character.id)
    return true
  }

  /**
   * Open the add-animation dialog on a sheet's character (the `win.new-animation`
   * tooling/MCP entry). Targets the character wearing `sheetId`, or the
   * active character when no id is given. Returns `false` when there's no
   * such character (orphan sheet / empty roster) so the caller can toast.
   */
  presentNewAnimationForSheet(sheetId?: string): boolean {
    if (sheetId && !this.focusCharacterBySheet(sheetId)) return false
    if (!this._currentCharacter()) return false
    this._presentAnimationDialog(null)
    return true
  }

  /** Open the active character's cell menu for `animId` (the `win.show-animation-menu` entry). */
  popupAnimationMenu(animId: string): boolean {
    this._page?.catchUp()
    return this._detail?.popupAnimationMenu(animId) ?? false
  }

  bindCallbacks(callbacks: {
    rename: (charId: string, name: string) => void
    setPlayer: (charId: string, isPlayer: boolean) => void
    getCharacterEntity: (charId: string) => EntityDefinition | null
    getRefOptions: () => ComponentRefOptions
    getComponentRegistry: () => ComponentSpecRegistry
    canCarry: (charId: string) => boolean
    setSpeed: (charId: string, tilesPerSec: number) => void
    changeSheet: (charId: string, sheetId: string) => void
    deleteCharacter: (charId: string) => void
    listSpriteSets: () => SpriteSetChoice[]
    createFigure: (answers: NewFigureAnswers) => void
    drawOwnLook: DrawOwnLook
    listNames: () => string[]
    loadSpriteSetPreview: (id: string) => Promise<GdkSpriteSetResource | null>
    addAnimation: AddAnimation
    editAnimation: EditAnimation
    clearAnimation: (sheetId: string, animId: string) => void
    mirrorSide: (sheetId: string, side: MirrorSide) => void
  }): void {
    this._onRenameRequested = callbacks.rename
    this._onSetPlayerRequested = callbacks.setPlayer
    this._onGetCharacterEntity = callbacks.getCharacterEntity
    this._onGetRefOptions = callbacks.getRefOptions
    this._onGetComponentRegistry = callbacks.getComponentRegistry
    this._onAskCanCarry = callbacks.canCarry
    this._onSetSpeedRequested = callbacks.setSpeed
    this._onChangeSheetRequested = callbacks.changeSheet
    this._onDeleteCharacterRequested = callbacks.deleteCharacter
    this._onListSpriteSets = callbacks.listSpriteSets
    this._onCreateFigure = callbacks.createFigure
    this._onDrawOwnLook = callbacks.drawOwnLook
    this._onListNames = callbacks.listNames
    this._onLoadSpriteSetPreview = callbacks.loadSpriteSetPreview
    this._onAddAnimation = callbacks.addAnimation
    this._onEditAnimation = callbacks.editAnimation
    this._onClearAnimation = callbacks.clearAnimation
    this._onMirrorSide = callbacks.mirrorSide
  }

  /** `byPeer`: somebody else changed the library. `isOther`: it is that of another project. */
  setCharacters(
    characters: CharacterDefinition[],
    spriteSetsById: Map<string, GdkSpriteSetResource | null>,
    byPeer = false,
    isOther = false,
  ): void {
    const open = this._currentCharacter()
    const isGone = open !== null && !characters.some((c) => c.id === open.id)
    if (this._detail && isGone) sayIfGone(this._detail, open.name, byPeer)
    if (isOther) this.several.end()
    if (isOther) this.head.lookAgain()
    if (isOther) this._goneId = null
    else if (isGone) this._goneId = open.id
    // Maybe the next project's: nobody of this one comes back.
    else if (characters.length === 0) this._goneId = null
    this._characters = characters
    this._spriteSetsById = spriteSetsById
    if (this._activeCharacterId && !characters.find((c) => c.id === this._activeCharacterId)) {
      this._setActiveId(null)
    }
    // Not another one where the open one is gone, see `ObjectsView.setObjects`.
    const shown = this._goneId ?? characters[0]?.id
    if (!this._activeCharacterId && characters.some((c) => c.id === shown)) this._setActiveId(shown)
    this._roster.fillWith(() => this._rebuildRoster())
    this._placeEmptyPage()
    this._refreshActive()
    if (isGone && !byPeer && !isOther) this.emit('detail-gone')
  }

  setSheets(sheets: SpriteSetChoice[]): void {
    this._sheets = sheets
    this._tellDetail((detail) => detail.setSheets(this._sheets, this._currentCharacter()?.spriteSetId ?? null))
  }

  // ── Roster (master) ─────────────────────────────────────────────

  private _setFilter(filter: RoleFilter): void {
    if (this._filter === filter) return
    this._filter = filter
    this._listThoseIn(filter)
  }

  private _listThoseIn(filter: RoleFilter): void {
    const listed = new Set(filterCharactersByRole(this._characters, filter).map(({ id }) => id))
    this._search.setAdmitted((id) => listed.has(id))
  }

  private _isListed(id: string): boolean {
    return filterCharactersByRole(this._characters, this._filter).some((character) => character.id === id)
  }

  private _rebuildRoster(): void {
    for (const row of this._rows.values()) discard(this._roster_list, row)
    this._rows.clear()
    this.several.forgetRows()

    // A hidden switch must not keep filtering: a roster that shrinks
    // below the threshold while "Heroes" is active would otherwise hide
    // NPCs with nothing on screen explaining why.
    if (!shouldShowRoleFilter(this._characters.length) && this._filter !== 'all') {
      this._filter = 'all'
      this._role_filter.set_active_name('all')
    }

    this.head.count = this._characters.length
    const characters = this.head.sort(this._characters)
    for (const character of characters) {
      const sheet = this._spriteSetsById.get(character.spriteSetId) ?? null
      const row = new CastRosterRow(character, sheet, this._onGetCharacterEntity?.(character.id))
      this._rowMenu().attach(
        row,
        character.id,
        // On a phone the page would cover the menu.
        () => this._collapsed || this._selectCharacter(character.id),
        () => this.several.isOn,
      )
      this.several.attach(row, character.id)
      this._roster_list.append(row)
      this._rows.set(character.id, row)
    }
    const entries = characters.map(({ id, name }) => ({ id, name, row: this._rows.get(id) as CastRosterRow }))
    this._search.setGroups([groupOfRows(this._roster_list, this._roster_list, entries)])
    this._listThoseIn(this._filter)
    this._applyPeers()
    this.several.rowsAreBack()
    if (!this.several.isOn) this._markActive()
  }

  /**
   * Keep the selection highlight in sync with the active character.
   * Flagged, because `select_row` is indistinguishable from a click at
   * the signal and a click reveals the detail.
   */
  private _markActive(): void {
    const activeRow = this._activeCharacterId ? this._rows.get(this._activeCharacterId) : null
    if (!activeRow) return
    this._syncingSelection = true
    try {
      this._roster_list.select_row(activeRow)
    } finally {
      this._syncingSelection = false
    }
  }

  /**
   * The roster's one context menu. Lazy: the label goes through gettext,
   * and a field initializer would run it while the template is still
   * being built.
   */
  private _rowMenu(): RowContextMenu {
    if (!this._rowContextMenu) {
      this._rowContextMenu = new RowContextMenu(this, [
        { label: _('Copy'), action: 'win.copy-character' },
        { label: _('Delete'), action: 'win.delete-character' },
        ChooseSeveral.menuItem(),
      ])
    }
    return this._rowContextMenu
  }

  private _selectCharacter(id: string): void {
    const character = findCharacterById(this._characters, id)
    if (!character) return
    this.head.use(id)
    this._setActiveId(id)
    this._refreshActive()
    // A list that waits marks the row itself when it is built.
    const row = this._roster.isBehind ? null : this._rows.get(id)
    if (row && this._roster_list.get_selected_row() !== row) this._roster_list.select_row(row)
    // Drill into the detail pane when collapsed (phone); on desktop both
    // panes are already visible so the host's answer is a no-op.
    this.emit('detail-requested')
  }

  /** Whether a character is open in the detail — see the `has-active` property. */
  get hasActive(): boolean {
    return this._activeCharacterId !== null
  }

  /** Id of the open character, for presence. Empty when the detail is idle. */
  get activeItemId(): string {
    return this._activeCharacterId ?? ''
  }

  /**
   * Show who has each character open, keyed by character id (§ 4.7).
   *
   * Kept and re-applied after a roster rebuild, because the two arrive
   * independently — a rename rebuilds the list and would otherwise drop
   * every dot until the next peer navigation.
   */
  setPeerMarkers(byId: ReadonlyMap<string, readonly PeerMarker[]>): void {
    this._peerMarkers = byId
    this._applyPeers()
  }

  private _applyPeers(): void {
    for (const [id, row] of this._rows) row.setPeers(this._peerMarkers.get(id) ?? [])
  }

  /** The one writer of the active id, so `has-active` notifies from both paths. */
  private _setActiveId(id: string | null): void {
    // Words typed for the character shown until now are stored for that one.
    if (id !== this._activeCharacterId && this._detail) finishTyping(this._detail)
    const had = this._activeCharacterId !== null
    const was = this._activeCharacterId
    this._activeCharacterId = id
    if (id !== null) this._goneId = null
    if (had !== (id !== null)) this.notify('has-active')
    if (was !== id) this.notify('active-item-id')
  }

  /**
   * Delete a character, or the open one when no id is given. Asked
   * first only when it stands on a map: the controller's toast carries the Undo, which
   * is both less friction for the common case and a real way back from
   * a mistake. Public — the entry is `win.delete-character`, so the
   * detail's "⋯" and a row's context menu share one path.
   */
  deleteCharacter(id?: string): void {
    const target = id || this._activeCharacterId
    if (!target) return
    if (!findCharacterById(this._characters, target)) return
    this._onDeleteCharacterRequested?.(target)
  }

  // ── Detail ──────────────────────────────────────────────────────

  private _currentCharacter(): CharacterDefinition | null {
    return findCharacterById(this._characters, this._activeCharacterId)
  }

  private _activeSpriteSet(): GdkSpriteSetResource | null {
    const character = this._currentCharacter()
    if (!character) return null
    return this._spriteSetsById.get(character.spriteSetId) ?? null
  }

  private _drawActive(): void {
    const character = this._currentCharacter()
    if (character) this._onGetRefOptions?.().drawFigure?.open(this, character)
  }

  /** Run `apply` with the active character's id, if the roster has one. */
  private _withActiveCharacter(apply: (charId: string) => void): void {
    if (this._activeCharacterId) apply(this._activeCharacterId)
  }

  private _refreshActive(): void {
    // The host's detail header takes its title from here — also when the
    // pane is not attached yet, so a roster that arrives during
    // construction still names the header.
    this.emit('detail-title', this._currentCharacter()?.name || _('Character'))
    this._page?.fillWith(() => this._fillDetail())
  }

  /** Tell the detail one thing where somebody sees it; else it gets everything when it is shown. */
  private _tellDetail(tell: (detail: CastDetailPane) => void): void {
    if (this._detail?.get_mapped()) tell(this._detail)
    else this._refreshActive()
  }

  private _fillDetail(): void {
    const detail = this._detail
    if (!detail) return
    const character = this._currentCharacter()
    if (!character) {
      if (this._characters.length > 0) detail.showEmpty()
      else detail.showNobody()
      return
    }
    const entity = this._onGetCharacterEntity?.(character.id) ?? null
    detail.showCharacter({
      character,
      entity,
      spriteSet: this._activeSpriteSet(),
      sheets: this._sheets,
      appearanceUsage: countSheetUsers(this._characters, character.spriteSetId),
      canCarry: this._onAskCanCarry?.(character.id) ?? false,
      canDraw: this._onGetRefOptions?.().drawFigure?.fits(this._activeSpriteSet()?.data) ?? false,
    })

    if (entity) {
      detail.setEntity(entity, this._refOptionsFor(entity.id), this._onGetComponentRegistry?.())
    }
  }

  /** The project has other things to choose from: the open character's lists follow. */
  refreshRefOptions(): void {
    const id = this._currentCharacter()?.id
    if (id) this._tellDetail((detail) => detail.setRefOptions(this._refOptionsFor(id)))
  }

  private _refOptionsFor(id: string): ComponentRefOptions {
    return {
      ...this._onGetRefOptions?.(),
      askOnMap: (ask) => this.askOnMap?.({ kind: 'entity', id: this._activeCharacterId ?? id }, ask),
    }
  }

  /** Show the action at `place` of the open character; `then` runs once it is on screen. */
  revealAction(place: AskingPlace, then: () => void): void {
    this._page?.catchUp()
    this._detail?.revealAction(place, then)
  }

  /** Deep-link into the active character's raw appearance ASSET (Graphics). */
  private _editAppearance(): void {
    const character = this._currentCharacter()
    if (character) this.activate_action('win.open-appearance', GLib.Variant.new_string(character.spriteSetId))
  }

  private _placeActiveOnMap(): void {
    const character = this._currentCharacter()
    if (character) this.activate_action('win.place-character', GLib.Variant.new_string(character.id))
  }

  private _mirrorSide(side: MirrorSide): void {
    const character = this._currentCharacter()
    if (character) this._onMirrorSide?.(character.spriteSetId, side)
  }

  private _clearAnimation(animId: string): void {
    const character = this._currentCharacter()
    if (character) this._onClearAnimation?.(character.spriteSetId, animId)
  }

  /**
   * Open the frame editor for a role (`animId`) or a brand-new custom
   * animation (`null`) on the active character's sheet. Mutations route
   * through the sheet-owned controller callbacks (the same path the Sheets
   * view used before authoring moved here).
   */
  private _presentAnimationDialog(animId: string | null): void {
    const character = this._currentCharacter()
    if (!character) return
    const spriteSet = this._activeSpriteSet()
    const sheetId = character.spriteSetId
    presentAnimationDialog(
      this,
      {
        character,
        spriteSet,
        existing: animationToOpen(animId, spriteSet?.data?.characterAnimations, character.animations),
        fullView: this.fullView,
      },
      {
        add: (animation, pictures) => this._onAddAnimation?.(sheetId, animation, pictures),
        edit: (originalId, animation, pictures) => {
          // Without a picture it is an empty cell again.
          if (animation.frames.length === 0) this._onClearAnimation?.(sheetId, originalId)
          else this._onEditAnimation?.(sheetId, originalId, animation, pictures)
        },
      },
    )
  }

  private _newFigureActions(): NewFigureActions {
    return {
      listSpriteSets: () => this._onListSpriteSets?.() ?? [],
      loadPreview: (id) => this._onLoadSpriteSetPreview?.(id),
      hero: () => this._characters.find(({ isPlayer }) => isPlayer) ?? null,
      names: () => this._onListNames?.() ?? [],
      drawOwnLook: (...asked) => this._onDrawOwnLook?.(...asked),
      createFigure: (answers) => {
        this._onCreateFigure?.(answers)
        // The window says so, with the way back.
        if (answers.kind === 'pet') this.activate_action('win.use-game-system', GLib.Variant.new_string(FRIENDS))
      },
      pictureSizes: () => this._onGetRefOptions?.().pictureSizes,
    }
  }
}

GObject.type_ensure(DeletedRow.$gtype)
GObject.type_ensure(CastView.$gtype)
