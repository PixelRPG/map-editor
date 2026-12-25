import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import type {
  ActionData,
  CreditEntry,
  GameProjectResource,
  ProjectLanguages,
  RoutineDefinition,
  UiSkinEdges,
} from '@pixelrpg/engine'
import {
  type ActionPlace,
  type ComponentRefOptions,
  existingRoutineId,
  MapPreview,
  ProjectMenuButton,
  promptNewRoutine,
  RosterChip,
  SignalScope,
  whenShown,
  calmNumberRow,
  ProjectField,
  followNumber,
  promptRename,
} from '@pixelrpg/gjs'
import { gettext as _, ngettext } from 'gettext'

import type { UnseenKind } from '../services/thing-pictures.ts'
import type { CheckupLink, CheckupRow } from '../services/game-checkup.model.ts'
import type { FlagRow } from '../services/game-flags.model.ts'
import type { AskActionArrival } from '../services/action-asker.ts'
import { coverKey } from './game/cover-key.ts'
import { openRoutineRow, type RoutineRow } from '../services/game-routines.model.ts'
import type { ItemRow } from '../services/game-items.model.ts'
import { draftSlot, draftSwing, EMPTY_ITEM_DRAFT, type ItemDraft, type ItemForm } from '../services/items-edit.ts'
import { FIGHTING } from '../services/hero-kit.ts'
import { type GameRuleRow, type GameRulesModel, type HeartsEmpty, isUnused } from '../services/game-rules-model.ts'
import type { PlayerOptionsSummary } from '../services/player-options-summary.model.ts'
import { DEFAULT_GAME_SECTION, GAME_SECTIONS, type GameSection, isGameSection } from '../services/game-section.ts'
import {
  addCredit,
  type CreditDraft,
  creditFromDraft,
  draftOfCredit,
  emptyCreditDraft,
  newCreditId,
  replaceCredit,
  safeCreditUrl,
} from '../services/credits-edit.ts'
import { addLanguage, makeDefaultLanguage, removeLanguage } from '../services/languages-edit.ts'
import { buildCheckupFixRow, buildCheckupRow } from './game/checkup-list.ts'
import { buildFlagRow } from './game/flags-list.ts'
import { type ItemDialog, type PictureSheet, presentItemDialog } from './game/item-dialog.ts'
import type { Letters } from '../services/look-page.model.ts'
import type { LookScreenEdit } from '../services/look-screen.model.ts'
import type { LookScreen } from './game/look-screen.ts'
import { type LookModel, LookSection, type SkinCut } from './game/look-section.ts'
import { heartsEmptyRow } from './game/hearts-empty-row.ts'
import { buildItemRow } from './game/items-list.ts'
import { presentRoutineDialog, type RoutineDialog } from './game/routine-dialog.ts'
import { buildRoutineRow } from './game/routines-list.ts'
import { missingWords, TextsPage } from './game/texts-page.ts'
import type { TextsPageModel } from '../services/texts-page.model.ts'
import { TasksPage, type TasksPageCallbacks, type TasksPageModel } from './game/tasks-page.ts'
import { CREDIT_ROLE_LABELS, presentCreditDialog } from './game/credit-dialog.ts'
import {
  confirmLanguageRemoval,
  confirmRuleSwitchOff,
  presentLanguagePicker,
  type HeroOption,
  presentHeroDialog,
  presentStartMapDialog,
  type StartMapOption,
} from './game/game-dialogs.ts'
import { describeUsage } from './game/rule-usage.ts'
import Template from './game-view.blp'
import { ResponsiveEditorView } from './responsive-editor-view.ts'
import { applyShellSidebarWidth, ShellSidebarHeader } from './shell-sidebar-header.ts'

// Force registration so the `$PixelRpgProjectMenuButton` and
// `$PixelRpgRosterChip` references in the blueprint resolve at parse time.
GObject.type_ensure(ProjectMenuButton.$gtype)
GObject.type_ensure(RosterChip.$gtype)
GObject.type_ensure(ShellSidebarHeader.$gtype)
GObject.type_ensure(LookSection.$gtype)
GObject.type_ensure(TasksPage.$gtype)

/** Sidebar label per section; the msgids are the ones the blueprint rows use. */
const SECTION_TITLES: Record<GameSection, () => string> = {
  start: () => _('Start'),
  rules: () => _('Rules'),
  languages: () => _('Languages'),
  look: () => _('Look'),
  tasks: () => _('Tasks'),
  items: () => _('Items'),
  flags: () => _('Flags'),
  routines: () => _('Routines'),
  checkup: () => _('Checkup'),
  about: () => _('About'),
}

/** Which project-metadata field an edited row writes. */
export type GameProjectField = 'name' | 'author' | 'version' | 'description' | 'tileSize'

/** The whole Game-page model the controller pushes in one shot. */
export interface GameViewModel {
  name: string
  author: string
  version: string
  description: string
  tileSize: number
  path: string
  /** The switchable game systems + the always-on base layer. */
  gameRules: GameRulesModel
  /** What stops the game from working, already ordered (`buildGameCheckup`). */
  checkup: readonly CheckupRow[]
  /** The map the game opens on, or `null` when none is set. */
  startMap: StartMapOption | null
  /** The character the player is, or `null` when none is set. */
  hero: HeroOption | null
  /** Every loaded map, for the start-map picker and the title-card cover. */
  maps: readonly StartMapOption[]
  /** Every character, for the hero picker. */
  characters: readonly HeroOption[]
  /** The loaded project, so previews can draw the game's own tiles. */
  projectResource: GameProjectResource | null
  /** The credits list, in file order. */
  credits: readonly CreditEntry[]
  /** The game's languages, default first, each with its count of missing texts. */
  languages: readonly LanguageRow[]
  /** What a player of the running game can change under Pause → Options. */
  playerOptions: PlayerOptionsSummary
  /** The look of the in-game windows. */
  look: LookModel
  /** Every flag with the places that read or write it. */
  flags: readonly FlagRow[]
  /** What there is to do, for the Tasks section. */
  tasks: TasksPageModel
  /** Every item with the places that name it. */
  items: readonly ItemRow[]
  /** Every routine with the places that run it. */
  routines: readonly RoutineRow[]
  /** The sprite sheets an item's picture can come from. */
  itemSheets: readonly PictureSheet[]
}

/** One language of the game as the Languages section shows it. */
export interface LanguageRow {
  code: string
  /** The language's own name for itself. */
  label: string
  isDefault: boolean
  /** Authored texts with no wording in it yet (0 for the default). */
  missing: number
  /** Whether any text is written in it at all. */
  hasText: boolean
}

