/** The way through every page and dialog of the window, for the probes that look at all of them. A new dialog is listed here. */

import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { type GroundEdge, packedChange, type Picture, pictureOf, tilesOfPicture, withEdge } from '@pixelrpg/drawing'
import { hut as hutOf } from '@pixelrpg/drawing/huts'
import type { GameProjectData } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import {
  askWhere,
  loadPictureSheet,
  MovementChoice,
  pointedFigure,
  PRESENCE_ROW_NAME,
  presentAddActionDialog,
  presentFigurePoints,
  presentMovement,
  presentNewGround,
  presentPicturePicker,
  presentWayBackDialog,
} from '@pixelrpg/gjs'
import { atRest } from '@pixelrpg/gjs/at-rest'

import { drawFigure, drawLook } from '../services/draw-figure.ts'
import { drawOn, stepsOn } from '../services/draw-on-picture.ts'
import { drawPicture } from '../services/draw-picture.ts'
import { writeJsonFile } from '../services/file-io.ts'
import { KeptGames } from '../services/kept-games.ts'
import { movesInGame } from '../services/moves-in-game.ts'
import { listProposals } from '../services/open-proposal.ts'
import { keepPiece } from '../services/own-pieces.ts'
import { proposalFolder } from '../services/proposals.ts'
import { recordRecentProject, type RecentProjectEntry } from '../services/recent-projects.ts'
import { pullLarger } from '../services/pull-larger.ts'
import { pictureOptions } from '../services/picture-options.ts'
import type { GuestStage } from '../services/run-guest.ts'
import type { ViewName } from '../services/view-mode-map.ts'
import { askWhichPainted } from './carried-things-dialog.ts'
import { buildStopPlayingDialog, type GuestView } from './guest-view.ts'
import { GAMES_FOLDER } from '../services/new-game-folder.ts'
import { documentsDir } from '../services/own-game-files.ts'
import { offeredTemplates } from '../services/entity-templates.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { CoachMarksService } from '../services/coach-marks.service.ts'
import { CollabIdentityService } from '../services/collab-identity.service.ts'
import { EditorDefaultsService } from '../services/editor-defaults.service.ts'
import { PlayerOptionsService } from '../services/player-options.service.ts'
import { UiTierService } from '../services/ui-tier.service.ts'
import type { LoadedProject } from '../services/project-loader.ts'
import { openWindow } from './application-window.probe.ts'
import { presentTaskDialog } from './game/task-dialog.ts'
import { JoinDialog } from './join-dialog.ts'
import { askWayBack } from './way-back-dialog.ts'
import { askToEndForFriends } from './friends-question.ts'
import { askToPlayOn } from './play-on-question.ts'
import type { CastView } from './cast-view.ts'
import type { WelcomeView } from './welcome-view.ts'
import type { LibrarySearch } from './library-search.ts'
import type { ObjectsView } from './objects-view.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { wholePicture } from '../services/whole-picture.ts'
import { offerEarlierDays, presentEarlierDays } from './earlier-days-dialog.ts'
import { notMendedWords, notReturnedWords, presentDeleted, tellWhatIsMissing } from './deleted-parts-dialog.ts'
import { presentSpeedOfMany } from './speed-of-many.ts'
import { PreferencesDialog } from './preferences-dialog.ts'
import { presentDoorTargetDialog } from './scene-editor/door-target-dialog.ts'
import type { Walk } from './walk.test-data.ts'

/** Told of each place while it is open: its name, and the window or the dialog. `null` for a dialog that did not open. */
export type Look = (place: string, root: Gtk.Widget | null) => void | Promise<void>

/** What the page of whoever plays along looks like, one of each kind. */
const GUEST_STAGES: readonly (readonly [string, GuestStage])[] = [
  ['asked', { at: 'asked' }],
  ['the game comes', { at: 'coming', share: 0.4 }],
  ['in the run', { at: 'playing', looksOn: true }],
  ['searches', { at: 'searching' }],
  ['they build', { at: 'waiting', isBroken: false }],
  ['the changed game does not start', { at: 'waiting', isBroken: true }],
  ['turned away', { at: 'over', why: 'turned-away' }],
  ['cannot play', { at: 'over', why: 'unsupported' }],
]

