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
  WornSheet,
} from '@pixelrpg/engine'
import { textLanguages } from '@pixelrpg/engine'
import {
  type ActionPlace,
  type ComponentRefOptions,
  existingRoutineId,
  MapPreview,
  ProjectMenuButton,
  promptNewRoutine,
  RosterChip,
  discardChildren,
  SignalScope,
  whenShown,
  calmNumberRow,
  ProjectField,
  followNumber,
  GAME_PAGE_TITLES,
  promptRename,
  UntilShown,
  makeTogether,
  playAsSeveral,
  severalCanPlay,
} from '@pixelrpg/gjs'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'
import { gettext as _ } from 'gettext'

import type { UnseenKind } from '../services/thing-pictures.ts'
import type { LeftToDo } from '../services/left-to-do.ts'
import type { LanguageRow } from '../services/game-checkup.ts'
import { CHECKUP_MAX_ROWS_PER_KIND, type CheckupLink, type CheckupRow } from '../services/game-checkup.model.ts'
import { type ShownRow, withSolved } from '../services/solved-rows.ts'
import type { FlagRow } from '../services/game-flags.model.ts'
import type { AskOnMap } from '../services/action-asker.ts'
import { CoveringPageButtons } from './covering-page-buttons.ts'
import { DeletedRow } from './deleted-row.ts'
import { coverKey } from './game/cover-key.ts'
import { openRoutineRow, type RoutineRow } from '../services/game-routines.model.ts'
import type { ItemRow } from '../services/game-items.model.ts'
import type { GameSoundsModel } from '../services/game-sounds.model.ts'
import { wardrobeOf } from '../services/clothes.ts'
import type { ClothesWish, OnClothesDrawn } from '../services/draw-clothes.ts'
import { draftOfItem, EMPTY_ITEM_DRAFT, type ItemDraft, type ItemForm } from '../services/items-edit.ts'
import type { GameRulesModel, HeartsEmpty } from '../services/game-rules-model.ts'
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
} from '../services/credits-edit.ts'
import { addLanguage, makeDefaultLanguage, removeLanguage } from '../services/languages-edit.ts'
import {
  buildCheckupFixRow,
  buildCheckupGroup,
  buildCheckupRow,
  buildLeftGroup,
  meantSoButton,
} from './game/checkup-list.ts'
import { takeOffWords } from './game/checkup-words.ts'
import { CreditRow } from './game/credit-row.ts'
import { FlagListRow } from './game/flags-list.ts'
import { type ItemDialog, presentItemDialog } from './game/item-dialog.ts'
import type { Letters } from '../services/look-page.model.ts'
import type { LookScreenEdit } from '../services/look-screen.model.ts'
import type { LookScreen } from './game/look-screen.ts'
import { type LookModel, LookSection, type SkinCut } from './game/look-section.ts'
import { ItemPictures } from './game/item-pictures.ts'
import { ItemListRow, type ItemWithIcon } from './game/items-list.ts'
import { KeptRows } from './game/kept-rows.ts'
import { LanguageListRow } from './game/language-row.ts'
import { presentRoutineDialog, type RoutineDialog } from './game/routine-dialog.ts'
import { RoutineListRow } from './game/routines-list.ts'
import { TextsPage } from './game/texts-page.ts'
import type { TextsPageModel } from '../services/texts-page.model.ts'
import { SoundsPage, type SoundsPageCallbacks } from './game/sounds-page.ts'
import { TasksPage, type TasksPageCallbacks, type TasksPageModel } from './game/tasks-page.ts'
import { presentCreditDialog } from './game/credit-dialog.ts'
import {
  confirmLanguageRemoval,
  presentLanguagePicker,
  type HeroOption,
  presentHeroDialog,
  presentPlayerDialog,
  presentStartMapDialog,
  type StartMapOption,
} from './game/game-dialogs.ts'
import { type TitleModel, type TitlePictureChoice, TitlePictureRow } from './game/title-picture-row.ts'
import { RulesList } from './game/rules-list.ts'
import Template from './game-view.blp'
import { ResponsiveEditorView } from './responsive-editor-view.ts'
import { applyShellSidebarWidth, ShellSidebarHeader } from './shell-sidebar-header.ts'

// Force registration so the `$PixelRpgProjectMenuButton` and
// `$PixelRpgRosterChip` references in the blueprint resolve at parse time.
GObject.type_ensure(ProjectMenuButton.$gtype)
GObject.type_ensure(RosterChip.$gtype)
GObject.type_ensure(ShellSidebarHeader.$gtype)
GObject.type_ensure(LookSection.$gtype)
GObject.type_ensure(DeletedRow.$gtype)
GObject.type_ensure(TasksPage.$gtype)
GObject.type_ensure(SoundsPage.$gtype)