export interface GameViewCallbacks {
  setProjectField: (field: GameProjectField, value: string) => void
  /** Switch one game system on or off (`__project/systems.set` via the ProjectStore). */
  setGameSystemEnabled: (id: string, enabled: boolean) => void
  /** What happens to a hero without hearts. */
  setHeartsEmpty: (choice: HeartsEmpty) => void
  /** Give the hero what a fight needs; the window shows a toast with Undo. */
  giveHeroKit: () => void
  /** Give a picture to all who have none; the window shows a toast with Undo. */
  givePictures: (kind: UnseenKind) => void
  /** Point the game at a different start map. */
  setStartMap: (mapId: string) => void
  /** Make one character the hero. */
  setHero: (characterId: string) => void
  /** Drop the project's own text colours; the window shows a toast with Undo. */
  useDefaultColours: () => void
  /** Draw the windows from a built-in skin. */
  chooseSkin: (id: string) => void
  /** Colour the windows, or not at all (`null`). */
  chooseTint: (colour: string | null) => void
  /** Make the letters in the windows all dark or all light. */
  chooseLetters: (letters: Letters) => void
  /** Change how the project's own picture is cut up. */
  setSkinCut: (cut: SkinCut) => void
  /** Save the picture that is drawn from now, to paint on. */
  saveSkinTemplate: () => void
  /** Pick a file to draw the windows from. */
  chooseSkinPicture: () => void
  /** One choice about the picture or a display. */
  editScreen: (edit: LookScreenEdit) => void
  /** Replace the whole credits list (`__project/credits.set` via the ProjectStore). */
  setCredits: (credits: CreditEntry[]) => void
  /** Remove one credit, and offer Undo. */
  removeCredit: (id: string) => void
  /** Replace the whole languages block (`__project/languages.set` via the ProjectStore). */
  setLanguages: (languages: ProjectLanguages) => void
  /** The texts of the game in one language, for its page. */
  textsIn: (locale: string) => TextsPageModel
  /** The language a run speaks, here and on the options page of the game; `undefined` = the project default. */
  testLocale: () => string | undefined
  setTestLocale: (locale: string | undefined) => void
  /** Remove one flag; the controller refuses a used one and tells the user why. */
  removeFlag: (flagId: string) => void
  /** Give a flag another name; whatever uses it goes by its id. */
  renameFlag: (flagId: string, name: string) => void
  /** Create or change an item from its form; `false` when nothing was stored: the item is gone. */
  saveItem: (form: ItemForm) => boolean
  /** The pickers' options for the item dialog's action list. */
  refOptions: () => ComponentRefOptions
  /** Remove one item; the controller refuses a used one and tells the user why. */
  removeItem: (itemId: string) => void
  /** What the Tasks section and a task's page do. */
  tasks: TasksPageCallbacks
  /** Make an empty routine and return its id, or `null`. */
  createRoutine: (name: string) => string | null
  /** Store a routine as its page holds it now. */
  saveRoutine: (routine: RoutineDefinition) => void
  /** Remove one routine; the controller refuses a used one and tells the user why. */
  removeRoutine: (routineId: string) => void
}

/**
 * Game page — a HOME for the game, the third shell destination
 * (REDESIGN.md § 4.5): the title card with the cover and "Play from the
 * start", the Checkup group of deep links into whatever is unfinished,
 * the Start pickers, the Rules group of switchable game systems and the
 * About group. The assets a project holds are NOT listed here:
 * characters and graphics live one switcher click away in the Library.
 * See `game-controller.ts`.
 */
export class GameView extends ResponsiveEditorView {
  declare _split: Adw.NavigationSplitView
  declare _shell_header: ShellSidebarHeader
  declare _content_header: Adw.HeaderBar
  declare _content_page: Adw.NavigationPage
  declare _section_list: Gtk.ListBox
  declare _section_stack: Gtk.Stack
  declare _checkup_clear: Adw.StatusPage
  declare _cover: Adw.Bin
  declare _name_row: Adw.EntryRow
  declare _checkup_list: Gtk.ListBox
  declare _flags_list: Gtk.ListBox
  declare _flags_empty: Adw.StatusPage
  declare _tasks_page: TasksPage
  declare _items_list: Gtk.ListBox
  declare _items_empty: Adw.StatusPage
  declare _add_item_row: Adw.ButtonRow
  declare _routines_list: Gtk.ListBox
  declare _routines_empty: Adw.StatusPage
  declare _add_routine_row: Adw.ButtonRow
  declare _start_map_row: Adw.ActionRow
  declare _hero_row: Adw.ActionRow
  declare _game_rules: Adw.PreferencesGroup
  declare _always_on: Adw.PreferencesGroup
  declare _built_in_row: Adw.ExpanderRow
  declare _about_name_row: Adw.ActionRow
  declare _author_row: Adw.EntryRow
  declare _description_row: Adw.EntryRow
  declare _version_row: Adw.EntryRow
  declare _tilesize_row: Adw.SpinRow
  declare _folder_row: Adw.ActionRow
  declare _player_options_row: Adw.ActionRow
  declare _credits_group: Adw.PreferencesGroup
  declare _add_credit_row: Adw.ButtonRow
  declare _languages_group: Adw.PreferencesGroup
  declare _look_section: LookSection
  declare _add_language_row: Adw.ButtonRow
  declare _test_group: Adw.PreferencesGroup
  declare _test_language_row: Adw.ComboRow
  private _hasAlwaysOn = false

  private signals = new SignalScope()
  private _callbacks: GameViewCallbacks | null = null
  private _model: GameViewModel | null = null
  // True while `setData` writes the row texts, so the `notify`/`apply`
  // handlers don't fire the edit callbacks back during a refresh.
  private _loading = false
  private readonly _texts: Record<Exclude<GameProjectField, 'tileSize'>, ProjectField>
  /** The path of the project the text rows show. */
  private _shownPath: string | undefined

  static {
    GObject.registerClass(
      {
        GTypeName: 'PixelRpgGameView',
        Template,
        InternalChildren: [
          'split',
          'shell_header',
          'content_header',
          'content_page',
          'section_list',
          'section_stack',
          'checkup_clear',
          'cover',
          'name_row',
          'checkup_list',
          'flags_list',
          'flags_empty',
          'tasks_page',
          'items_list',
          'items_empty',
          'add_item_row',
          'routines_list',
          'routines_empty',
          'add_routine_row',
          'start_map_row',
          'hero_row',
          'game_rules',
          'always_on',
          'built_in_row',
          'about_name_row',
          'author_row',
          'description_row',
          'version_row',
          'tilesize_row',
          'folder_row',
          'player_options_row',
          'credits_group',
          'add_credit_row',
          'languages_group',
          'look_section',
          'add_language_row',
          'test_group',
          'test_language_row',
        ],
        Properties: {
          section: GObject.ParamSpec.string(
            'section',
            'Section',
            'The open section: start, rules, languages, look, tasks, items, flags, routines, checkup or about',
            GObject.ParamFlags.READWRITE,
            DEFAULT_GAME_SECTION,
          ),
        },
        // show-inspector / inspector-collapsed / compact / full-view are
        // inherited from ResponsiveEditorView.
      },
      GameView,
    )
  }