export interface Parts {
  readonly _engineCtl: { ensureForMap(): Promise<void> }
  readonly _mapBehind: { end(): void }
  _guest_view: GuestView
  _welcome_view: WelcomeView
  _router: { setView(view: ViewName): void }
  _projectStore: ProjectStore
  _loadedProject: LoadedProject | null
  _projects: { load(path: string): Promise<string>; remember(): void }
  _winActions: { activate_action(name: string, value: GLib.Variant | null): void }
  _game_view: Gtk.Widget & {
    _pickStartMap(): void
    _pickHero(): void
    _pickMoreHero(player: number): void
    _addLanguage(): void
    _editItem(row: null): void
    editItem(id: string): void
    openTexts(code: string): void
  }
  _library_view: {
    navigation: Adw.NavigationSplitView
    castView: CastView
    objectsView: ObjectsView
    tilesView: { _selectedSpriteId: number; _presentShapeEditor(): void }
  }
  _scene_editor_view: Gtk.Widget & {
    populateFromProject(project: LoadedProject, sceneId: string): Promise<void>
    _openZoneSettings(id: string): void
    _mapData: { id: string; zones: { id: string }[] } | null
  }
  _atlas_view: { _atlas: { selectedId: string | null } }
}

/** In milliseconds: less than a message stays. */
const SETTLE_LIMIT = 1000

export function settle(): void {
  const context = GLib.MainContext.default()
  // A world that plays has the next picture ready at once where drawing is slow, and 300 of them take 20 seconds.
  const end = Date.now() + SETTLE_LIMIT
  for (let i = 0; i < 300 && Date.now() < end && context.iteration(false); i++);
}

/** The game that is open, one of the templates. */
export const GAME = 'harvest'

/** One of the last games, whose folder somebody moved or deleted. */
const GONE_GAME: RecentProjectEntry = {
  path: '/nowhere/game-project.json',
  name: 'Island',
  caption: '',
  openedAt: 1,
  missing: true,
  shared: false,
  own: false,
}

const EXAMPLE = { path: `${TEMPLATES_ROOT}/${GAME}/game-project.json`, name: 'Runaway Harvest' }

/** As long as a description gets: the big card has one, and a row. */
const WORDS_OF_A_GAME = 'The vegetables have woken up and run away. Help Granny before the harvest feast!'
const TOLD_GAMES = ['Harvest', 'Feast'].map(
  (name): RecentProjectEntry => ({
    ...GONE_GAME,
    ...EXAMPLE,
    name,
    caption: WORDS_OF_A_GAME,
    sceneCount: 12,
    missing: false,
  }),
)

export interface Size {
  readonly width: number
  readonly height: number
}

const DESK: Size = { width: 1280, height: 800 }

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const tilesIn = (picture: Picture, side: number) =>
  tilesOfPicture(picture, { width: side, height: side }).map((one) => ({ picture: one }))

/** A figure nobody has: only such a sheet may be deleted. */
export function addSpareFigure({ spriteSets }: GameProjectData, folder: string): void {
  const sheets = join(folder, 'spritesets')
  const corn = JSON.parse(readFileSync(join(sheets, 'corn.json'), 'utf8'))
  const spare = { ...corn, id: 'spare', name: 'Spare corn', image: { ...corn.image, path: 'spare.png' } }
  writeFileSync(join(sheets, 'spare.json'), JSON.stringify(spare))
  copyFileSync(join(sheets, 'corn.png'), join(sheets, 'spare.png'))
  spriteSets.push({
    id: 'spare',
    path: './spritesets/spare.json',
    type: 'spriteset',
    category: 'characters',
    firstGid: 1,
  })
}

/** The folder of the app for games, made if it is not there yet. */
export function ownGames(): string {
  const folder = join(documentsDir(), GAMES_FOLDER)
  mkdirSync(folder, { recursive: true })
  return folder
}

/**
 * `edit` changes the copy before it is opened. Without the engine every map is up at once: where there is no graphics
 * card it gives up only after 20 s. It has to be left out before the game opens, for that brings up the first map, and
 * one that is still loading takes what is chosen on it meanwhile along.
 */