/** Sidebar label per section. */
const SECTION_TITLES: Record<GameSection, () => string> = GAME_PAGE_TITLES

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
  /** The switchable game systems + the always-on base layer. Asked for once somebody opens that section. */
  gameRules: () => GameRulesModel
  /** What stops the game from working, already ordered (`buildGameCheckup`). Asked for as `gameRules`. */
  checkup: () => readonly CheckupRow[]
  /** The map the game opens on, or `null` when none is set. */
  startMap: StartMapOption | null
  /** The character the player is, or `null` when none is set. */
  hero: HeroOption | null
  /** Who the further players are, as many as can play; `null` for one who looks like the hero. */
  moreHeroes: readonly (HeroOption | null)[]
  /** The title page, and the pictures of the project that can stand behind it. */
  title: TitleModel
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
  /** The sounds somebody put into the game, and what all of it sounds like. */
  sounds: GameSoundsModel
  /** Every routine with the places that run it. */
  routines: readonly RoutineRow[]
}

/** One language of the game as the Languages section shows it. */
export interface GameViewCallbacks {
  /** To what a row is about, on whatever page that is. */
  goTo: (link: CheckupLink) => void
  setProjectField: (field: GameProjectField, value: string) => void
  /** Switch one game system on or off (`__project/systems.set` via the ProjectStore). */
  setGameSystemEnabled: (id: string, enabled: boolean) => void
  /** What happens to a hero without hearts. */
  setHeartsEmpty: (choice: HeartsEmpty) => void
  /** How many can play together at one device. */
  setPlayers: (most: number) => void
  /** Give the hero what a fight needs; the window shows a toast with Undo. */
  giveHeroKit: () => void
  /** The same for the figure of a further player. */
  givePlayerKit: (characterId: string) => void
  mendEnemies: () => void
  /** Let the hero start those whose words and actions nothing starts; the window shows a toast with Undo. */
  mendSilent: () => void
  takeGoneOff: () => void
  /** Something nobody uses is meant to be so, or is to be shown again. */
  setMeantSo: (left: LeftToDo, isMeant: boolean) => void
  /** Let the hero walk over the bridges of an older game; the window shows a toast with Undo. */
  mendOldBridges: () => void
  /** Give a picture to all who have none; the window shows a toast with Undo. */
  givePictures: (kind: UnseenKind) => void
  /** Point the game at a different start map. */
  setStartMap: (mapId: string) => void
  /** Begin the game with its title page, or at once. */
  setTitlePage: (isOn: boolean) => void
  /** Put a picture behind the title page: one of the project's, a file, or none with `null`. */
  setTitlePicture: (picture: TitlePictureChoice) => void
  /** Make one character the hero. */
  setHero: (characterId: string) => void
  /** Say who a further player is; `null` = like the hero. */
  setMoreHero: (player: number, characterId: string | null) => void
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
  setTestLocale: (locale: string) => void
  /** Remove one flag; the controller refuses a used one and tells the user why. */
  removeFlag: (flagId: string) => void
  /** Give a flag another name; whatever uses it goes by its id. */
  renameFlag: (flagId: string, name: string) => void
  /** Create or change an item from its form; `false` when nothing was stored: the item is gone. */
  saveItem: (form: ItemForm) => boolean
  /** The pickers' options for the item dialog's action list. */
  refOptions: () => ComponentRefOptions
  /** Let the person draw what an item looks like on a figure. */
  drawClothes: (parent: Gtk.Widget, wish: ClothesWish, onDrawn: OnClothesDrawn) => void
  /** The form of an item is closed: the sheets drawn in it go, where nothing of `project` uses them. */
  clearDrawings: (project: GameProjectResource, drawn: readonly string[], worn: readonly WornSheet[]) => void
  /** Remove one item; the controller refuses a used one and tells the user why. */
  removeItem: (itemId: string) => void
  /** What the Tasks section and a task's page do. */
  tasks: TasksPageCallbacks
  /** What the Sounds section does; the view itself opens the places. */
  sounds: Omit<SoundsPageCallbacks, 'open'>
  /** Make an empty routine and return its id, or `null`. */
  createRoutine: (name: string) => string | null
  /** Store a routine as its page holds it now. */
  saveRoutine: (routine: RoutineDefinition) => void
  /** Remove one routine; the controller refuses a used one and tells the user why. */
  removeRoutine: (routineId: string) => void
}