  private _section: GameSection = DEFAULT_GAME_SECTION
  private _headerEndCollapsed = true

  constructor() {
    super()
    this._texts = this._textFields()
    calmNumberRow(this._tilesize_row)
    applyShellSidebarWidth(this._split)
    // Plain connect, never disconnected: a host listening to its own
    // template children outlives nothing, and a drill-in must work
    // whether or not the view is mapped.
    this._section_list.connect('row-activated', (_l: Gtk.ListBox, row: Gtk.ListBoxRow) => {
      this.openSection(GAME_SECTIONS[row.get_index()])
    })
    this._section_list.connect('row-selected', (_l: Gtk.ListBox, row: Gtk.ListBoxRow | null) => {
      if (row) this.section = GAME_SECTIONS[row.get_index()]
    })
    this._about_name_row.connect('activated', () => this.openSection('start'))
    this._syncSection()
    // `inspector-collapsed` is false on both sides at startup, so the
    // setter never notifies; same reason as the Library.
    this._rehomeHeaderEnd(this.inspectorCollapsed)
  }

  get section(): string {
    return this._section
  }

  set section(value: string) {
    if (!isGameSection(value) || value === this._section) return
    this._section = value
    this._syncSection()
    this.notify('section')
  }

  private _syncSection(): void {
    const section = this._section
    this._section_stack.set_visible_child_name(section)
    this._content_page.set_title(SECTION_TITLES[section]())
    const row = this._section_list.get_row_at_index(GAME_SECTIONS.indexOf(section))
    if (row && this._section_list.get_selected_row() !== row) this._section_list.select_row(row)
  }

  /** Open a section; on a collapsed split this drills into it. */
  openSection(section: GameSection): void {
    this.section = section
    this._split.set_show_content(true)
    // A page that opens hands the keyboard to its first field. Nobody asked
    // to write: it raises a phone's keyboard and marks the game's name.
    const root = this.get_root()
    const field = root?.get_focus()
    if (!(field instanceof Gtk.Text)) return
    field.select_region(0, 0)
    root?.set_focus(null)
  }

  /** Slide back from a section to the list; false when there was nowhere to go. */
  popPage(): boolean {
    if (!this.hasPushedPage()) return false
    this._split.set_show_content(false)
    return true
  }

  /** Whether a section is covering the list (collapsed only). */
  hasPushedPage(): boolean {
    return this._split.get_collapsed() && this._split.get_show_content()
  }

  /** Reset to the section list (project swap). */
  resetToOverview(): void {
    this._tasks_page.discard()
    this._routineDialog?.discard()
    this._textsPage?.discard()
    this._itemDialog?.dialog.force_close()
    this._split.set_show_content(false)
  }

  protected override _onInspectorCollapsedChanged(collapsed: boolean): void {
    this._rehomeHeaderEnd(collapsed)
  }

  /**
   * Keep "roster chip · ⋯" against the window controls (REDESIGN.md
   * § 3.3): on the content header while both panes show, on the
   * sidebar header once the split collapses — the Library's rule.
   */
  private _rehomeHeaderEnd(collapsed: boolean): void {
    if (this._headerEndCollapsed === collapsed) return
    const chip = this._shell_header.rosterChip
    const menu = this._shell_header.projectMenu
    const from = this._headerEndCollapsed ? this._shell_header.header : this._content_header
    const to = collapsed ? this._shell_header.header : this._content_header
    this._headerEndCollapsed = collapsed
    from.remove(menu)
    from.remove(chip)
    to.pack_end(menu)
    to.pack_end(chip)
  }

  // Signals are connected in vfunc_map / released in vfunc_unmap via
  // SignalScope (the workspace's GTK lifecycle rule) so a remapped view
  // doesn't accumulate duplicate handlers and an unmapped one stops firing.
  vfunc_map(): void {
    super.vfunc_map()
    whenShown(this, () => this._showKeptItemForm())
    this.signals.connect(this._tilesize_row, 'notify::value', () => {
      if (this._loading) return
      this._callbacks?.setProjectField('tileSize', String(Math.round(this._tilesize_row.get_value())))
    })
    this.signals.connect(this._start_map_row, 'activated', () => this._pickStartMap())
    this.signals.connect(this._hero_row, 'activated', () => this._pickHero())
    this.signals.connect(this._folder_row, 'activated', () => this._showFolder())
    this.signals.connect(this._add_credit_row, 'activated', () => this._editCredit(null))
    this.signals.connect(this._add_item_row, 'activated', () => this._editItem(null))
    this.signals.connect(this._add_routine_row, 'activated', () => this._newRoutine())
    this.signals.connect(this._add_language_row, 'activated', () => this._addLanguage())
    this.signals.connect(this._look_section, 'skin-chosen', (_s: LookSection, id: string) =>
      this._callbacks?.chooseSkin(id),
    )
    this.signals.connect(this._look_section, 'tint-chosen', (_s: LookSection, colour: string) =>
      this._callbacks?.chooseTint(colour || null),
    )
    this.signals.connect(this._look_section.screenRows, 'edited', (_s: LookScreen, edit: LookScreenEdit) =>
      this._callbacks?.editScreen(edit),
    )
    this.signals.connect(this._look_section, 'default-colours', () => this._callbacks?.useDefaultColours())
    this.signals.connect(this._look_section, 'letters-chosen', (_s: LookSection, letters: string) =>
      this._callbacks?.chooseLetters(letters as Letters),
    )
    this.signals.connect(this._look_section, 'corner-chosen', (_s: LookSection, insets: number) =>
      this._callbacks?.setSkinCut({ insets }),
    )
    this.signals.connect(this._look_section, 'edges-chosen', (_s: LookSection, edges: string) =>
      this._callbacks?.setSkinCut({ edges: edges as UiSkinEdges }),
    )
    this.signals.connect(this._look_section, 'save-template', () => this._callbacks?.saveSkinTemplate())
    this.signals.connect(this._look_section, 'choose-picture', () => this._callbacks?.chooseSkinPicture())
    this.signals.connect(this._test_language_row, 'notify::selected', () => this._onTestLanguagePicked())
  }