export async function openGame(
  { width, height }: Size = DESK,
  edit: (project: GameProjectData, folder: string) => void = () => {},
  hasEngine = true,
  /** Where the copy goes; in {@link ownGames} it is a game of the person's own. */
  within = tmpdir(),
  template = GAME,
) {
  const { window, internals } = openWindow()
  window.set_default_size(width, height)
  window.present()
  const parts = internals as unknown as Parts
  if (!hasEngine) parts._engineCtl.ensureForMap = async () => {}
  // Not into the list of the person who runs this.
  parts._projects.remember = () => {}
  // A copy: some dialogs write what one does in them at once.
  const folder = mkdtempSync(join(within, 'names-'))
  cpSync(join(TEMPLATES_ROOT, template), folder, { recursive: true })
  const file = join(folder, 'game-project.json')
  const project = JSON.parse(readFileSync(file, 'utf8')) as GameProjectData
  edit(project, folder)
  writeFileSync(file, JSON.stringify(project))
  await parts._projects.load(file)
  settle()
  /** Without waiting for what comes of it: the app goes on looking through a large game for a while. */
  const ask = (name: string, value?: string) =>
    parts._winActions.activate_action(name, value === undefined ? null : GLib.Variant.new_string(value))
  const act = (name: string, value?: string) => {
    ask(name, value)
    settle()
  }
  const close = () => {
    // Also the world of a run, which would go on drawing into a window that is gone.
    parts._mapBehind.end()
    window.destroy()
    rmSync(folder, { recursive: true, force: true })
  }
  return { window, parts, ask, act, close }
}

function named(root: Gtk.Widget, name: string): Gtk.Widget | null {
  if (root.get_name() === name && root.get_mapped()) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = named(child, name)
    if (found) return found
  }
  return null
}

/** Whether a dialog is in the window, also one that is on its way out. */
function hasDialog(root: Gtk.Widget): boolean {
  if (root instanceof Adw.Dialog) return true
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) if (hasDialog(child)) return true
  return false
}

/** A map with people, zones and music. */
export const MAP = 'forest'

const GAME_SECTIONS = [
  'start',
  'rules',
  'languages',
  'look',
  'tasks',
  'items',
  'sounds',
  'flags',
  'routines',
  'checkup',
  'about',
]
const HALF_OF_SECTIONS = 5

/**
 * The lists beside the canvas are filled once the engine is up. Without a graphics card
 * (CI) it gives up after 20 s, so they are filled here then. A map that is not there is an
 * error, or its pages would be looked at empty and found in order. To look at them only: what is changed on them
 * is kept nowhere while the map itself is not on the screen, see {@link mapIsUp}.
 */
export async function mapIsOpen(parts: Parts, id = MAP): Promise<{ zones: { id: string }[] }> {
  const view = parts._scene_editor_view
  // The example opens on a map of its own, which may still be the one that is shown.
  const isOpen = () => view._mapData?.id === id
  for (let i = 0; i < 60 && !isOpen(); i++) await pause(50)
  if (!isOpen() && parts._loadedProject) await view.populateFromProject(parts._loadedProject, id)
  // Its lists are filled in a quiet moment.
  await atRest(parts._scene_editor_view)
  if (!view._mapData || !isOpen()) throw new Error(`The map ${id} did not open`)
  return view._mapData
}

/** The map is on the screen, and what is changed on its pages is kept. Needs GL. */
export async function mapIsUp(parts: Parts, id = MAP): Promise<void> {
  const engine = () => (parts._engineCtl as unknown as { engine: { currentMapId: string | null } | null }).engine
  await until(() => engine()?.currentMapId === id)
  if (engine()?.currentMapId !== id) throw new Error(`The map ${id} is not on the screen`)
  await mapIsOpen(parts, id)
}

type Act = (name: string, value?: string) => void
type LookAt = (place: string) => void | Promise<void>

/** One entry of each list of the Library, or more: the action that opens it, and its id. */
const LIBRARY_ENTRIES = {
  characters: [['open-character', 'owl']],
  things: [['open-object', 'garden-sign']],
  graphics: [
    ['open-tileset', MAP],
    ['open-appearance', 'people-child'],
  ],
} as const

/** Looks at the Library once it stands still. */
const libraryLook =
  ({ _library_view: { navigation } }: Parts, look: LookAt, walk: Walk) =>
  async (place: string) => {
    walk.does(`the library shows ${place}`)
    await atRest(navigation)
    await look(`library: ${place}`)
  }

/** The lists of these `chips`, a word that finds nothing in them, and their entries. */
async function seeLists(parts: Parts, act: Act, see: LookAt, chips: readonly (keyof typeof LIBRARY_ENTRIES)[]) {
  const { navigation, castView, objectsView, tilesView } = parts._library_view
  const lists = { characters: castView, things: objectsView, graphics: tilesView }
  for (const chip of chips) {
    const [list, entries] = [lists[chip], LIBRARY_ENTRIES[chip]]
    act('library-chip', chip)
    await see(chip)
    const { entry } = (list as unknown as { _search: LibrarySearch })._search
    entry.set_text('qqqq')
    entry.emit('search-changed')
    await see(`${chip}, nothing found`)
    entry.set_text('')
    entry.emit('search-changed')
    for (const [action, id] of entries) {
      act(action, id)
      await see(`${chip}, ${id}`)
      navigation.set_show_content(false)
    }
  }
}