/** From where a routine's page was opened. */
export interface RoutineVisit {
  /** Whether a row of the page may lead to another page of the window. */
  readonly mayLeave: boolean
  /** Called once the page is closed. */
  back(): void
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
  declare _left_group: Adw.PreferencesGroup
  declare _left_list: Gtk.ListBox
  declare _flags_list: Gtk.ListBox
  declare _flags_empty: Adw.StatusPage
  declare _deleted_items_row: DeletedRow
  declare _deleted_flags_row: DeletedRow
  declare _deleted_routines_row: DeletedRow
  declare _tasks_page: TasksPage
  declare _sounds_page: SoundsPage
  declare _items_list: Gtk.ListBox
  declare _items_empty: Adw.StatusPage
  declare _add_item_row: Adw.ButtonRow
  declare _routines_list: Gtk.ListBox
  declare _routines_empty: Adw.StatusPage
  declare _add_routine_row: Adw.ButtonRow
  declare _start_map_row: Adw.ActionRow
  declare _hero_row: Adw.ActionRow
  declare _player_2_row: Adw.ActionRow
  declare _player_3_row: Adw.ActionRow
  declare _player_4_row: Adw.ActionRow
  declare _start_group: Adw.PreferencesGroup
  declare _title_row: Adw.SwitchRow
  declare _game_rules: Adw.PreferencesGroup
  declare _play_as_several_button: Gtk.Button
  declare _play_as_several_content: Adw.ButtonContent
  declare _share_content: Adw.ButtonContent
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
  private _shownModel: GameViewModel | null = null
  /** Set while the project has changed and nobody asked for the page since. */
  private _fill: (() => void) | null = null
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
          'left_group',
          'left_list',
          'flags_list',
          'flags_empty',
          'deleted_items_row',
          'deleted_flags_row',
          'deleted_routines_row',
          'tasks_page',
          'sounds_page',
          'items_list',
          'items_empty',
          'add_item_row',
          'routines_list',
          'routines_empty',
          'add_routine_row',
          'start_map_row',
          'hero_row',
          'player_2_row',
          'player_3_row',
          'player_4_row',
          'start_group',
          'title_row',
          'game_rules',
          'play_as_several_button',
          'play_as_several_content',
          'share_content',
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
            'The open section: start, rules, languages, look, tasks, items, sounds, flags, routines, checkup or about',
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
  private readonly _coveringButtons: CoveringPageButtons

  private readonly _titlePicture: TitlePictureRow
  /** Each of these is made when it is opened: its rows grow with the game, or it has much to draw. */
  private readonly _untilShown = {
    rules: this._untilSectionShown('rules'),
    look: this._untilSectionShown('look'),
    items: this._untilSectionShown('items'),
    flags: this._untilSectionShown('flags'),
    routines: this._untilSectionShown('routines'),
    checkup: this._untilSectionShown('checkup'),
  }