  vfunc_unmap(): void {
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }

  private _textFields(): Record<Exclude<GameProjectField, 'tileSize'>, ProjectField> {
    const field = (name: Exclude<GameProjectField, 'tileSize'>, row: Adw.EntryRow) =>
      new ProjectField(row, {
        isName: name === 'name',
        write: (words) => this._callbacks?.setProjectField(name, words.trim()),
      })
    return {
      name: field('name', this._name_row),
      author: field('author', this._author_row),
      version: field('version', this._version_row),
      description: field('description', this._description_row),
    }
  }

  /** Bring the text rows up to the project; those of another project start anew. */
  private _showTexts(model: GameViewModel | null): void {
    const isOther = model?.path !== this._shownPath
    this._shownPath = model?.path
    for (const key of ['name', 'author', 'version', 'description'] as const) {
      if (isOther) this._texts[key].reset(model?.[key] ?? '')
      else this._texts[key].show(model?.[key] ?? '')
    }
  }

  bindCallbacks(callbacks: GameViewCallbacks): void {
    this._callbacks = callbacks
    this._tasks_page.bindCallbacks(callbacks.tasks)
  }

  /** Replace the whole view from a freshly built model. */
  setData(model: GameViewModel | null): void {
    this._model = model
    this._loading = true
    this._showTexts(model)
    this._about_name_row.set_subtitle(model?.name ?? '')
    followNumber(this._tilesize_row, () => {
      const wasLoading = this._loading
      this._loading = true
      this._tilesize_row.set_value(model?.tileSize ?? 16)
      this._loading = wasLoading
    })
    this._folder_row.set_subtitle(model?.path ?? '—')
    const playerOptions = model ? playerOptionsSubtitle(model.playerOptions) : ''
    this._player_options_row.set_subtitle(playerOptions)
    this._player_options_row.set_visible(playerOptions !== '')

    const sensitive = model !== null
    for (const row of [
      this._name_row,
      this._author_row,
      this._version_row,
      this._description_row,
      this._tilesize_row,
      this._start_map_row,
      this._hero_row,
      this._folder_row,
      this._add_credit_row,
      this._add_item_row,
      this._add_routine_row,
      this._add_language_row,
    ]) {
      row.set_sensitive(sensitive)
    }

    this._start_map_row.set_subtitle(model?.startMap?.name ?? _('Not chosen yet'))
    this._hero_row.set_subtitle(model?.hero?.name ?? _('Nobody yet'))
    this._setCover(model)
    this._setCheckup(model?.checkup ?? [])
    this._setCredits(model?.credits ?? [])
    this._setLanguages(model?.languages ?? [])
    if (model) this._look_section.setLook(model.look)
    this._look_section.set_sensitive(model !== null)
    this._setFlags(model?.flags ?? [])
    this._tasks_page.setData(model?.tasks ?? null)
    this._setItems(model?.items ?? [])
    this._setRoutines(model?.routines ?? [])
    this._updateDialogs(model)
    // Rebuilt inside the loading fence so the freshly-created switches
    // don't echo their initial value back as a user edit.
    this._setGameRules(model?.gameRules ?? null)
    this._loading = false
  }

  // ────────────────────────────────────────────────────────────
  // Title card
  // ────────────────────────────────────────────────────────────

  /** Which map the cover currently draws, so a refresh doesn't redraw it. */
  private _coverKey: string | null = null

  /**
   * The cover is the start map, drawn from the project's own tiles.
   *
   * Rebuilt only when what it shows changes: the page re-hydrates on
   * every metadata keystroke that lands, and re-rendering a `MapPreview`
   * each time would re-read the tileset for nothing. An unset start map
   * leaves the bin empty on purpose — the dim rounded rectangle reads as
   * the place the cover belongs, which is what makes the Checkup's "no
   * start map" row make sense.
   */
  private _setCover(model: GameViewModel | null): void {
    const mapId = model?.startMap?.id ?? null
    const resource = model?.projectResource
    const key = mapId && resource ? coverKey(resource, mapId) : null
    if (key === this._coverKey) return
    this._coverKey = key
    this._cover.set_child(null)
    if (!key || !mapId || !resource) return
    const preview = new MapPreview()
    this._cover.set_child(preview)
    void preview.setFromResource(resource, mapId)
  }

  // ────────────────────────────────────────────────────────────
  // Checkup
  // ────────────────────────────────────────────────────────────

  /**
   * Rebuild the Checkup list. Every row is a deep link into the thing
   * that needs doing (§ 4.5), except "no start map" with maps to choose
   * from: that one is answered by the Start group right below, so the
   * row opens its picker rather than sending anyone anywhere.
   */
  private _setCheckup(rows: readonly CheckupRow[]): void {
    let child = this._checkup_list.get_first_child()
    while (child) {
      const next = child.get_next_sibling()
      this._checkup_list.remove(child)
      child = next
    }
    const lastPicture = rows.findLast((row) => row.fact.kind === 'picture-missing')
    for (const row of rows) {
      this._checkup_list.append(buildCheckupRow(row, this._checkupActivation(row)))
      if (row === lastPicture) {
        this._checkup_list.append(
          buildCheckupFixRow(_('Try again'), () => this.activate_action('win.retry-pictures', null)),
        )
      }
      if (row.fact.kind === 'hard-to-read') {
        this._checkup_list.append(
          buildCheckupFixRow(_('Use the default colours'), () => this._callbacks?.useDefaultColours()),
        )
      }
      if (row.fact.kind === 'hero-cannot-fight') {
        this._checkup_list.append(buildCheckupFixRow(_('Fix'), () => this._callbacks?.giveHeroKit()))
      }
      if (row.fact.kind === 'system-off') {
        const { systemId, label } = row.fact
        this._checkup_list.append(
          buildCheckupFixRow(
            _('Turn on “%s”').replace('%s', () => _(label)),
            () => this._callbacks?.setGameSystemEnabled(systemId, true),
          ),
        )
      }
      if (row.fact.kind === 'enemy-unseen' || row.fact.kind === 'person-unseen') {
        const kind = row.fact.kind === 'enemy-unseen' ? 'enemy' : 'npc'
        this._checkup_list.append(buildCheckupFixRow(_('Give a picture'), () => this._callbacks?.givePictures(kind)))
      }
    }
    this._checkup_list.set_visible(rows.length > 0)
    this._checkup_clear.set_visible(rows.length === 0)
  }