/** Some of a list chosen, and the pages of a game that has none yet. */
async function seeChosenAndNone(parts: Parts, act: Act, see: LookAt): Promise<void> {
  const { castView, objectsView } = parts._library_view
  for (const { chip, list, id } of [
    { chip: 'characters', list: castView, id: 'owl' },
    { chip: 'things', list: objectsView, id: 'garden-sign' },
  ]) {
    act('library-chip', chip)
    list.activate_action('several.begin', GLib.Variant.new_string(id))
    await see(`${chip}, some chosen`)
    list.several.end()
  }
  castView.setCharacters([], new Map(), false, true)
  objectsView.setObjects([], false, true)
  for (const chip of ['characters', 'things']) {
    act('library-chip', chip)
    await see(`no ${chip}`)
  }
}

type OpenGame = Awaited<ReturnType<typeof openGame>>

/**
 * A long way in stages, each with a time of its own, and what belongs together is a chapter. They share one window,
 * so they go one after the other. A stage that takes over 10 s on a computer of usual speed is cut in two.
 */
export interface Tour {
  readonly stages: readonly { readonly chapter: string; readonly name: string; go(walk: Walk): Promise<void> }[]
  close(): void
}

type Way = (game: OpenGame, walk: Walk) => Promise<void>

/** `chapters`: the stages of each by their names. */
function tourOf(size: Size | undefined, chapters: Record<string, Record<string, Way>>): Tour {
  let game: OpenGame | null = null
  const ways = Object.entries(chapters).flatMap(([chapter, stages]) =>
    Object.entries(stages).map(([name, way]) => ({ chapter, name, way })),
  )
  const stages = ways.map(({ chapter, name, way }) => ({
    chapter,
    name,
    go: async (walk: Walk) => {
      walk.does('opens the game')
      // No engine: nothing here looks at the map itself, and without a graphics card (CI) it never comes.
      game ??= await openGame(size, undefined, false)
      await way(game, walk)
    },
  }))
  return { stages, close: () => game?.close() }
}

/** The page to draw on and nothing else. */
export const tourOfDrawing = (see: Look, size?: Size): Tour =>
  tourOf(size, { drawing: { 'the page to draw on': (game, walk) => seeDrawing(game, openerOf(see, game, walk)) } })

/** Every page of the window. */
export function tourOfPages(see: Look, size?: Size): Tour {
  const lookOf =
    ({ window }: OpenGame, walk: Walk) =>
    async (place: string) => {
      walk.at(place, 'is looked at')
      await see(place, window)
      walk.does('goes to the next page')
    }
  const seeSections = async (game: OpenGame, walk: Walk, sections: readonly string[]) => {
    for (const section of sections) {
      game.act('mode', 'game')
      game.act('game-section', section)
      await lookOf(game, walk)(`game: ${section}`)
    }
  }
  const seeWorldAndGame = async (game: OpenGame, walk: Walk) => {
    // The example opens on its first map.
    game.act('mode', 'world')
    await lookOf(game, walk)('world')
    await seeSections(game, walk, GAME_SECTIONS.slice(0, HALF_OF_SECTIONS))
  }
  const inLibrary =
    (way: (parts: Parts, act: Act, see: LookAt) => Promise<void>): Way =>
    async (game, walk) => {
      game.act('mode', 'library')
      await way(game.parts, game.act, libraryLook(game.parts, lookOf(game, walk), walk))
    }
  const seeMap = async (game: OpenGame, walk: Walk) => {
    const look = lookOf(game, walk)
    const { parts, act } = game
    act('open-scene-by-id', MAP)
    walk.does('waits for the map')
    await mapIsOpen(parts)
    // On a phone its verbs are in the bar as long as the sheet is shut.
    act('select-placement', 'p-owl')
    await look('map: picked')
    for (const page of ['brush', 'layers', 'selected']) {
      act('sheet-page', page)
      await look(`map: ${page}`)
    }
    act('select-placement', 'p-owl')
    await look('map: a person')
    act('edit-zones', '')
    await look('map: zones')
  }
  const seeGuestAndStart = async (game: OpenGame, walk: Walk) => {
    const look = lookOf(game, walk)
    const { parts } = game
    const { _guest_view: guest } = parts
    parts._router.setView('guest')
    for (const [place, stage] of GUEST_STAGES) {
      guest.showStage(stage, 'Mia')
      await look(`guest: ${place}`)
    }
    parts._router.setView('welcome')
    // A row that is only there for a game that is gone.
    parts._welcome_view.setRecentProjects([GONE_GAME, ...TOLD_GAMES], 3, true)
    for (const isOver of [false, true]) {
      parts._welcome_view.setKeptRun({ who: 'Mia', isOver })
      await look(`start page: ${isOver ? 'nobody waits any more' : 'a place is kept'}`)
    }
  }
  return tourOf(size, {
    'the world and the game': {
      'the world and how a game begins': seeWorldAndGame,
      'what is in a game': (game, walk) => seeSections(game, walk, GAME_SECTIONS.slice(HALF_OF_SECTIONS)),
    },
    'the library': {
      'people and things in the library': inLibrary((...way) => seeLists(...way, ['characters', 'things'])),
      'graphics in the library': inLibrary((...way) => seeLists(...way, ['graphics'])),
      'some chosen and none yet in the library': inLibrary(seeChosenAndNone),
    },
    'a map, a guest and the start': { 'a map': seeMap, 'a guest and the start': seeGuestAndStart },
  })
}

