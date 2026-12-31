import { renameFlag } from './flags-edit.ts'
import {
  countGroundHoles,
  DEFAULT_ROLE_SOUNDS,
  EDITOR_CONSTANTS,
  effectiveLanguages,
  findArrivals,
  GAME_UI,
  hasTextIn,
  heroOfPlayer,
  localeLabel,
  type GameProjectData,
  type MapData,
  playersOf,
  textLanguages,
  type UiSkin,
  missingTextCount,
  resolveText,
  unreadEntriesOf,
  unreadNameOf,
  resolveTitle,
} from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'
import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { GdkSpriteSetResource } from '@pixelrpg/gjs'
import { drawClothes } from './draw-clothes.ts'
import { clearDrawings } from './drawn-in-form.ts'
import { giveStarterWords } from './starter-words.ts'
import { readBlankStarter } from './templates.ts'
import { uiLanguage } from '@pixelrpg/gjs/ui-locale'

import type { HeroOption, StartMapOption } from '../widgets/game/game-dialogs.ts'
import { pictureOf } from '../widgets/objects/object-gallery.ts'
import type { TitleModel, TitlePictureChoice } from '../widgets/game/title-picture-row.ts'
import type { GameView, GameViewModel, LanguageRow } from '../widgets/game-view.ts'
import { listCharacterViewModels } from './cast-controller-view-model.ts'
import { arrivalsInWalls } from './arrivals-in-walls.ts'
import { buildGameCheckup, type CheckupLink } from './game-checkup.model.ts'
import { editSkin } from './look-edit.ts'
import { editScreen } from './look-screen-edit.ts'
import { lookScreenModel } from './look-screen.model.ts'
import { lookChoices, withDefaultColours, withLetters, withPicture, withSkin, withTint } from './look-page.model.ts'
import { lettersOn, SkinCheck } from './skin-check.ts'
import { importSkinFile, type SkinFileProblem, skinTemplate } from './skin-import.ts'
import { loadStarterPacks } from './starter-pack-catalog.ts'
import { givePictures, type UnseenKind, unseenEnemies, unseenPeople } from './thing-pictures.ts'
import { selfTeleports } from './self-teleports.ts'
import { neverHappens } from './never-happens.ts'
import { systemsOffButUsed } from './systems-off-but-used.ts'
import { askForGoneAnswers } from './answers-asked-for.ts'
import { askForAbsent, askForGoneTasks, askForNobody, askForTooMany } from './people-asked-for.ts'
import { needGoneThings } from './things-steps-need.ts'
import { unfinishedThings } from './unfinished-things.ts'
import { askForGoldInVain, goldInVain } from './gold-in-vain.ts'
import { mendOldBridges, oldBridges } from './old-bridges.ts'
import { starterOf } from './starter-names.ts'
import { seenAtTheStart } from './seen-at-the-start.ts'
import { halfEnemies, mendEnemies } from './half-enemies.ts'
import { isMeantSo, leftToDo } from './left-to-do.ts'
import { neverLifted } from './never-lifted.ts'
import { mendSilent, silentThings } from './silent-things.ts'
import { walkersWithoutStops } from './walkers-without-stops.ts'
import { emptyLines, withoutWords } from './without-words.ts'
import {
  type FightingHost,
  FIGHTING,
  giveHeroKit,
  givePlayerKit,
  heroCannotFight,
  othersWhoCannotFight,
  turnFightingOn,
} from './hero-kit.ts'
import { buildFlagRows } from './game-flags.model.ts'
import { endFinding } from './reach/end-finding.ts'
import { goneFinding } from './reach/gone-finding.ts'
import { severalFinding } from './reach/several-finding.ts'
import { EndWatch } from './reach/end-watch.ts'
import { itemsNobodyGives } from './items-nobody-gives.ts'
import { tooFewKeys } from './too-few-keys.ts'
import { lostTaskRefs } from './lost-task-refs.ts'
import { startsTooMany } from './starts-too-many.ts'
import { tasksNeverDone } from './tasks-never-done.ts'
import {
  createTask,
  dropLeftoverFlag,
  moveTask,
  removeTaskWithUndo,
  saveTask,
  type TaskRemoveHost,
  TASKS,
  tasksOn,
} from './tasks-edit.ts'
import { unreadOnMaps } from './unread-on-maps.ts'
import { spriteSetLabel } from './figures.ts'
import { buildItemRows } from './game-items.model.ts'
import { buildGameSounds } from './game-sounds.model.ts'
import { removeSoundWithUndo, renameSound, type SoundRemoveHost } from './sound-bank-edit.ts'
import { buildRoutineRows } from './game-routines.model.ts'
import { type RoutineRemoveHost, removeRoutineWithUndo, saveRoutine } from './routines-edit.ts'
import { followItemPicture } from './item-picture.ts'
import { type ItemForm, type ItemRemoveHost, removeItemWithUndo, saveItemForm } from './items-edit.ts'
import { buildGameRulesModel, HeartsEmpty } from './game-rules-model.ts'
import { collectAtlasTeleports } from './project-loader.ts'
import { playerOptionsSummary } from './player-options-summary.model.ts'
import { pictureOptions } from './picture-options.ts'
import type { ProjectStore } from './project-store.ts'
import { projectFile } from './project-store-persistence.ts'
import { editTitle, type TitleDrawing, titleDrawings } from './title-edit.ts'
import { titlePicture } from './title-picture.ts'
import { removeCreditWithUndo } from './credits-edit.ts'
import { TextsPageModel } from './texts-page.model.ts'
import type { UndoOffer } from './undo-toasts.ts'
import type { RenameHost } from './same-name.ts'
import { type UsagePlace, usageOwnerLookup } from './usage-owner.model.ts'
import { walledIn } from './walled-in.ts'