  /** What one Checkup row does when tapped, or `null` when it is a statement. */
  private _checkupActivation(row: CheckupRow): (() => void) | null {
    if (row.link) {
      const link = row.link
      return () => this._activateLink(link)
    }
    if (row.fact.kind === 'no-start-map') return () => this._pickStartMap()
    if (row.fact.kind === 'texts-missing') {
      const { code } = row.fact
      return () => this.openTexts(code)
    }
    return null
  }

  /** Activate a `win.*` deep link, marshalling the target the action declares. */
  private _activateLink(link: CheckupLink): void {
    const target = link.target
    if (target === null) {
      this.activate_action(link.action, null)
      return
    }
    if (typeof target === 'string') {
      this.activate_action(link.action, GLib.Variant.new_string(target))
      return
    }
    // A tuple target is `win.focus-placement`'s `(ss)` — an action takes
    // one parameter, so two ids travel as one tuple variant.
    this.activate_action(link.action, GLib.Variant.new_tuple(target.map((id) => GLib.Variant.new_string(id))))
  }

  // ────────────────────────────────────────────────────────────
  // Items
  // ────────────────────────────────────────────────────────────

  /** Add (`row` null) or change one item through the form. */
  private _editItem(row: ItemRow | null): void {
    const callbacks = this._callbacks
    if (!callbacks || !this._model) return
    const draft: ItemDraft = row
      ? {
          name: row.name,
          kind: row.kind,
          spriteSetId: row.icon?.spriteSetId ?? '',
          spriteId: row.icon?.spriteId ?? 0,
          price: row.price ?? 0,
          useActions: row.use ? (JSON.parse(JSON.stringify(row.use.actions)) as ActionData[]) : [],
          useConsumed: row.use?.consumed === true,
          slot: draftSlot(row.kind, row.slot),
          swing: draftSwing(row.swing),
          attack: row.modifiers?.attack ?? 0,
          defense: row.modifiers?.defense ?? 0,
          maxHp: row.modifiers?.maxHp ?? 0,
        }
      : { ...EMPTY_ITEM_DRAFT }
    this._showItemForm({ id: row?.id ?? null, draft, opened: draft })
  }

  private _showItemForm({ id, draft, opened }: ItemForm): void {
    const callbacks = this._callbacks
    if (!callbacks || !this._model) return
    const form: ItemDialog = presentItemDialog(
      this,
      {
        title: id ? _('Change item') : _('Add an item'),
        draft,
        saveLabel: id ? _('Save') : _('Add'),
        sheets: this._model.itemSheets,
        refOptions: this._itemRefOptions(id, opened, () => form),
        fullView: this.fullView,
      },
      (saved) => callbacks.saveItem({ id, draft: saved, opened }),
    )
    this._itemDialog = form
    this._itemFormOf = { id, opened }
    form.setGone(!this._hasItem(id))
    form.dialog.connect('closed', () => {
      if (this._itemDialog === form) this._itemDialog = null
    })
  }

  /** The form goes away for the tap on the map and comes back as it was: what it holds is saved by its button only. */
  private _itemRefOptions(id: string | null, opened: ItemDraft, form: () => ItemDialog | null): ComponentRefOptions {
    return {
      ...this._callbacks?.refOptions(),
      pickArrival: (ask) => {
        const open = form()
        if (!open) return
        const leave = () => {
          ask.leave()
          open.dialog.force_close()
        }
        this.askActionArrival?.({ kind: 'item', id, draft: open.draft(), opened }, { ...ask, leave })
      },
    }
  }

  /** Put an item's form up again as `form` holds it, with the action at `place` open. */
  showItemAction(form: ItemForm, place: ActionPlace, then: () => void): void {
    this.openSection('items')
    this._showItemForm(form)
    this._itemDialog?.revealAction(place, then)
  }

  /** Hold on to a form somebody left for the map and did not come back to; the Game page opens with it. */
  keepItemForm(form: ItemForm, place: ActionPlace): void {
    this._keptItemForm = { form, place, project: this._model?.projectResource?.path ?? null }
  }

  private _showKeptItemForm(): void {
    const kept = this._keptItemForm
    this._keptItemForm = null
    if (!kept || kept.project !== (this._model?.projectResource?.path ?? null)) return
    this.showItemAction(kept.form, kept.place, () => {})
  }

  /** What using the item does, as the open form holds it; `null` without one. */
  itemActions(): readonly ActionData[] | null {
    return this._itemDialog?.draft().useActions ?? null
  }

  setItemActions(actions: readonly ActionData[]): void {
    this._itemDialog?.setUseActions(actions)
  }

  /** `win.edit-item`: open that item's form on Game › Items. */
  editItem(id: string): void {
    this.openSection('items')
    const row = this._model?.items.find((i) => i.id === id)
    if (row) this._editItem(row)
  }

  /** `win.edit-task`: open that task's page on Game › Tasks. */
  editTask(id: string): void {
    this.openSection('tasks')
    this._tasks_page.editTask(id)
  }

  // ────────────────────────────────────────────────────────────
  // Routines
  // ────────────────────────────────────────────────────────────

  private _routineDialog: RoutineDialog | null = null
  /** The project the open routine page belongs to; a copy of a project shares routine ids. */
  private _routineProject: string | null = null
  /** The routine being removed here, so its page closes without a word. */
  private _removingRoutine: string | null = null
  private _itemDialog: ItemDialog | null = null
  /** The item the open form is about, and what the form held when it was opened. */
  private _itemFormOf: Omit<ItemForm, 'draft'> = { id: null, opened: EMPTY_ITEM_DRAFT }
  private _keptItemForm: { form: ItemForm; place: ActionPlace; project: string | null } | null = null
  /** Set by the window: where a teleport in the list of an item or a routine goes. */
  askActionArrival: AskActionArrival | null = null
  private readonly _routineRows = new Map<string, Adw.ActionRow>()

  private _setRoutines(rows: readonly RoutineRow[]): void {
    for (const row of this._routineRows.values()) this._routines_list.remove(row)
    this._routineRows.clear()
    for (const row of rows) {
      const widget = buildRoutineRow(row, () => this.editRoutine(row.id))
      this._routines_list.append(widget)
      this._routineRows.set(row.id, widget)
    }
    this._routines_list.set_visible(rows.length > 0)
    this._routines_empty.set_visible(rows.length === 0)
  }