/** Shows a dialog over the window, has it looked at and closes it. With `closed`, twice, and the first is noted there. */
function openerOf(see: Look, { window }: OpenGame, walk: Walk, closed?: Map<string, WeakRef<object>>) {
  const openOnce = async (present: () => void): Promise<Adw.Dialog | null> => {
    present()
    let dialog: Adw.Dialog | null = window.get_visible_dialog()
    for (let i = 0; i < 40 && !dialog; i++) {
      await pause(25)
      settle()
      dialog = window.get_visible_dialog()
    }
    return dialog
  }
  const closeIt = (dialog: Adw.Dialog) => {
    dialog.force_close()
    settle()
  }
  return async (name: string, present: () => void) => {
    walk.at(name, 'opens')
    const first = await openOnce(present)
    walk.does('is looked at')
    await see(name, first)
    walk.does('closes')
    if (!first) return
    if (!closed) {
      closeIt(first)
      return
    }
    closed.set(name, new WeakRef(first))
    closeIt(first)
    // Once more: somebody may hold the last one, and that is fine.
    const second = await openOnce(present)
    if (second) closeIt(second)
  }
}

function lanternIn(parts: Parts): Picture {
  const lantern = parts._projectStore.pictures.read({ spriteSetId: 'kitchen', spriteId: 94 })
  if (!lantern) throw new Error('the kitchen has no lantern')
  return lantern
}