const REBUILD_AFTER_MS = 150

/**
 * The map data currently in memory. Placements in unloaded maps are not
 * counted by the Game-rules usage numbers — the alternative is parsing
 * every map file to draw one subtitle.
 */
function loadedMapData(maps: Iterable<{ mapData?: MapData | null }>): MapData[] {
  return [...maps].flatMap((m) => (m.mapData ? [m.mapData] : []))
}

/** The Languages section's rows: default first, each with its missing-text count. */
function languageRows(data: GameProjectData, maps: readonly MapData[]): LanguageRow[] {
  const { default: fallback, others } = effectiveLanguages(data.languages)
  return [fallback, ...others].map((code) => ({
    code,
    label: localeLabel(code),
    isDefault: code === fallback,
    missing: missingTextCount(data, maps, code),
    hasText: hasTextIn(data, maps, code),
  }))
}

/** One map, as the start-map picker and the title-card cover read it. */
function mapOption(data: MapData): StartMapOption {
  return { id: data.id, name: data.name?.trim() || data.id }
}

/**
 * Owns the Game page's model: project metadata (name / author / version /
 * description / tile size) routed into the {@link ProjectStore} (the
 * single owner of project persistence + the `__project/meta.update` collab
 * broadcast), the checkup, the start map / hero pickers and the
 * game-rules model. The store's `project-meta-changed` /
 * `game-systems-changed` / `entity-library-changed` / `maps-changed`
 * events re-hydrate this view.
 */
/** The window's side of removing a credit: a toast with Undo. */
export interface CreditRemoveHost {
  /** To what a row of the Game page is about, on whatever page that is. */
  goTo(link: CheckupLink): void
  reportCreditRemoved(name: string, offer: UndoOffer): void
  /** "Test in": the language a run speaks (`undefined` = the project default). */
  testLocale(): string | undefined
  setTestLocale(locale: string): void
  /** A flag was removed: a toast with Undo. */
  reportFlagRemoved(name: string, offer: UndoOffer): void
  /** The project's own text colours were dropped: a toast with Undo. */
  reportDefaultColours(offer: UndoOffer): void
  /** The windows have another look: a toast with Undo. */
  reportLookChanged(offer: UndoOffer): void
  /** Let the user pick a file for the windows; `null` when it cannot be read. */
  chooseSkinFile(onChosen: (bytes: Uint8Array | null) => void): void
  /** Let the user save the picture to paint on. */
  saveSkinTemplate(png: Uint8Array): void
  /** The picked file does not fit: say why and offer the template again. */
  reportSkinFileProblem(problem: SkinFileProblem, saveTemplate: () => void): void
  /** Another flag has that name already. */
  reportFlagNameTaken(name: string): void
  /** A flag was kept because `count` places still name it. */
  reportFlagInUse(name: string, count: number): void
  /** The enemies without a picture have one now; `undo` takes it back. */
  reportSeen(kind: UnseenKind, offer: UndoOffer): void
  reportMended(offer: UndoOffer): void
  reportStarted(offer: UndoOffer): void
  /** One can walk over the bridges now. */
  reportBridgesOpen(offer: UndoOffer): void
  /** The sheet a picture is on could not be copied. */
  reportPictureFailed(): void
}