  /** Bring an open routine page or item form up to the project; a routine removed elsewhere closes its page. */
  private _updateDialogs(model: GameViewModel | null): void {
    const callbacks = this._callbacks
    const open = this._routineDialog
    if (!callbacks) return
    if (open) {
      const row = openRoutineRow(open.routineId, this._routineProject, model)
      const isSameProject = model !== null && this._routineProject === (model.projectResource?.path ?? null)
      if (row) open.update(row, this._routineRefOptions(open.routineId))
      else if (isSameProject && this._removingRoutine !== open.routineId) open.gone()
      else open.discard()
    }
    if (this._textsProject === (model?.projectResource?.path ?? null)) this._textsPage?.update()
    else this._textsPage?.discard()
    const { id, opened } = this._itemFormOf
    if (model) {
      this._itemDialog?.setRefOptions(this._itemRefOptions(id, opened, () => this._itemDialog))
      this._itemDialog?.setGone(!this._hasItem(id))
    } else this._itemDialog?.dialog.force_close()
  }

  /** `true` for a new item as well: nobody can have removed it. */
  private _hasItem(id: string | null): boolean {
    return id === null || (this._model?.items.some((item) => item.id === id) ?? false)
  }

  /** Ask for a name and land on the new routine's page; a name already taken opens that routine. */
  private _newRoutine(): void {
    void promptNewRoutine(this).then((name) => {
      const model = this._model
      if (!name || !model || !this._callbacks) return
      const taken = model.routines.map((r) => ({ value: r.id, label: r.name }))
      const id = existingRoutineId(name, taken) ?? this._callbacks.createRoutine(name)
      if (id) this.editRoutine(id)
    })
  }

  private _routineRefOptions(id: string): ComponentRefOptions {
    return {
      ...this._callbacks?.refOptions(),
      pickArrival: (ask) => {
        const leave = () => {
          ask.leave()
          this._routineDialog?.close()
        }
        this.askActionArrival?.({ kind: 'routine', id }, { ...ask, leave })
      },
    }
  }

  /** Open a routine's page with the action at `place` open. */
  showRoutineAction(id: string, place: ActionPlace, then: () => void): void {
    this.editRoutine(id)
    this._routineDialog?.revealAction(place, then)
  }

  /** `win.edit-routine`: `''` makes a new routine, an id opens that one's page. */
  editRoutine(id: string): void {
    this.openSection('routines')
    if (id === '') {
      this._newRoutine()
      return
    }
    const callbacks = this._callbacks
    const row = this._model?.routines.find((r) => r.id === id)
    if (!callbacks || !row || this._routineDialog?.routineId === id) return
    this._routineDialog?.close()
    this._routineProject = this._model?.projectResource?.path ?? null
    const open = presentRoutineDialog(this, row, this._routineRefOptions(id), this.fullView, {
      save: (routine) => callbacks.saveRoutine(routine),
      remove: () => {
        this._removingRoutine = id
        callbacks.removeRoutine(id)
        this._removingRoutine = null
      },
      open: (link) => this._activateLink(link),
    })
    this._routineDialog = open
    open.onClosed(() => {
      if (this._routineDialog !== open) return
      this._routineDialog = null
      // The list was rebuilt behind the page, so the row that opened it is a new one.
      this._routineRows.get(id)?.grab_focus()
    })
  }

  /** Rebuild the Items list: one expandable row per item, its usages inside. */
  private _itemRows: readonly ItemRow[] = []
  private _itemIcons = new Map<string, Gdk.Paintable>()

  /** Pictures for the rows, which arrive after the page itself. */
  setItemIcons(icons: Map<string, Gdk.Paintable>): void {
    this._itemIcons = icons
    this._setItems(this._itemRows)
  }

  private _setItems(rows: readonly ItemRow[]): void {
    this._itemRows = rows
    let child = this._items_list.get_first_child()
    while (child) {
      const next = child.get_next_sibling()
      this._items_list.remove(child)
      child = next
    }
    for (const row of rows) {
      this._items_list.append(
        buildItemRow(
          row,
          (link) => this._activateLink(link),
          () => this._editItem(row),
          () => this._callbacks?.removeItem(row.id),
          this._itemIcons.get(row.id) ?? null,
        ),
      )
    }
    this._items_list.set_visible(rows.length > 0)
    this._items_empty.set_visible(rows.length === 0)
  }

  // ────────────────────────────────────────────────────────────
  // Flags
  // ────────────────────────────────────────────────────────────

  private _renameFlag(row: FlagRow): void {
    void promptRename(this, { heading: _('Rename flag'), current: row.name }).then((name) => {
      if (name) this._callbacks?.renameFlag(row.id, name)
    })
  }

  /** Rebuild the Flags list: one expandable row per flag, its usages inside. */
  private _setFlags(rows: readonly FlagRow[]): void {
    let child = this._flags_list.get_first_child()
    while (child) {
      const next = child.get_next_sibling()
      this._flags_list.remove(child)
      child = next
    }
    for (const row of rows) {
      this._flags_list.append(
        buildFlagRow(
          row,
          (link) => this._activateLink(link),
          () => this._callbacks?.removeFlag(row.id),
          () => this._renameFlag(row),
        ),
      )
    }
    this._flags_list.set_visible(rows.length > 0)
    this._flags_empty.set_visible(rows.length === 0)
  }

  // ────────────────────────────────────────────────────────────
  // Start
  // ────────────────────────────────────────────────────────────

  private _pickStartMap(): void {
    const model = this._model
    if (!model) return
    presentStartMapDialog(
      this,
      { maps: model.maps, projectResource: model.projectResource, currentMapId: model.startMap?.id ?? null },
      (mapId) => this._callbacks?.setStartMap(mapId),
    )
  }

  private _pickHero(): void {
    const model = this._model
    if (!model) return
    presentHeroDialog(this, { characters: model.characters, currentHeroId: model.hero?.id ?? null }, (characterId) =>
      this._callbacks?.setHero(characterId),
    )
  }

  // ────────────────────────────────────────────────────────────
  // Rules
  // ────────────────────────────────────────────────────────────

  /**
   * Removers for the rows currently in the two rule groups.
   *
   * Closures rather than `{ group, row }` pairs because the always-on
   * rows live inside an `Adw.ExpanderRow`, which takes them through
   * `add_row` and gives them back through `remove` — a different method
   * from the `Adw.PreferencesGroup` the switchable rows sit in.
   */
  private _ruleRows: Array<() => void> = []