/** The page to draw on, in all the ways one comes to it. */
async function seeDrawing({ window, parts }: OpenGame, open: ReturnType<typeof openerOf>): Promise<void> {
  const lantern = lanternIn(parts)
  await open('draw a picture', () => void drawPicture(parts._projectStore, window, () => {}))
  await open('a new ground', () => {
    const tile = { rows: Array.from({ length: 16 }, () => 'l'.repeat(16)), colours: { l: '#d2702f' } }
    const look = (edge: GroundEdge) => pictureOf(withEdge(tile, edge))
    void presentNewGround(window, { name: 'My ground', ground: null, pictureOf: look })
  })
  // The lantern stands on a map and is an item: much to say below its name.
  await open('draw on a picture', () => {
    void drawOn(parts._projectStore, window, { spriteSetId: 'kitchen', spriteId: 94 })
  })
  await open('how a picture moves', () => {
    const moves = movesInGame(parts._projectStore, { spriteSetId: 'kitchen', spriteId: 94 })
    if (!moves) throw new Error('the lantern cannot move')
    const around = { tile: { width: 16, height: 16 }, ground: null, hero: null }
    // With the longest of its words, as the nail has them.
    const own = () => [{ picture: lantern, ms: 200 }]
    const start = { picture: lantern, moves: { ...moves, own }, around, isGround: false, canDrawSteps: true }
    presentMovement(window, new MovementChoice(start))
  })
  await open('the steps of a picture', () => {
    const store = parts._projectStore
    const well = { spriteSetId: 'garden', spriteId: 200 }
    const { path, data } = store.resource?.spriteSets.get(well.spriteSetId) ?? {}
    const place = (path && data && wholePicture({ path, data }, well)) || well
    const steps = stepsOn(store, place)
    if (!steps?.list().length) steps?.begin()
    while ((steps?.list().length ?? 8) < 8) steps?.add('picture')
    void drawOn(store, window, place)
  })
  await open('what the assistant proposes', () => {
    const store = parts._projectStore
    const place = { spriteSetId: 'garden', spriteId: 188 }
    const change = packedChange({ cells: [[0, 0, '#d2504f']] })
    const folder = proposalFolder(new KeptGames().claim(store.resource?.path ?? '') ?? '')
    const proposal = {
      called: 'kitchen#94',
      place,
      why: 'With a red corner, as in the village',
      width: 16,
      height: 16,
    }
    writeJsonFile(join(folder, 'p1.json'), { ...proposal, change, whole: change, at: 1 })
    void drawOn(store, window, place)
  })
  await open('what the assistant proposes for a figure', () => {
    const store = parts._projectStore
    const change = packedChange({ cells: [[7, 4, '#d2504f']] })
    const folder = proposalFolder(new KeptGames().claim(store.resource?.path ?? '') ?? '')
    const picture = (spriteId: number) => ({
      place: { spriteSetId: 'people-child', spriteId },
      change,
      whole: change,
    })
    const proposal = { called: 'people-child', why: 'With a red hat, as in the village', width: 16, height: 16 }
    const more = Array.from({ length: 11 }, (_, id) => picture(id + 1))
    writeJsonFile(join(folder, 'p2.json'), { ...proposal, ...picture(0), more, at: 2 })
    void drawLook(store, window, 'people-child')
  })
  await open('all that the assistant proposes', () => listProposals(parts._projectStore, window))
  await open('draw a figure', () => {
    void drawFigure(parts._projectStore, window, { id: 'hero', spriteSetId: 'people-child' })
  })
  await open('draw a hat', () => {
    const pictures = ['Front', 'Side', 'Back'].map((name) => ({ name }))
    void drawPicture(parts._projectStore, window, () => {}, { name: 'Child', pictures, keep: async () => null })
  })
}

/**
 * Every dialog the window opens over a page. With `closed`, each is opened once more after it closed, and what is
 * noted there is free to go then, or something holds it.
 */