  constructor() {
    super()
    this._texts = this._textFields()
    calmNumberRow(this._tilesize_row)
    applyShellSidebarWidth(this._split)
    this._coveringButtons = new CoveringPageButtons(this._content_header)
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
    this._titlePicture = new TitlePictureRow((picture) => this._callbacks?.setTitlePicture(picture))
    this._start_group.add(this._titlePicture.row)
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

  private _untilSectionShown(section: GameSection): UntilShown {
    return new UntilShown(this._section_stack.get_child_by_name(section) as Gtk.Widget)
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
    this._closeRoutinePages((page) => page.discard())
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
    this._coveringButtons.setCovering(collapsed)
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
    // A page change while a breakpoint hides the window for a frame fills nothing, and nobody asks again.
    // Not at once: on a usual visit the model comes right after this, and would be built twice.
    whenShown(this, () => this._catchUp(), GLib.PRIORITY_HIGH_IDLE)
    whenShown(this, () => this._showKeptItemForm())
    this.signals.connect(this, 'notify::section', () => this._forgetSolved())
    this.signals.connect(this._tilesize_row, 'notify::value', () => {
      if (this._loading) return
      this._callbacks?.setProjectField('tileSize', String(Math.round(this._tilesize_row.get_value())))
    })
    this.signals.connect(this._start_map_row, 'activated', () => this._pickStartMap())
    this.signals.connect(this._hero_row, 'activated', () => this._pickHero())
    this._playerRows.forEach((row, i) => {
      this.signals.connect(row, 'activated', () => this._pickMoreHero(i + 2))
    })
    this.signals.connect(this._title_row, 'notify::active', () => {
      if (!this._loading) this._callbacks?.setTitlePage(this._title_row.get_active())
    })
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
    this._forgetSolved()
    this.signals.disconnectAll()
    super.vfunc_unmap()
  }

  private _textFields(): Record<Exclude<GameProjectField, 'tileSize'>, ProjectField> {
    const field = (name: Exclude<GameProjectField, 'tileSize'>, row: Adw.EntryRow) =>
      new ProjectField(row, {
        isName: name === 'name',
        write: (words) => {
          this._callbacks?.setProjectField(name, words.trim())
          // An own edit builds no page anew; an empty name is not taken.
          if (name === 'name' && words.trim()) this._about_name_row.set_subtitle(words.trim())
        },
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

  /** `pages`: where something can be brought back. */
  showDeleted(pages: ReadonlySet<string>): void {
    for (const row of [this._deleted_items_row, this._deleted_flags_row, this._deleted_routines_row]) row.showFor(pages)
    this._tasks_page.showDeleted(pages)
  }

  bindCallbacks(callbacks: GameViewCallbacks): void {
    this._callbacks = callbacks
    this._tasks_page.bindCallbacks(callbacks.tasks)
    this._sounds_page.bindCallbacks({ ...callbacks.sounds, open: (link) => this._activateLink(link) })
  }

  /**
   * Have `fill` hand in a new model: now where somebody sees the page or a form,
   * else when it is asked for. The model reads every map and every list of
   * actions, and a hidden page took that time from each edit elsewhere.
   */
  fillWith(fill: () => void): void {
    this._fill = fill
    const root = this.get_root()
    const isFormOpen = root instanceof Adw.ApplicationWindow && root.get_visible_dialog() !== null
    if (this.get_mapped() || isFormOpen) this._catchUp()
  }

  private _catchUp(): void {
    const fill = this._fill
    this._fill = null
    fill?.()
  }

  /** The project as it is now, also where the page itself waits to be shown. */
  private get _model(): GameViewModel | null {
    this._catchUp()
    return this._shownModel
  }

  /** Replace the whole view from a freshly built model. */
  setData(model: GameViewModel | null): void {
    this._fill = null
    this._shownModel = model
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
      this._title_row,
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
    this._playerRows.forEach((row, i) => {
      row.set_visible(i < (model?.moreHeroes.length ?? 0))
      row.set_subtitle(model?.moreHeroes[i]?.name ?? _('Looks like the hero'))
    })
    this._title_row.set_active(model?.title.isOn ?? true)
    this._titlePicture.show(model?.title ?? null)
    this._setCover(model)
    this._untilShown.checkup.fillWith(() => this._setCheckup(model?.checkup() ?? []))
    this._setCredits(model?.credits ?? [])
    this._setLanguages(model?.languages ?? [])
    this._untilShown.look.fillWith(() => {
      if (model) this._look_section.setLook(model.look)
    })
    this._look_section.set_sensitive(model !== null)
    this._untilShown.flags.fillWith(() => this._setFlags(model?.flags ?? []))
    this._tasks_page.setData(model?.tasks ?? null)
    this._itemRows = model?.items ?? []
    this._untilShown.items.fillWith(() => this._showItems())
    this._sounds_page.setData(model?.sounds ?? null)
    this._untilShown.routines.fillWith(() => this._setRoutines(model?.routines ?? []))
    this._updateDialogs(model)
    this._untilShown.rules.fillWith(() => this._setGameRules(model?.gameRules() ?? null))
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
   * Rebuild the Checkup list; what was put right here stays, ticked ({@link withSolved}). Every row is a deep link into the thing
   * that needs doing (§ 4.5), except "no start map" with maps to choose
   * from: that one is answered by the Start group right below, so the
   * row opens its picker rather than sending anyone anywhere.
   */
  private _setCheckup(all: readonly CheckupRow[]): void {
    this._setLeft(all.filter(({ severity }) => severity === 'note'))
    const found = all.filter(({ severity }) => severity !== 'note')
    this._checkupFound = all
    const shown = withSolved(this._checkupShown, found, this._checkupPressed)
    this._checkupShown = shown
    discardChildren(this._checkup_list)
    const lastPicture = shown.findLast(({ row }) => row.fact.kind === 'picture-missing')?.row
    for (const { row, solved } of shown) {
      const { places } = row
      this._checkup_list.append(
        places && !solved
          ? buildCheckupGroup({ ...row, places }, (link) => this._activateLink(link), this._checkupUnfolded)
          : buildCheckupRow(row, solved ? null : this._checkupActivation(row), solved),
      )
      const fix = this._checkupFix(row, row === lastPicture)
      if (!fix) continue
      const button = buildCheckupFixRow(fix.title, () => {
        this._checkupPressed.add(row.id)
        fix.press()
      })
      button.set_sensitive(!solved)
      this._checkup_list.append(button)
    }
    this._checkup_list.set_visible(shown.length > 0)
    this._checkup_clear.set_visible(shown.length === 0)
  }

  /** What is no fault, below the rest: the game has no end yet, and what nobody uses. */
  private _setLeft(notes: readonly CheckupRow[]): void {
    discardChildren(this._left_list)
    this._itemPictures.letGo()
    const count = notes.reduce((sum, { left = [] }) => sum + left.length, 0)
    for (const row of notes) {
      const { left } = row
      this._left_list.append(
        left
          ? buildLeftGroup({ ...row, left }, count <= CHECKUP_MAX_ROWS_PER_KIND, {
              follow: (link) => this._activateLink(link),
              setMeantSo: (one, isMeant) => this._putAway(left, one, isMeant),
              opened: this._leftOpened,
              pictures: this._itemPictures,
            })
          : buildCheckupRow(row, this._checkupActivation(row)),
      )
    }
    this._left_group.set_visible(notes.length > 0)
    // In a new game only "no end yet" stands here, and that says it all.
    this._left_group.set_title(count > 0 ? _('Not finished yet') : '')
    this._left_group.set_description(count > 0 ? _('Nothing here is wrong. Tap ✓ if it is meant so.') : null)
  }

  private readonly _leftOpened = new Map<string, boolean>()

  /** The rows are made anew by that: the keyboard goes on with the next one. */
  private _putAway(rows: readonly LeftToDo[], left: LeftToDo, isMeant: boolean): void {
    const at = rows.indexOf(left)
    const next = rows[at + 1] ?? rows[at - 1]
    this._callbacks?.setMeantSo(left, isMeant)
    const button = next && meantSoButton(this._left_list, next)
    ;(button ?? this._left_list.get_first_child())?.grab_focus()
  }

  /** What was found last, what the page shows of it, and which findings a button here was pressed for. */
  private _checkupFound: readonly CheckupRow[] = []
  private _checkupShown: readonly ShownRow<CheckupRow>[] = []
  private readonly _checkupPressed = new Set<string>()
  /** The findings that are open to name everybody: they stay so when somebody comes back from one. */
  private readonly _checkupUnfolded = new Set<string>()

  /** Somebody left the page: the next visit shows only what is still to do. */
  private _forgetSolved(): void {
    if (this._checkupPressed.size === 0) return
    this._checkupPressed.clear()
    this._setCheckup(this._checkupFound)
  }

  /** The button under a finding that puts it right on the spot. */
  private _checkupFix({ fact }: CheckupRow, isLastPicture: boolean): { title: string; press: () => void } | null {
    switch (fact.kind) {
      case 'picture-missing':
        if (!isLastPicture) return null
        return { title: _('Try again'), press: () => this.activate_action('win.retry-pictures', null) }
      case 'hard-to-read':
        return { title: _('Use the default colours'), press: () => this._callbacks?.useDefaultColours() }
      case 'hero-cannot-fight':
        return { title: _('Fix'), press: () => this._callbacks?.giveHeroKit() }
      case 'player-cannot-fight':
        return { title: _('Fix'), press: () => this._callbacks?.givePlayerKit(fact.id) }
      case 'old-bridges':
        return { title: _('Fix'), press: () => this._callbacks?.mendOldBridges() }
      case 'half-enemy':
        return { title: _('Fix'), press: () => this._callbacks?.mendEnemies() }
      case 'silent':
        return { title: _('Fix'), press: () => this._callbacks?.mendSilent() }
      case 'things-gone':
        return { title: takeOffWords(fact), press: () => this._callbacks?.takeGoneOff() }
      case 'system-off':
        return {
          title: _('Turn on “%s”').replace('%s', () => _(fact.label)),
          press: () => this._callbacks?.setGameSystemEnabled(fact.systemId, true),
        }
      case 'enemy-unseen':
        return { title: _('Give a picture'), press: () => this._callbacks?.givePictures('enemy') }
      case 'person-unseen':
        return { title: _('Give a picture'), press: () => this._callbacks?.givePictures('npc') }
      default:
        return null
    }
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

  /** To the page, and the row of it, that a row here is about. */
  private _activateLink(link: CheckupLink): void {
    this._callbacks?.goTo(link)
  }

  // ────────────────────────────────────────────────────────────
  // Items
  // ────────────────────────────────────────────────────────────

  /** Add (`row` null) or change one item through the form. */
  private _editItem(row: ItemRow | null): void {
    const callbacks = this._callbacks
    if (!callbacks || !this._model) return
    const languages = textLanguages(this._model.projectResource?.data)
    const draft = row ? draftOfItem(row.item, languages) : { ...EMPTY_ITEM_DRAFT }
    this._showItemForm({ id: row?.id ?? null, draft, opened: draft })
  }

  private _showItemForm({ id, draft, opened, drawn = [] }: ItemForm): void {
    const callbacks = this._callbacks
    if (!callbacks || !this._model) return
    const project = this._model.projectResource
    const clear = (ids: readonly string[]) => project && callbacks.clearDrawings(project, ids, form.draft().sheets)
    // A new item has no id yet; what is drawn for it must not turn up in the form of the next one.
    const clothesOf = id ?? GLib.uuid_string_random()
    const form: ItemDialog = presentItemDialog(
      this,
      {
        title: id ? _('Change item') : _('Add an item'),
        draft,
        itemId: id ?? undefined,
        saveLabel: id ? _('Save') : _('Add'),
        isNew: id === null,
        refOptions: this._itemRefOptions(id, opened),
        fullView: this.fullView,
        drawClothes: (parent, wish, onDrawn) =>
          callbacks.drawClothes(parent, { ...wish, itemId: clothesOf }, (sheetId, loose) => {
            onDrawn(sheetId)
            if (!loose) return
            if (this._itemDialog === form) this._drawnInForm.push(loose)
            else clear([loose])
          }),
        wardrobe: () => wardrobeOf(this._model?.projectResource ?? { data: null, spriteSets: new Map() }, uiLocale()),
      },
      (saved) => callbacks.saveItem({ id, draft: saved, opened }),
    )
    this._itemDialog = form
    this._itemFormOf = { id, opened }
    this._drawnInForm = [...drawn]
    form.setGone(!this._hasItem(id))
    form.dialog.connect('closed', () => {
      if (this._itemDialog !== form) return
      this._itemDialog = null
      clear(this._drawnInForm)
    })
  }

  /** The form goes away for the tap on the map and comes back as it was: what it holds is saved by its button only. */
  private _itemRefOptions(id: string | null, opened: ItemDraft): ComponentRefOptions {
    return {
      ...this._callbacks?.refOptions(),
      askOnMap: (ask) => {
        // Not the form itself: its list has these options, and the two would hold each other for ever.
        const open = this._itemDialog
        if (!open) return
        const leave = () => {
          ask.leave()
          // It comes back with what was drawn in it.
          this._drawnInForm = []
          open.dialog.force_close()
        }
        const drawn = [...this._drawnInForm]
        this.askOnMap?.({ kind: 'item', id, draft: open.draft(), opened, drawn }, { ...ask, leave })
      },
    }
  }

  /** Put an item's form up again as `form` holds it, with the action at `place` open. */
  showItemAction(form: ItemForm, place: ActionPlace, then: () => void): void {
    this.openSection('items')
    this._showItemForm(form)
    this._itemDialog?.revealAction(place, then)
  }

  /** The action at `place` of the item whose form is open. */
  revealItemAction(place: ActionPlace, then: () => void): void {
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
    this._catchUp()
    this.openSection('tasks')
    this._tasks_page.editTask(id)
  }

  // ────────────────────────────────────────────────────────────
  // Routines
  // ────────────────────────────────────────────────────────────

  /** The open routine pages, the one on top last: the list of one can run another, and lead to it. */
  private readonly _routinePages: RoutineDialog[] = []
  /** The project the open routine pages belong to; a copy of a project shares routine ids. */
  private _routineProject: string | null = null
  /** The routine being removed here, so its page closes without a word. */
  private _removingRoutine: string | null = null
  private _itemDialog: ItemDialog | null = null
  /** The item the open form is about, and what the form held when it was opened. */
  private _itemFormOf: Omit<ItemForm, 'draft'> = { id: null, opened: EMPTY_ITEM_DRAFT }
  /** The sheets somebody drew in the open form. */
  private _drawnInForm: string[] = []
  private _keptItemForm: { form: ItemForm; place: ActionPlace; project: string | null } | null = null
  /** Set by the window: where a teleport in the list of an item or a routine goes. */
  askOnMap: AskOnMap | null = null

  private readonly _routineRows = new KeptRows<RoutineRow>(
    () => this._routines_list,
    ({ id }) => id,
    (row) => new RoutineListRow(row, () => this.editRoutine(row.id)),
  )

  private _setRoutines(rows: readonly RoutineRow[]): void {
    this._routineRows.show(rows)
    this._routines_list.set_visible(rows.length > 0)
    this._routines_empty.set_visible(rows.length === 0)
  }

  /** Bring an open routine page or item form up to the project; a routine removed elsewhere closes its page. */
  private _updateDialogs(model: GameViewModel | null): void {
    const callbacks = this._callbacks
    if (!callbacks) return
    for (const open of this._routinePages.toReversed()) {
      const row = openRoutineRow(open.routineId, this._routineProject, model)
      const isSameProject = model !== null && this._routineProject === (model.projectResource?.path ?? null)
      if (row) open.update(row, this._routineRefOptions(open.routineId, open.mayLeave))
      else if (isSameProject && this._removingRoutine !== open.routineId) open.gone()
      else open.discard()
    }
    if (this._textsProject === (model?.projectResource?.path ?? null)) this._textsPage?.update()
    else this._textsPage?.discard()
    const { id, opened } = this._itemFormOf
    if (model) {
      this._itemDialog?.setRefOptions(this._itemRefOptions(id, opened))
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

  /** From the top down, so no page is left without the one below it. */
  private _closeRoutinePages(close: (page: RoutineDialog) => void = (page) => page.close()): void {
    for (const page of this._routinePages.toReversed()) close(page)
  }

  private _routineRefOptions(id: string, mayLeave: boolean): ComponentRefOptions {
    // Above another dialog the map cannot be tapped, so a teleport is set in numbers there.
    if (!mayLeave) return this._callbacks?.refOptions() ?? {}
    return {
      ...this._callbacks?.refOptions(),
      askOnMap: (ask) => {
        const leave = () => {
          ask.leave()
          this._closeRoutinePages()
        }
        this.askOnMap?.({ kind: 'routine', id }, { ...ask, leave })
      },
    }
  }

  /** Open a routine's page with the action at `place` open. */
  showRoutineAction(id: string, place: ActionPlace, then: () => void): void {
    this.editRoutine(id)
    this._routinePages.at(-1)?.revealAction(place, then)
  }

  /** `win.edit-routine`: `''` makes a new routine, an id opens that one's page. */
  editRoutine(id: string): void {
    this.openSection('routines')
    if (id === '') {
      this._newRoutine()
      return
    }
    if (this._showOpenRoutine(id)) return
    this._closeRoutinePages()
    this._presentRoutine(id, this, {
      mayLeave: true,
      back: () => void this._routineRows.widget(id)?.grab_focus(),
    })
  }

  /**
   * `win.visit-routine`: a routine's page over whatever `parent` shows, so
   * closing it leads back to the action that runs it. `mayLeave: false` over
   * another dialog, which a way to a map would have to close with all it holds.
   */
  visitRoutine(id: string, parent: Gtk.Widget, visit: RoutineVisit): void {
    if (!this._showOpenRoutine(id)) this._presentRoutine(id, parent, visit)
  }

  /** Whether routine `id` has a page already; what lies above it closes. */
  private _showOpenRoutine(id: string): boolean {
    const at = this._routinePages.findIndex((page) => page.routineId === id)
    if (at < 0) return false
    for (const above of this._routinePages.slice(at + 1).toReversed()) above.close()
    return true
  }

  private _presentRoutine(id: string, parent: Gtk.Widget, { mayLeave, back }: RoutineVisit): void {
    const callbacks = this._callbacks
    const row = this._model?.routines.find((r) => r.id === id)
    if (!callbacks || !row) return
    this._routineProject = this._model?.projectResource?.path ?? null
    const look = { refOptions: this._routineRefOptions(id, mayLeave), fullView: this.fullView, mayLeave }
    const open = presentRoutineDialog(parent, row, look, {
      save: (routine) => callbacks.saveRoutine(routine),
      remove: () => {
        this._removingRoutine = id
        callbacks.removeRoutine(id)
        this._removingRoutine = null
      },
      open: (link) => this._activateLink(link),
    })
    this._routinePages.push(open)
    open.onClosed(() => {
      const at = this._routinePages.indexOf(open)
      if (at < 0) return
      this._routinePages.splice(at, 1)
      back()
    })
  }

  private _itemRows: readonly ItemRow[] = []
  private readonly _itemPictures = new ItemPictures()
  private readonly _itemListRows = new KeptRows<ItemWithIcon>(
    () => this._items_list,
    ({ row }) => row.id,
    (item) =>
      new ItemListRow(item, {
        onOpen: (link) => this._activateLink(link),
        onEdit: (row) => this._editItem(row),
        onRemove: (row) => this._callbacks?.removeItem(row.id),
      }),
  )

  /** Pictures for the rows, which arrive after the page itself. */
  setItemIcons(icons: Map<string, Gdk.Paintable>): void {
    this._itemPictures.set(icons)
    this._untilShown.items.fillWith(() => this._showItems())
  }

  private _showItems(): void {
    const rows = this._itemRows
    this._itemListRows.show(rows.map((row) => ({ row, icon: this._itemPictures.iconOf(row.id) })))
    this._items_list.set_visible(rows.length > 0)
    this._items_empty.set_visible(rows.length === 0)
  }

  // ────────────────────────────────────────────────────────────
  // Flags
  // ────────────────────────────────────────────────────────────

  private _renameFlag(row: FlagRow): void {
    void promptRename(this, { heading: _('Rename'), current: row.name }).then((name) => {
      if (name) this._callbacks?.renameFlag(row.id, name)
    })
  }

  private readonly _flagRows = new KeptRows<FlagRow>(
    () => this._flags_list,
    ({ id }) => id,
    (flag) =>
      new FlagListRow(flag, {
        onOpen: (link) => this._activateLink(link),
        onRemove: (row) => this._callbacks?.removeFlag(row.id),
        onRename: (row) => this._renameFlag(row),
      }),
  )

  private _setFlags(rows: readonly FlagRow[]): void {
    this._flagRows.show(rows)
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
    const { characters, hero } = model
    const pictureSheet = this._callbacks?.refOptions().pictureSheet
    presentHeroDialog(this, { characters, currentHeroId: hero?.id ?? null, pictureSheet }, (characterId) =>
      this._callbacks?.setHero(characterId),
    )
  }

  /** Those of the players after the first, the second player's first. */
  private get _playerRows(): readonly Adw.ActionRow[] {
    return [this._player_2_row, this._player_3_row, this._player_4_row]
  }

  private _pickMoreHero(player: number): void {
    const model = this._model
    if (!model) return
    const { characters, hero, moreHeroes } = model
    const title = this._playerRows[player - 2].get_title()
    const currentId = moreHeroes[player - 2]?.id ?? null
    const pictureSheet = this._callbacks?.refOptions().pictureSheet
    presentPlayerDialog(this, { title, characters, currentId, hero, pictureSheet }, (characterId) =>
      this._callbacks?.setMoreHero(player, characterId),
    )
  }

  // ────────────────────────────────────────────────────────────
  // Rules
  // ────────────────────────────────────────────────────────────

  private _rulesList: RulesList | null = null

  override setPlayers(players: number): void {
    super.setPlayers(players)
    this._play_as_several_button.set_visible(severalCanPlay(players))
    this._play_as_several_content.set_label(playAsSeveral(players))
    this._share_content.set_label(makeTogether(players))
  }

  /**
   * Show the rules of the game.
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
  _setGameRules(model: GameRulesModel | null): void {
    this._game_rules.set_visible(!!model && model.switchable.length > 0)
    if (model) {
      this._rulesList ??= this._buildRules(model)
      this._rulesList.show(model)
    }
    this._hasAlwaysOn = !!model && model.alwaysOn.length > 0
    this._syncAlwaysOn()
  }

  private _buildRules(model: GameRulesModel): RulesList {
    for (const rule of model.alwaysOn) {
      const row = new Adw.ActionRow({ title: _(rule.label), subtitle: _(rule.kidLabel), sensitive: false })
      row.add_prefix(new Gtk.Image({ iconName: rule.icon }))
      this._built_in_row.add_row(row)
    }
    return new RulesList(this._game_rules, {
      onSwitch: (id, enabled) => this._callbacks?.setGameSystemEnabled(id, enabled),
      onHeartsEmpty: (choice) => this._callbacks?.setHeartsEmpty(choice),
      onPlayers: (most) => this._callbacks?.setPlayers(most),
    })
  }

  protected override _onFullViewChanged(_fullView: boolean): void {
    this._syncAlwaysOn()
  }

  /** The base layer is a Full view detail: Simple view shows only what the child can switch. */
  private _syncAlwaysOn(): void {
    this._always_on.set_visible(this._hasAlwaysOn && this.fullView)
  }

  // ────────────────────────────────────────────────────────────
  // Credits
  // ────────────────────────────────────────────────────────────

  // ────────────────────────────────────────────────────────────
  // Languages
  // ────────────────────────────────────────────────────────────

  /** The rows stand above the add row, in the list the group made for it. */
  private readonly _languageRows = new KeptRows<LanguageRow>(
    () => this._add_language_row.get_parent() as Gtk.ListBox,
    ({ code }) => code,
    (language) => new LanguageListRow(language, () => this.openTexts(language.code)),
  )
  private _testLanguages = ''

  /** The language rows and the "Test in" picker. */
  private _setLanguages(languages: readonly LanguageRow[]): void {
    this._languageRows.show(languages)

    this._test_group.set_visible(languages.length >= 2)
    const labels = languages.map((l) => l.label)
    // Another model would shut the list somebody has open.
    if (this._testLanguages !== labels.join('\n')) this._test_language_row.set_model(Gtk.StringList.new(labels))
    this._testLanguages = labels.join('\n')
    const locale = this._callbacks?.testLocale()
    const selected = languages.findIndex((l) => (locale === undefined ? l.isDefault : l.code === locale))
    this._test_language_row.set_selected(Math.max(0, selected))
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
        callbacks.setTestLocale(code)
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
    const locale = this._callbacks?.testLocale()
    if (locale === undefined ? picked.isDefault : locale === picked.code) return
    // Also the default by its name: without a choice the language of the device comes first.
    this._callbacks?.setTestLocale(picked.code)
  }

  private readonly _creditRows = new KeptRows<CreditEntry>(
    () => this._add_credit_row.get_parent() as Gtk.ListBox,
    ({ id }) => id,
    (entry) => new CreditRow(entry, (held) => this._editCredit(held)),
  )

  /** The empty state is the group's description, shown only while there is nothing listed. */
  _setCredits(credits: readonly CreditEntry[]): void {
    this._creditRows.show(credits)
    this._credits_group.set_description(credits.length === 0 ? _('Say who made the pictures and sounds') : '')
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
        if (entry) callbacks.setCredits(replaceCredit(current, creditFromDraft(saved, entry), entry))
        else callbacks.setCredits(addCredit(current, creditFromDraft(saved, { id: newCreditId(current) })))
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
  if (always.length === 0)
    return extra && _('On a touchscreen only, under Pause → Options: %s').replace('%s', () => extra)
  const lines = [_('Under Pause → Options: %s').replace('%s', () => always.join(', '))]
  if (extra) lines.push(_('On a touchscreen also: %s').replace('%s', () => extra))
  return lines.join('\n')
}

GObject.type_ensure(GameView.$gtype)