  /**
   * Rebuild the Rules group from the model.
   *
   * One `Adw.ExpanderRow` per switchable system: `show-enable-switch`
   * makes the switch the on/off and the body the expert surface, so a
   * child flips the switch without ever expanding and an expert expands
   * without ever flipping. The base layer goes into one collapsed
   * "Built in" expander instead — there is nothing to decide there, so a
   * child's Game page should not carry four locked rows.
   *
   * With no switchable system in this build the first group hides
   * itself: an empty titled group with a description reads as broken.
   */
  private _setGameRules(model: GameRulesModel | null): void {
    for (const remove of this._ruleRows) remove()
    this._ruleRows = []
    if (!model) {
      this._game_rules.set_visible(false)
      this._hasAlwaysOn = false
      this._syncAlwaysOn()
      return
    }

    for (const rule of model.switchable) {
      const row = this._buildSwitchableRow(rule)
      this._addRule(row)
      // Below the switch it goes with, and only while that is on.
      if (rule.id === FIGHTING && model.heartsEmpty) {
        this._addRule(heartsEmptyRow(model.heartsEmpty, (choice) => this._callbacks?.setHeartsEmpty(choice)))
      }
    }
    for (const rule of model.alwaysOn) {
      const row = new Adw.ActionRow({ title: _(rule.label), subtitle: _(rule.kidLabel), sensitive: false })
      row.add_prefix(new Gtk.Image({ iconName: rule.icon }))
      this._built_in_row.add_row(row)
      this._ruleRows.push(() => this._built_in_row.remove(row))
    }
    this._game_rules.set_visible(model.switchable.length > 0)
    this._hasAlwaysOn = model.alwaysOn.length > 0
    this._syncAlwaysOn()
  }

  private _addRule(row: Gtk.Widget): void {
    this._game_rules.add(row)
    this._ruleRows.push(() => this._game_rules.remove(row))
  }

  protected override _onFullViewChanged(_fullView: boolean): void {
    this._syncAlwaysOn()
  }

  /** The base layer is a Full view detail: Simple view shows only what the child can switch. */
  private _syncAlwaysOn(): void {
    this._always_on.set_visible(this._hasAlwaysOn && this.fullView)
  }

  /** One switchable system: switch in the header, expert detail in the body. */
  private _buildSwitchableRow(rule: GameRuleRow): Adw.ExpanderRow {
    const row = new Adw.ExpanderRow({
      title: _(rule.label),
      subtitle: ruleSubtitle(rule),
      subtitleLines: 3,
      showEnableSwitch: true,
      enableExpansion: rule.enabled,
    })
    row.add_prefix(new Gtk.Image({ iconName: rule.icon }))

    if (rule.alsoEnables.length > 0) {
      row.add_row(
        new Adw.ActionRow({ title: _('Also turns on'), subtitle: rule.alsoEnables.map((name) => _(name)).join(', ') }),
      )
    }
    row.add_row(new Adw.ActionRow({ title: _('Used by'), subtitle: describeUsage(rule.usage) }))

    // A system another enabled system requires cannot be switched off:
    // doing so would leave the dependent half-wired. The subtitle
    // already says which one.
    if (rule.neededBy.length > 0) row.set_sensitive(false)

    // Connected on the row itself, not through the view's SignalScope:
    // the row is discarded and rebuilt on every refresh, so the handler
    // dies with it — a scope handler would instead be dropped at the
    // next unmap and never reconnected.
    row.connect('notify::enable-expansion', () => this._onRuleToggled(rule, row))
    return row
  }

  /**
   * A switch flip. Turning ON is immediate. Turning OFF is dormant, not
   * destructive — it writes `enabled: false` and removes nothing —
   * so the only question is whether anything in the project will go
   * quiet, and the dialog exists to say nothing is lost. A system
   * nothing uses asks nothing.
   */
  private _onRuleToggled(rule: GameRuleRow, row: Adw.ExpanderRow): void {
    if (this._loading) return
    const enabled = row.get_enable_expansion()
    if (enabled || isUnused(rule.usage)) {
      this._callbacks?.setGameSystemEnabled(rule.id, enabled)
      return
    }
    confirmRuleSwitchOff(this, rule, (confirmed) => {
      if (confirmed) {
        this._callbacks?.setGameSystemEnabled(rule.id, false)
        return
      }
      // Cancelling has to put the switch back, and that write must not
      // read as a second user flip.
      this._loading = true
      row.set_enable_expansion(true)
      this._loading = false
    })
  }

  // ────────────────────────────────────────────────────────────
  // Credits
  // ────────────────────────────────────────────────────────────

  // ────────────────────────────────────────────────────────────
  // Languages
  // ────────────────────────────────────────────────────────────

  private _languageRows: Adw.ActionRow[] = []

  /** Rebuild the language rows (the add row stays last) and the "Test in" picker. */
  private _setLanguages(languages: readonly LanguageRow[]): void {
    for (const row of this._languageRows) this._languages_group.remove(row)
    this._languageRows = []
    this._languages_group.remove(this._add_language_row)
    for (const language of languages) {
      const row = this._buildLanguageRow(language)
      this._languages_group.add(row)
      this._languageRows.push(row)
    }
    this._languages_group.add(this._add_language_row)

    this._test_group.set_visible(languages.length >= 2)
    this._test_language_row.set_model(Gtk.StringList.new(languages.map((l) => l.label)))
    const locale = this._callbacks?.testLocale()
    const selected = languages.findIndex((l) => (locale === undefined ? l.isDefault : l.code === locale))
    this._test_language_row.set_selected(Math.max(0, selected))
  }

  private _buildLanguageRow(language: LanguageRow): Adw.ActionRow {
    const row = new Adw.ActionRow({ title: language.label, useMarkup: false })
    const missing = missingWords(language.missing)
    if (!language.isDefault) row.set_subtitle(missing)
    else row.set_subtitle(language.missing > 0 ? `${_('Default')} · ${missing}` : _('Default'))
    row.set_activatable(true)
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
    row.connect('activated', () => this.openTexts(language.code))
    return row
  }

  private _addLanguage(): void {
    const callbacks = this._callbacks
    const languages = this._model?.languages
    if (!callbacks || !languages) return
    const taken = languages.map((l) => l.code)
    presentLanguagePicker(this, taken, (code) => {
      this._changeLanguages(addLanguage(this._currentLanguages(), code))
    })
  }

  private _textsPage: TextsPage | null = null
  /** The project the open page of texts belongs to. */
  private _textsProject: string | null = null

  /** Open the page with the texts of the game in one of its languages. */
  openTexts(code: string): void {
    const callbacks = this._callbacks
    const language = this._model?.languages.find((l) => l.code === code)
    if (!callbacks || !language) return
    this._textsPage?.close()
    const page = new TextsPage(callbacks.textsIn(code), language, {
      play: () => {
        callbacks.setTestLocale(language.isDefault ? undefined : code)
        this.activate_action('win.play-from-start', null)
      },
      makeDefault: () => this._changeLanguages(makeDefaultLanguage(this._currentLanguages(), code)),
      remove: () => this._removeLanguage(code),
      open: (link) => this._activateLink(link),
    })
    this._textsPage = page
    this._textsProject = this._model?.projectResource?.path ?? null
    page.onClosed(() => {
      if (this._textsPage === page) this._textsPage = null
    })
    page.present(this)
  }