export function tourOfDialogs(see: Look, size?: Size, closed?: Map<string, WeakRef<object>>): Tour {
  const seeOverTheWorld = async (game: OpenGame, walk: Walk) => {
    const open = openerOf(see, game, walk, closed)
    const { window, parts, act } = game
    act('mode', 'world')
    act('select-scene', MAP)
    await open('find', () => act('find'))
    await open('new map', () => act('new-map'))
    await open('size of a map', () => act('map-size'))
    const [gone] = parts._projectStore.mapDatas()
    parts._projectStore.deleted.keep({
      kind: 'map',
      reference: { id: 'gone' },
      mapData: gone,
      followedBy: [],
      wasLedTo: true,
    } as never)
    await open('deleted maps', () => act('deleted', 'maps'))
    const cave = () => ({ name: 'Cave', deletedAt: Date.now(), picture: new Gtk.Image(), bringBack: () => true })
    await open('deleted games', () => presentDeleted(window, 'Deleted games', [cave()], 'In the bin'))
    const missing = { mapsGone: ['Forest'], placesTaken: ['Cave'], hasNoPicture: true, lacksSomething: true }
    await open('what is not back', () =>
      tellWhatIsMissing(window, 'Forest', [
        ...notMendedWords({ tiles: 2, things: 1, doorsNowhere: 1, isCutOff: true }),
        ...notReturnedWords(missing),
      ]),
    )
    await open('a game that did not open', () => offerEarlierDays(window, 'It did not open', () => {}))
    await open('earlier days', () =>
      presentEarlierDays(window, {
        days: [{ changedAt: 1, keptAt: 2, mapCount: 1, mapId: null, files: [] }],
        writeTo: () => false,
        onOpen: () => {},
      }),
    )
  }
  const seeOverFriends = async (game: OpenGame, walk: Walk) => {
    const open = openerOf(see, game, walk, closed)
    const { window, act } = game
    act('mode', 'world')
    // Its description is read from its files, in the language of who looks.
    recordRecentProject({ ...EXAMPLE, caption: '', sceneCount: 1 })
    await open('recent games', () => act('open-recent-projects'))
    await open('together', () => act('share-session'))
    await open('keys', () => act('show-help-overlay'))
    await open('the way back', () => void askWayBack(window, { who: 'Mia' }, true))
    await open('join', () => new JoinDialog().present(window))
    await open('stop playing along', () => buildStopPlayingDialog(true).present(window))
    await open('keep playing', () => {
      const [aliveAt, friends] = [Date.now(), [{ name: 'Ben' }]]
      // The longer of its two texts.
      const run = { gameName: 'Runaway Harvest', aliveAt, friends, isBuilding: true, save: { savedAt: null } }
      void askToPlayOn(window, run)
    })
    // The one with the longest words.
    await open('friends are still playing', () => void askToEndForFriends(window, 'from-start'))
    await open('preferences', () => {
      const dialog = new PreferencesDialog()
      dialog.setUiTierService(new UiTierService())
      dialog.setEditorDefaults(new EditorDefaultsService())
      dialog.setAudioSettings(new PlayerOptionsService())
      dialog.setCollabIdentity(new CollabIdentityService())
      dialog.setCoachMarks(new CoachMarksService(), new PlayerOptionsService())
      dialog.present(window)
    })
  }
  const seeOverThePlayers = async (opened: OpenGame, walk: Walk) => {
    const open = openerOf(see, opened, walk, closed)
    const { window, parts, act } = opened
    const game = parts._game_view
    act('mode', 'game')
    await open('start map', () => game._pickStartMap())
    await open('hero', () => game._pickHero())
    await open('further player', () => game._pickMoreHero(2))
    await open('what can be carried', () => act('carried-things'))
    await open('only this one', () => askWhichPainted(window, 'Barrel', 3, () => {}))
    await open('language', () => game._addLanguage())
  }
  const seeOverTheItems = async (opened: OpenGame, walk: Walk) => {
    const open = openerOf(see, opened, walk, closed)
    const { window, parts, act } = opened
    const game = parts._game_view
    act('mode', 'game')
    await open('new item', () => game._editItem(null))
    await open('item', () => act('edit-item', 'cookie'))
    await open('clothes', () => act('edit-item', 'apron'))
    await open('texts', () => game.openTexts('de'))
    await open('choose a picture', () => {
      const options = pictureOptions(parts._projectStore)
      const { sprites = [] } = parts._projectStore.resource?.spriteSets.get('kitchen')?.data ?? {}
      void presentPicturePicker(window, {
        ...options,
        sets: [{ value: 'kitchen', label: 'Kitchen' }],
        load: options.pictureSheet,
        current: { setId: 'kitchen', data: { type: 'visual', spriteId: sprites.at(-1)?.id } },
        isFor: 'thing',
        onPick: () => {},
      })
    })
    await open(
      'where to draw',
      () =>
        void askWhere(window, {
          picture: lanternIn(parts),
          ground: null,
          why: 'This picture is in the game 915 times.',
        }),
    )
  }
  const seeOverTheDrawing = async (game: OpenGame, walk: Walk) => {
    game.act('mode', 'game')
    await seeDrawing(game, openerOf(see, game, walk, closed))
  }
  const seeOverTheTasks = async (game: OpenGame, walk: Walk) => {
    const open = openerOf(see, game, walk, closed)
    const { window, act } = game
    act('mode', 'game')
    await open('routine', () => act('edit-routine', 'cake-needs'))
    await open('credit', () => act('edit-credit', 'harvest-pictures'))
    await open('task', () => {
      const task = { id: 'find-the-cat', title: 'Find the cat' }
      const languages = { default: 'en', others: ['de'], plain: 'en' }
      const nothing = () => {}
      presentTaskDialog(
        window,
        { task, index: 0, count: 2, neverDone: true, languages, refOptions: {} } as never,
        { save: nothing, move: nothing, remove: nothing, openThings: nothing },
        { justTurnedOn: true },
      )
    })
  }
  const seeOverPeopleAndThings = async (game: OpenGame, walk: Walk) => {
    const open = openerOf(see, game, walk, closed)
    const { window, parts, act } = game
    act('mode', 'library')
    act('library-chip', 'characters')
    await open('new person', () => act('new-character'))
    await open('animation', () => act('new-animation', ''))
    const child = pointedFigure(await loadPictureSheet(parts._projectStore.resource?.spriteSets.get('people-child')))
    await open(
      'hand and head',
      () => child && presentFigurePoints(window, child, { save: () => {}, watch: () => () => {} }),
    )
    await open('look of a person', () => act('new-spriteset'))
    act('library-chip', 'things')
    await open('speed of several', () => presentSpeedOfMany(window, [2, 4], () => {}))
    await open('new thing', () => act('new-thing'))
  }
  const seeNewThings = async (game: OpenGame, walk: Walk, templates: ReturnType<typeof offeredTemplates>) => {
    const open = openerOf(see, game, walk, closed)
    const { parts, act } = game
    act('mode', 'library')
    act('library-chip', 'things')
    for (const template of templates) {
      await open(`new ${template.id}`, () => parts._library_view.objectsView.presentNewThing(template))
    }
  }
  const seeOverGraphics = async (game: OpenGame, walk: Walk) => {
    const open = openerOf(see, game, walk, closed)
    const { window, parts, act } = game
    act('mode', 'library')
    act('library-chip', 'graphics')
    await open('add graphics', () => act('add-graphics'))
    await open('own graphics', () => act('new-tileset'))
    await open('draw to paint', () => act('draw-tiles'))
    act('open-tileset', MAP)
    await atRest(window)
    await open('ground brushes', () => act('edit-terrains', ''))
    await open('new ground brush', () => act('edit-terrains', 'new'))
    const tiles = parts._library_view.tilesView
    tiles._selectedSpriteId = 1
    await open('shape of a tile', () => tiles._presentShapeEditor())
  }
  const openMap = async ({ parts, act }: OpenGame, walk: Walk) => {
    act('open-scene-by-id', MAP)
    walk.does('waits for the map')
    return await mapIsOpen(parts)
  }
  const seeOverAMap = async (game: OpenGame, walk: Walk) => {
    const open = openerOf(see, game, walk, closed)
    const { window, parts, act } = game
    const map = await openMap(game, walk)
    const hut = hutOf({ columns: 3, rows: 3, door: 1 })
    const place = await keepPiece(parts._projectStore, { tiles: tilesIn(hut, 16), columns: 3, above: 1 })
    await open('pull it larger', () => {
      if (place) void pullLarger(parts._projectStore, window, place, { look: 0, onKept() {}, onGone() {} })
    })
    await open('music of a map', () => act('map-music'))
    await open('mood of a map', () => act('map-mood', ''))
    await open('ground of a map', () => act('map-ground'))
    await open('zone', () => parts._scene_editor_view._openZoneSettings(map.zones[0].id))
  }
  const seeOverItsActions = async (game: OpenGame, walk: Walk) => {
    const open = openerOf(see, game, walk, closed)
    const { window, act } = game
    await openMap(game, walk)
    await open('door', () =>
      presentDoorTargetDialog(
        window,
        {
          maps: [{ id: MAP, name: 'Forest', subtitle: '' }],
          projectResource: null,
          currentTargetMapId: MAP,
          doorBack: 'offered',
          room: { about: 'With a bed', picture: null, isFirst: true, make: () => {} },
        } as never,
        () => {},
        () => {},
      ),
    )
    await open('add action', () => presentAddActionDialog(window, { depth: 0 }, () => {}))
    await open('levels of a list', () => presentWayBackDialog(window, ['Sign', 'Ask: Rest? › Yes'], () => {}))
    act('select-placement', 'p-owl')
    // On a phone it is on a sheet that is shut.
    act('sheet-page', 'selected')
    await atRest(window)
    await open('only there when', () => named(window, PRESENCE_ROW_NAME)?.activate())
    // The last ones still slide away, and are held until then.
    await until(() => !hasDialog(window))
  }
  const templates = offeredTemplates()
  const half = Math.ceil(templates.length / 2)
  return tourOf(size, {
    'the world': { 'the world': seeOverTheWorld, 'friends and the app': seeOverFriends },
    'the game': {
      'who plays': seeOverThePlayers,
      'items and texts': seeOverTheItems,
      'the page to draw on': seeOverTheDrawing,
      tasks: seeOverTheTasks,
    },
    'people and things': { 'people and things': seeOverPeopleAndThings },
    'every new thing': {
      'the first new things': (game, walk) => seeNewThings(game, walk, templates.slice(0, half)),
      'the other new things': (game, walk) => seeNewThings(game, walk, templates.slice(half)),
    },
    'graphics and a map': {
      graphics: seeOverGraphics,
      'a map': seeOverAMap,
      'doors and actions': seeOverItsActions,
    },
  })
}