/** The window's side of removing an item, as {@link ItemRemoveHost}. */
export type GameHost = CreditRemoveHost &
  ItemRemoveHost &
  RoutineRemoveHost &
  SoundRemoveHost &
  TaskRemoveHost &
  FightingHost &
  RenameHost & {
    /** The game has another name: whoever was told the old one hears the new one. */
    gameRenamed(): void
    /** A part of the game was switched on along the way: say so, with Undo. */
    reportSystemTurnedOn(label: string, offer: UndoOffer): void
    /** The title page is another one now: say so, with Undo. */
    reportTitleChanged(offer: UndoOffer): void
    reportPictureUnreadable(): void
  }

/** What the flag a new task gets is named. */
function taskFlagName(title: string): string {
  // Translators: the name of a flag that says a task is done; %s is the task's title.
  return _('%s: done').replace('%s', () => title)
}

export class GameController {
  private readonly skinCheck = new SkinCheck(() => this._fill())

  constructor(
    private readonly view: GameView,
    private readonly store: ProjectStore,
    host: GameHost,
  ) {
    const refOptions = () => ({
      ...this.store.refOptions(),
      ...pictureOptions(this.store),
    })
    view.bindCallbacks({
      goTo: (link) => host.goTo(link),
      setProjectField: (field, value) => this.setProjectField(field, value, host),
      setGameSystemEnabled: (id, enabled) => this._switchSystem(id, enabled, host),
      // The default is not written down, so choosing it again leaves the project as it was.
      setHeartsEmpty: (choice) =>
        this.store.setGameSystemConfig(FIGHTING, 'heroGetsUp', choice === HeartsEmpty.GetsUp || undefined),
      setPlayers: (most) => this.store.setGameSystemConfig(GAME_UI, 'players', most > 1 ? most : undefined),
      giveHeroKit: () => {
        const kit = giveHeroKit(this.store)
        if (kit) host.reportFighting(kit, _('Ready the hero'), kit)
      },
      givePlayerKit: (characterId) => {
        const kit = givePlayerKit(this.store, characterId)
        if (kit)
          host.reportFighting(
            kit,
            _('Ready %s').replace('%s', () => kit.name ?? ''),
            kit,
          )
      },
      mendEnemies: () => {
        const offer = mendEnemies(this.store)
        if (offer) host.reportMended(offer)
      },
      setMeantSo: (left, isMeant) => {
        this.store.setMeantSo(left, isMeant)
        this._rebuild()
      },
      mendSilent: () => {
        const offer = mendSilent(this.store, this.store.mapDatas())
        if (offer) host.reportStarted(offer)
      },
      mendOldBridges: () => {
        const offer = mendOldBridges(this.store, starterOf)
        if (offer) host.reportBridgesOpen(offer)
      },
      drawClothes: (parent, wish, onDrawn) => void drawClothes(this.store, parent, wish, onDrawn),
      clearDrawings: (project, drawn, worn) => {
        // A copy of a game has the same ids.
        if (this.store.resource === project) clearDrawings(this.store, drawn, worn)
      },
      givePictures: (kind) => void this._givePictures(host, kind),
      setStartMap: (mapId) => {
        this.store.setStartMap(mapId)
      },
      setTitlePage: (isOn) => editTitle(this.store, { skip: !isOn }, (offer) => host.reportTitleChanged(offer)),
      setTitlePicture: (picture) => this._setTitlePicture(host, picture),
      setHero: (characterId) => this.store.setPlayerActor(characterId, 'cast'),
      setMoreHero: (player, characterId) => this.store.setMoreHero(player, characterId, 'cast'),
      useDefaultColours: () => editSkin(this.store, withDefaultColours, (offer) => host.reportDefaultColours(offer)),
      chooseSkin: (id) => this._changeLook(host, (skin) => withSkin(skin, id)),
      chooseTint: (colour) => this._changeLook(host, (skin) => withTint(skin, colour)),
      chooseLetters: (letters) => this._changeLook(host, (skin) => withLetters(skin, letters)),
      setSkinCut: (cut) => this._changeLook(host, (skin) => ({ ...skin, ...cut })),
      saveSkinTemplate: () => this._saveSkinTemplate(host),
      chooseSkinPicture: () => host.chooseSkinFile((bytes) => this._useSkinPicture(host, bytes)),
      editScreen: (edit) => editScreen(this.store, edit, (offer) => host.reportLookChanged(offer)),
      setCredits: (credits) => this.store.setCredits(credits),
      removeCredit: (id) => removeCreditWithUndo(this.store, host, id),
      setLanguages: (languages) => {
        const before = textLanguages(this.store.data)
        if (!this.store.setLanguages({ ...this.store.data?.languages, ...languages })) return
        const added = languages.others.filter((code) => code !== before.default && !before.others.includes(code))
        const starter = added.length > 0 ? readBlankStarter() : null
        for (const code of starter ? added : []) giveStarterWords(this.store, starter as GameProjectData, code)
      },
      textsIn: (locale) =>
        new TextsPageModel(this.store, locale, () =>
          this.store.data ? listCharacterViewModels(this.store.data).map(({ id }) => id) : [],
        ),
      testLocale: () => host.testLocale(),
      setTestLocale: (locale) => host.setTestLocale(locale),
      removeFlag: (flagId) => this._removeFlag(flagId, host),
      renameFlag: (flagId, name) => {
        if (renameFlag(this.store, flagId, name) === 'taken') host.reportFlagNameTaken(name)
      },
      saveItem: (form) => this._saveItem(form, host),
      refOptions,
      removeItem: (itemId) => this._removeItem(itemId, host),
      tasks: {
        create: (title) => this._createTask(title, host),
        save: (task) => void saveTask(this.store, task, taskFlagName),
        left: (taskId) => dropLeftoverFlag(this.store, taskId, taskFlagName),
        move: (taskId, by) => void moveTask(this.store, taskId, by),
        remove: (taskId) => void removeTaskWithUndo(this.store, host, taskId),
        turnOn: () => this.store.setGameSystemEnabled(TASKS, true),
        refOptions,
      },
      sounds: {
        rename: (id, name) => renameSound(this.store, id, name, uiLanguage()),
        remove: (id) => void removeSoundWithUndo(this.store, host, id, uiLanguage()),
        setRole: (role, soundId) =>
          this.store.setGameSystemConfig('audio', role, soundId === DEFAULT_ROLE_SOUNDS[role] ? undefined : soundId),
        refOptions: () => this.store.refOptions(),
      },
      createRoutine: (name) => this.store.createRoutine(name),
      saveRoutine: (routine) => {
        saveRoutine(this.store, routine)
      },
      removeRoutine: (routineId) => {
        removeRoutineWithUndo(this.store, host, routineId)
      },
    })
    store.on('project-changed', (project) => {
      if (!project) {
        this.view.setData(null)
        return
      }
      this._fill()
    })
    // An inbound peer meta update re-renders the metadata rows (local
    // edits don't, by design — no row re-render mid-typing).
    store.on('project-meta-changed', () => {
      if (this.store.project) this._fill()
    })
    // A switch flip here or on a peer changes which rows the page shows
    // and what "Used by" counts.
    store.on('game-systems-changed', () => {
      if (this.store.project) this._fill()
    })
    // The library is what "Used by" counts and where the hero comes
    // from, so it re-hydrates with it.
    store.on('entity-library-changed', () => {
      if (this.store.project) this._fill()
    })
    // The checkup reads every map and every door, and the title card
    // draws the start map — so adding, deleting or renaming a map, and
    // pointing the game at another one, all re-render this page.
    store.on('maps-changed', () => {
      if (this.store.project) this._fill()
    })
    // The language list, and with it every missing-text count.
    store.on('languages-changed', () => {
      if (this.store.project) this._fill()
    })
    // The checkup says whether bridges are walls.
    store.on('tile-properties-changed', () => {
      if (this.store.project) this._fill()
    })
    // A local edit or a peer's `__project/credits.set`.
    store.on('credits-changed', () => {
      if (this.store.project) this._fill()
    })
    // New, renamed or removed flags; map and library edits that change
    // what uses them already re-render through their own events.
    store.on('flags-changed', () => {
      if (this.store.project) this._fill()
    })
    // A routine names flags and items, and its name is in their "Used in" lists.
    store.on('routines-changed', () => {
      if (this.store.project) this._fill()
    })
    // The checkup reads the tasks, and they are in the "Used in" lists of flags and items.
    store.on('tasks-changed', () => {
      if (this.store.project) this._fill()
    })
    // The Look page shows the skin, the checkup reads its text colours.
    store.on('ui-changed', () => {
      if (this.store.project) this._fill()
    })
    // What the game can be heard with, and so what a player can change.
    store.on('sounds-changed', () => {
      if (this.store.project) this._fill()
    })
    // A thing on a map: a missing text less, somebody new who can walk.
    // A hidden page is rebuilt when it is shown again.
    store.on('things-changed', () => {
      if (this.view.get_mapped()) this._rebuildSoon()
    })
    // New, changed or removed items.
    store.on('items-changed', () => {
      if (this.store.project) this._fill()
    })
  }