  /** Store the words of a text field nobody left yet. */
  finishTyping(): void {
    this._textsPage?.flush()
  }

  private _removeLanguage(code: string): void {
    const language = this._model?.languages.find((l) => l.code === code)
    if (!language) return
    const change = () => this._changeLanguages(removeLanguage(this._currentLanguages(), code))
    const remove = () => (this._textsPage ? this._textsPage.takeAway(change) : change())
    if (language.hasText) confirmLanguageRemoval(this, language.label, remove)
    else remove()
  }

  private _changeLanguages(next: ProjectLanguages | null): void {
    if (next) this._callbacks?.setLanguages(next)
  }

  /** The languages block the rows were built from, read fresh so a peer's edit isn't overwritten. */
  private _currentLanguages(): ProjectLanguages {
    const rows = this._model?.languages ?? []
    const fallback = rows.find((l) => l.isDefault)?.code ?? 'en'
    return { default: fallback, others: rows.filter((l) => !l.isDefault).map((l) => l.code) }
  }

  private _onTestLanguagePicked(): void {
    if (this._loading) return
    const languages = this._model?.languages ?? []
    const picked = languages[this._test_language_row.get_selected()]
    if (!picked) return
    // The default is "no choice": it follows the game if its default changes.
    const locale = picked.isDefault ? undefined : picked.code
    if (locale === this._callbacks?.testLocale()) return
    this._callbacks?.setTestLocale(locale)
  }

  private _creditRows: Adw.ActionRow[] = []

  /**
   * Rebuild the Credits group: one row per entry, the add row last (a
   * group appends, so it is taken out and put back). The empty state is
   * the group's description, shown only while there is nothing listed.
   */
  private _setCredits(credits: readonly CreditEntry[]): void {
    for (const row of this._creditRows) this._credits_group.remove(row)
    this._creditRows = []
    this._credits_group.remove(this._add_credit_row)
    for (const entry of credits) {
      const row = this._buildCreditRow(entry)
      this._credits_group.add(row)
      this._creditRows.push(row)
    }
    this._credits_group.add(this._add_credit_row)
    this._credits_group.set_description(credits.length === 0 ? _('Say who made the pictures and sounds') : '')
  }

  private _buildCreditRow(entry: CreditEntry): Adw.ActionRow {
    const subtitle = [CREDIT_ROLE_LABELS[entry.role](), entry.license].filter(Boolean).join(' · ')
    // Names and licences are user data (or a peer's): never markup.
    const row = new Adw.ActionRow({ title: entry.name, subtitle, useMarkup: false, activatable: true, titleLines: 2 })
    // Only an http(s) url gets a link, whoever wrote it.
    const url = safeCreditUrl(entry.url)
    if (url) {
      const link = new Gtk.Button({
        iconName: 'adw-external-link-symbolic',
        valign: Gtk.Align.CENTER,
        tooltipText: _('Open web page'),
      })
      link.add_css_class('flat')
      link.update_property([Gtk.AccessibleProperty.LABEL], [_('Open web page')])
      link.connect('clicked', () => {
        new Gtk.UriLauncher({ uri: url }).launch(this.get_root() as Gtk.Window | null, null, null)
      })
      row.add_suffix(link)
    }
    row.add_suffix(new Gtk.Image({ iconName: 'go-next-symbolic' }))
    row.connect('activated', () => this._editCredit(entry))
    return row
  }

  /** `win.edit-credit`: `''` opens the add form, an id that entry's edit form. */
  editCredit(id: string): void {
    this.openSection('about')
    if (id === '') {
      this._editCredit(null)
      return
    }
    const entry = this._model?.credits.find((c) => c.id === id)
    if (entry) this._editCredit(entry)
  }

  /** Add (`entry` null) or edit one credit; every outcome is one whole-list write. */
  private _editCredit(entry: CreditEntry | null): void {
    const callbacks = this._callbacks
    if (!callbacks || !this._model) return
    const draft: CreditDraft = entry ? draftOfCredit(entry) : emptyCreditDraft()
    presentCreditDialog(
      this,
      { title: entry ? _('Edit credit') : _('Add someone'), draft, saveLabel: entry ? _('Save') : _('Add') },
      (saved) => {
        const current = this._model?.credits ?? []
        if (entry) callbacks.setCredits(replaceCredit(current, creditFromDraft(saved, entry.id), entry))
        else callbacks.setCredits(addCredit(current, creditFromDraft(saved, newCreditId(current))))
      },
      entry ? () => callbacks.removeCredit(entry.id) : null,
    )
  }

  // ────────────────────────────────────────────────────────────
  // About
  // ────────────────────────────────────────────────────────────

  /**
   * Open the project folder in the file manager — the Full-view answer
   * to "where does this game actually live", replacing a path row that
   * could only be read.
   */
  private _showFolder(): void {
    const path = this._model?.path
    if (!path) return
    const launcher = new Gtk.FileLauncher({ file: Gio.File.new_for_path(path) })
    launcher.open_containing_folder(this.get_root() as Gtk.Window | null, null, null)
  }
}

/** The About row's lines: what a player finds, and what only a touchscreen adds. Empty = nothing. */
function playerOptionsSubtitle({ always, touch }: PlayerOptionsSummary): string {
  const extra = touch.join(', ')
  if (always.length === 0) return extra && _('On a touchscreen only, under Pause → Options: %s').replace('%s', extra)
  const lines = [_('Under Pause → Options: %s').replace('%s', always.join(', '))]
  if (extra) lines.push(_('On a touchscreen also: %s').replace('%s', extra))
  return lines.join('\n')
}

/**
 * The lines under a rule's name: what it is, what turning it on puts in
 * front of you, and — when it is locked on — what is holding it there.
 */
function ruleSubtitle(rule: GameRuleRow): string {
  const lines = [_(rule.kidLabel)]
  if (rule.adds.length > 0) {
    const names = rule.adds.map((name) => _(name)).join(', ')
    lines.push(
      rule.addsMore > 0
        ? ngettext('Adds: %s and %d more', 'Adds: %s and %d more', rule.addsMore)
            .replace('%s', names)
            .replace('%d', String(rule.addsMore))
        : _('Adds: %s').replace('%s', names),
    )
  }
  if (rule.neededBy.length > 0)
    lines.push(_('Needed by %s').replace('%s', rule.neededBy.map((name) => _(name)).join(', ')))
  return lines.join('\n')
}

GObject.type_ensure(GameView.$gtype)