  private _soon = 0
  private readonly _endWatch = new EndWatch(() => {
    if (this.store.project && this.view.get_mapped()) this._fill()
  })

  /** Once for a run of edits: a friend dragging a thing sends many. */
  private _rebuildSoon(): void {
    if (this._soon) return
    this._soon = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, REBUILD_AFTER_MS, () => {
      this._soon = 0
      if (this.store.project) this._fill()
      return GLib.SOURCE_REMOVE
    })
  }

  private _switchSystem(id: string, enabled: boolean, host: GameHost): void {
    if (id !== FIGHTING || !enabled) {
      this.store.setGameSystemEnabled(id, enabled)
      return
    }
    // A hero who was ready before needs no word about it: the switch shows the rest.
    const fight = turnFightingOn(this.store)
    if (fight && fight.hero !== 'ready') host.reportFighting(fight, _('Turn on fighting'), fight)
  }

  private _createTask(title: string, host: GameHost): { taskId: string; turnedOn: boolean } | null {
    const made = createTask(this.store, title, taskFlagName)
    if (made?.turnedOn) {
      host.reportSystemTurnedOn(_('Tasks'), {
        undo: () => this.store.setGameSystemEnabled(TASKS, false),
        left: () => !!this.store.data && tasksOn(this.store.data),
      })
    }
    return made
  }

  private _givingPictures = false

  private async _givePictures(host: GameHost, kind: UnseenKind): Promise<void> {
    const data = this.store.data
    if (this._givingPictures) return
    this._givingPictures = true
    try {
      const offer = await givePictures(this.store, loadStarterPacks(), kind)
      if (this.store.data !== data) return
      if (offer) host.reportSeen(kind, offer)
      else host.reportPictureFailed()
    } finally {
      this._givingPictures = false
    }
  }

  private _changeLook(host: GameHost, change: (skin: UiSkin) => UiSkin): void {
    editSkin(this.store, change, (offer) => host.reportLookChanged(offer))
  }

  private _saveSkinTemplate(host: GameHost): void {
    const resource = this.store.resource
    if (resource) host.saveSkinTemplate(skinTemplate(this.skinCheck.drawnSkin(resource).picture))
  }

  private _useSkinPicture(host: GameHost, bytes: Uint8Array | null): void {
    const png = bytes ? importSkinFile(bytes) : ({ kind: 'no-picture' } as const)
    if (!(png instanceof Uint8Array)) {
      host.reportSkinFileProblem(png, () => this._saveSkinTemplate(host))
      return
    }
    const image = this.store.addSkinPicture(png)
    if (image) this._changeLook(host, (skin) => withPicture(skin, image))
  }

  private _setTitlePicture(host: GameHost, picture: TitlePictureChoice): void {
    const report = (offer: UndoOffer) => host.reportTitleChanged(offer)
    if (!picture) {
      editTitle(this.store, { image: null }, report)
      return
    }
    const drawing = 'drawing' in picture ? this._titleDrawings().find(({ value }) => value === picture.drawing) : null
    const file = 'file' in picture ? picture.file : drawing?.path
    const png = file ? titlePicture(file) : null
    if (!file || !png) {
      host.reportPictureUnreadable()
      return
    }
    const name = drawing?.label ?? GLib.path_get_basename(file).replace(/\.\w+$/, '')
    const image = this.store.addTitlePicture(name, png)
    if (image) editTitle(this.store, { image }, report)
  }

  /** With the path of each file on this computer. */
  private _titleDrawings(): TitleDrawing[] {
    const resource = this.store.resource
    if (!resource) return []
    const drawings = titleDrawings([...resource.spriteSets.values()].map(({ data }) => data))
    return drawings.map((drawing) => ({ ...drawing, path: projectFile(resource.path, drawing.path) }))
  }

  private _titleModel(projectPath: string): TitleModel {
    const { skip, image } = resolveTitle(this.store.title() ?? undefined)
    return {
      isOn: !skip,
      picture: image && { name: image.id, file: projectFile(projectPath, image.path) },
      drawings: this._titleDrawings(),
    }
  }

  private _defaultLocale(): string {
    return effectiveLanguages(this.store.data?.languages).default
  }

  private _saveItem(form: ItemForm, host: RenameHost): boolean {
    const saved = saveItemForm(this.store, form, this.store.languages())
    const project = this.store.data
    if (!saved?.previous || !project) return saved !== null
    const packs = loadStarterPacks().map(({ pack }) => pack)
    for (const thing of followItemPicture(this.store.entities(), saved.previous, saved.item, { project, packs })) {
      this.store.upsertEntity(thing, 'game')
    }
    const locale = this._defaultLocale()
    const before = resolveText(saved.previous.name, locale, locale)
    if (before !== resolveText(saved.item.name, locale, locale)) {
      host.reportRenamed({ holder: { kind: 'item', id: saved.item.id }, own: saved.previous.name, before })
    }
    return true
  }

  private _removeItem(itemId: string, host: ItemRemoveHost): void {
    removeItemWithUndo(this.store, host, itemId, this._defaultLocale())
  }

  private _removeFlag(flagId: string, host: CreditRemoveHost): void {
    const result = this.store.removeFlag(flagId)
    if (result.removed) {
      const previous = result.previous
      this.store.deleted.keep({ kind: 'flag', flag: previous })
      host.reportFlagRemoved(previous.name, {
        undo: () => {
          if (this.store.upsertFlag(previous)) this.store.deleted.drop('flag', flagId)
        },
        left: () => this.store.flags().some((flag) => flag.id === flagId),
      })
    } else if ('reason' in result && result.reason === 'in-use') {
      const name = this.store.flags().find((f) => f.id === flagId)?.name ?? flagId
      host.reportFlagInUse(name, result.usage.length)
    }
  }

  /** Persist a single project-metadata field edit (no row re-render). */
  setProjectField(
    field: 'name' | 'author' | 'version' | 'description' | 'tileSize',
    value: string,
    host: Pick<GameHost, 'gameRenamed'>,
  ): void {
    const data = this.store.data
    if (!data) return
    if (field === 'name') {
      // A game without a name cannot be saved: the row shows the old one again.
      if (this.store.renameProject(value)) host.gameRenamed()
      else this._rebuild()
      return
    }
    if (field !== 'tileSize') {
      this.store.editProjectProperties({ [field]: value })
      return
    }
    const size = Number.parseInt(value, 10)
    if (Number.isFinite(size) && size > 0) this.store.editProjectProperties({ defaultTileSize: size })
  }

  /**
   * Re-read the project into the page. Text edits made on the map never
   * reach the store's events, so the Game page calls this on every visit
   * to keep the missing-text counts current.
   */
  refresh(): void {
    this.skinCheck.forget()
    if (this.store.project) this._fill()
  }

  private _fill(): void {
    this.view.fillWith(() => this._rebuild())
  }

  /**
   * Rebuild the whole view model in one shot: project metadata, the
   * checkup, the Start pickers' options and the game-rules model.
   */
  private _rebuild(): void {
    const resource = this.store.resource
    if (!resource?.data) {
      this._endWatch.stop()
      this.view.setData(null)
      return
    }
    const data = resource.data
    const props = data.properties ?? {}

    const maps = loadedMapData(resource.maps.values())
    const mapOptions = maps.map(mapOption)
    const looks = new Map(data.entityLibrary?.map((entity) => [entity.id, pictureOf(entity)]))
    const characters: HeroOption[] = listCharacterViewModels(data).map(({ id, name }) => ({
      id,
      name,
      picture: looks.get(id),
    }))
    const startMapId = this.store.startMapId()
    const heroId = data.playerActorId ?? null

    const drawn = this.skinCheck.drawnSkin(resource)
    const tileSize =
      typeof props.defaultTileSize === 'number' && props.defaultTileSize > 0
        ? props.defaultTileSize
        : EDITOR_CONSTANTS.DEFAULT_TILE_SIZE

    const languages = languageRows(data, maps)
    const doors = collectAtlasTeleports(maps, data.entityLibrary ?? [])
    const users = { project: data, maps, characterIds: characters.map((c) => c.id) }
    const neverDone = tasksNeverDone(users)
    const walked = this._endWatch.look(resource.path, { project: data, maps: [...resource.maps.values()] })
    const ownerOf = usageOwnerLookup(users)
    const placedAt = (place: UsagePlace) => ({
      mapId: place.mapId ?? '',
      placementId: place.placementId ?? '',
      name: ownerOf(place).ownerName,
    })
    const flags = buildFlagRows(users)
    const items = buildItemRows(users)
    const routines = buildRoutineRows(users)
    const sounds = buildGameSounds({
      ...users,
      usages: this.store.soundUsages(),
      sheetName: (id) => spriteSetLabel(id, resource.spriteSets.get(id)?.data),
      locale: uiLanguage(),
    })
    const model: GameViewModel = {
      name: data.name ?? '',
      author: typeof props.author === 'string' ? props.author : '',
      version: typeof props.version === 'string' ? props.version : '',
      description: typeof props.description === 'string' ? props.description : '',
      tileSize,
      path: resource.path,
      gameRules: buildGameRulesModel({ project: data, maps, spriteSets: resource.spriteSets }),
      checkup: buildGameCheckup({
        playerActorId: heroId,
        startMapId,
        maps: maps.map((map) => ({ ...mapOption(map), spriteSetIds: map.spriteSets?.map(({ id }) => id) })),
        doors,
        ways: findArrivals(data, maps).map(({ mapId, from }) => ({ from: from?.mapId ?? null, to: mapId })),
        arrivalsInWalls: arrivalsInWalls(doors, resource.maps),
        noEnd: endFinding(walked.end, users),
        goneTooEarly: goneFinding(walked.gone, users),
        forSeveral: severalFinding(walked.several, users),
        outOfReach: walked.shutIn.map(placedAt),
        walledIn: walledIn(data, resource.maps.values()),
        characterIds: characters.map((c) => c.id),
        missingPictures: resource.missingPictures(),
        unreadPieces: resource.sheetsWithUnreadPieces().map(({ spriteSetId, name, pieces }) => ({
          spriteSetId,
          pieces,
          name: spriteSetLabel(spriteSetId, resource.spriteSets.get(spriteSetId)?.data ?? { name }),
        })),
        missingMaps: resource.missingMaps(),
        unreadEntries: unreadEntriesOf(data).map(unreadNameOf),
        unreadOnMaps: unreadOnMaps(data, maps),
        hardToRead: this.skinCheck.hardToRead(resource),
        heroCannotFight: heroCannotFight(data),
        othersCannotFight: othersWhoCannotFight(data),
        oldBridges: oldBridges(resource.spriteSets, maps, starterOf).length > 0,
        halfEnemies: halfEnemies(data, maps),
        silentThings: silentThings(data, maps),
        withoutWords: withoutWords(data, maps),
        emptyLines: emptyLines(data, maps),
        neverLifted: neverLifted(data, maps),
        goldInVain: goldInVain(users),
        askForGoldInVain: askForGoldInVain(users),
        seenAtTheStart: seenAtTheStart(data, maps),
        systemsOff: systemsOffButUsed({ ...users, spriteSets: resource.spriteSets }),
        unseenEnemies: unseenEnemies(data).length,
        unseenPeople: unseenPeople(data).length,
        lostTaskRefs: lostTaskRefs(data, maps),
        tasksNeverDone: neverDone,
        groundHoles: [...resource.maps].map(([mapId, map]) => ({ mapId, count: countGroundHoles(map) })),
        languages,
        startsTooMany: startsTooMany(data, maps),
        withoutStops: walkersWithoutStops(data, maps),
        selfTeleports: selfTeleports(data, maps),
        neverHappens: neverHappens(users),
        itemsNobodyGives: itemsNobodyGives(users),
        tooFewKeys: tooFewKeys(users),
        askForNobody: askForNobody(users),
        askForAbsent: askForAbsent(users),
        askForTooMany: askForTooMany(users),
        askForGoneTasks: askForGoneTasks(users),
        askForGoneAnswers: askForGoneAnswers(users),
        needGoneThings: needGoneThings(users),
        unfinished: unfinishedThings(users),
        left: leftToDo({ project: data, maps, items, sounds: sounds.own, routines, flags }),
        isMeantSo: (left) => isMeantSo(data.properties, left),
      }),
      startMap: mapOptions.find((m) => m.id === startMapId) ?? null,
      hero: characters.find((c) => c.id === heroId) ?? null,
      moreHeroes: Array.from({ length: playersOf(data) - 1 }, (_none, i) => {
        const id = heroOfPlayer(data, i + 2)
        return characters.find((character) => character.id === id) ?? null
      }),
      title: this._titleModel(resource.path),
      maps: mapOptions,
      characters,
      projectResource: resource,
      credits: this.store.credits(),
      languages,
      playerOptions: playerOptionsSummary(data, uiLanguage()),
      look: {
        skin: data.ui?.skin,
        choices: lookChoices(data.ui?.skin),
        drawn,
        letters: lettersOn(drawn),
        screen: lookScreenModel(data, tileSize),
      },
      flags,
      items,
      sounds,
      routines,
      tasks: {
        project: resource.path,
        tasks: this.store.tasks(),
        languages: textLanguages(data),
        isOn: tasksOn(data),
        neverDone: neverDone.map(({ taskId }) => taskId),
      },
    }
    this.view.setData(model)
    void this._loadItemIcons(resource, model.items)
  }

  /**
   * Draw each item's picture from its sprite sheet and hand the pictures to
   * the list; the rows show the generic symbol until they arrive, and keep
   * it for an item with no picture or a sheet that will not load.
   */
  private async _loadItemIcons(
    resource: NonNullable<ProjectStore['resource']>,
    items: GameViewModel['items'],
  ): Promise<void> {
    const icons = new Map<string, Gdk.Paintable>()
    const sets = new Map<string, GdkSpriteSetResource | null>()
    for (const item of items) {
      if (!item.icon) continue
      const { spriteSetId, spriteId } = item.icon
      if (!sets.has(spriteSetId)) {
        const engineSet = resource.spriteSets.get(spriteSetId)
        sets.set(
          spriteSetId,
          engineSet ? await GdkSpriteSetResource.fromEngineResource(engineSet).catch(() => null) : null,
        )
      }
      const paintable = sets.get(spriteSetId)?.getSprite(spriteId)?.createPaintable({ keepAspectRatio: true })
      if (paintable) icons.set(item.id, paintable)
    }
    if (icons.size > 0) this.view.setItemIcons(icons)
  }
}
