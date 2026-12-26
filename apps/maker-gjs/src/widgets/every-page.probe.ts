/** The way through every page and dialog of the window, for the probes that look at all of them. A new dialog is listed here. */

import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { stillAlive } from '@pixelrpg/gjs/live-count'
import { PRESENCE_ROW_NAME, presentAddActionDialog, presentWayBackDialog } from '@pixelrpg/gjs'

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
import type { CastView } from './cast-view.ts'
import type { LibrarySearch } from './library-search.ts'
import type { ObjectsView } from './objects-view.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { offerEarlierDays, presentEarlierDays } from './earlier-days-dialog.ts'
import { notMendedWords, notReturnedWords, presentDeleted, tellWhatIsMissing } from './deleted-parts-dialog.ts'
import { presentSpeedOfMany } from './speed-of-many.ts'
import { PreferencesDialog } from './preferences-dialog.ts'
import { presentDoorTargetDialog } from './scene-editor/door-target-dialog.ts'

/** Told of each place while it is open: its name, and the window or the dialog. `null` for a dialog that did not open. */
export type Look = (place: string, root: Gtk.Widget | null) => void | Promise<void>

export interface Parts {
  _projectStore: ProjectStore
  _loadedProject: LoadedProject | null
  _projects: { load(path: string): Promise<string>; remember(): void }
  _winActions: { activate_action(name: string, value: GLib.Variant | null): void }
  _game_view: Gtk.Widget & {
    _pickStartMap(): void
    _pickHero(): void
    _addLanguage(): void
    _editItem(row: null): void
    openTexts(code: string): void
  }
  _library_view: {
    navigation: Adw.NavigationSplitView
    castView: CastView
    objectsView: ObjectsView
    tilesView: { _selectedSpriteId: number; _presentShapeEditor(): void }
  }
  _scene_editor_view: {
    populateFromProject(project: LoadedProject, sceneId: string): Promise<void>
    _openZoneSettings(id: string): void
    _mapData: { zones: { id: string }[] } | null
  }
  _atlas_view: { _atlas: { selectedId: string | null } }
}

export function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 300 && context.iteration(false); i++);
}

/** The game that is open, one of the templates. */
export const GAME = 'zelda-like'

interface Size {
  readonly width: number
  readonly height: number
}

const DESK: Size = { width: 1280, height: 800 }

export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function openGame({ width, height }: Size = DESK) {
  const { window, internals } = openWindow()
  window.set_default_size(width, height)
  window.present()
  const parts = internals as unknown as Parts
  // Not into the list of the person who runs this.
  parts._projects.remember = () => {}
  // A copy: some dialogs write what one does in them at once.
  const folder = mkdtempSync(join(tmpdir(), 'names-'))
  for (const part of ['game-project.json', 'maps', 'spritesets']) {
    cpSync(join(TEMPLATES_ROOT, GAME, part), join(folder, part), { recursive: true })
  }
  await parts._projects.load(join(folder, 'game-project.json'))
  settle()
  const act = (name: string, value?: string) => {
    parts._winActions.activate_action(name, value === undefined ? null : GLib.Variant.new_string(value))
    settle()
  }
  const close = () => {
    window.destroy()
    rmSync(folder, { recursive: true, force: true })
  }
  return { window, parts, act, close }
}

function named(root: Gtk.Widget, name: string): Gtk.Widget | null {
  if (root.get_name() === name && root.get_mapped()) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = named(child, name)
    if (found) return found
  }
  return null
}

/** A map with people, zones and music. */
const MAP = 'kokiri-forest'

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

/**
 * The lists beside the canvas are filled once the engine is up. Without a graphics card
 * (CI) it gives up after 20 s, so they are filled here then. A map that is not there is an
 * error, or its pages would be looked at empty and found in order.
 */
export async function mapIsOpen(parts: Parts): Promise<{ zones: { id: string }[] }> {
  const view = parts._scene_editor_view
  for (let i = 0; i < 60 && !view._mapData; i++) await pause(50)
  if (!view._mapData && parts._loadedProject) await view.populateFromProject(parts._loadedProject, MAP)
  await pause(500)
  settle()
  if (!view._mapData) throw new Error(`The map ${MAP} did not open`)
  return view._mapData
}

/** The lists of the Library, one entry of each, a word that finds nothing, and the pages of a game that has none yet. */
async function seeLibrary(
  parts: Parts,
  act: (name: string, value?: string) => void,
  look: (place: string) => void | Promise<void>,
): Promise<void> {
  const { navigation, castView, objectsView, tilesView } = parts._library_view
  const see = async (place: string) => {
    await pause(100)
    settle()
    await look(`library: ${place}`)
  }
  const lists = [
    { chip: 'characters', list: castView, entries: [['open-character', 'npc-forest-child']] },
    { chip: 'things', list: objectsView, entries: [['open-object', 'sign']] },
    {
      chip: 'graphics',
      list: tilesView,
      entries: [
        ['open-tileset', MAP],
        ['open-appearance', 'scientist'],
      ],
    },
  ]
  for (const { chip, list, entries } of lists) {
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
  for (const { chip, list, id } of [
    { chip: 'characters', list: castView, id: 'npc-forest-child' },
    { chip: 'things', list: objectsView, id: 'sign' },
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

/** Every page of the window, the start page first. */
export async function seePages(see: Look, size?: Size): Promise<void> {
  const { window, parts, act, close } = await openGame(size)
  const look = (place: string) => see(place, window)
  await look('world')
  for (const section of GAME_SECTIONS) {
    act('mode', 'game')
    act('game-section', section)
    await look(`game: ${section}`)
  }
  act('mode', 'library')
  await seeLibrary(parts, act, look)
  act('open-scene-by-id', MAP)
  await mapIsOpen(parts)
  // On a phone its verbs are in the bar as long as the sheet is shut.
  act('select-placement', 'p-npc-forest-child')
  await look('map: picked')
  for (const page of ['brush', 'layers', 'selected']) {
    act('sheet-page', page)
    await look(`map: ${page}`)
  }
  act('select-placement', 'p-npc-forest-child')
  await look('map: a person')
  act('edit-zones', '')
  await look('map: zones')
  close()
}

/**
 * Every dialog the window opens over a page. With `twice`, each is opened once more after it closed, and what
 * comes back are the dialogs that stay in memory once they are closed.
 */
export async function seeDialogs(see: Look, size?: Size, twice = false): Promise<string[]> {
  const { window, parts, act, close } = await openGame(size)
  const closed = new Map<string, WeakRef<object>>()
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
  const open = async (name: string, present: () => void) => {
    const first = await openOnce(present)
    await see(name, first)
    if (!first) return
    if (!twice) {
      closeIt(first)
      return
    }
    closed.set(name, new WeakRef(first))
    closeIt(first)
    // Once more: somebody may hold the last one, and that is fine.
    const second = await openOnce(present)
    if (second) closeIt(second)
  }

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
  await open('recent games', () => act('open-recent-projects'))
  await open('together', () => act('share-session'))
  await open('keys', () => act('show-help-overlay'))
  await open('the way back', () => void askWayBack(window, { who: 'Mia' }, true))
  await open('join', () => new JoinDialog().present(window))
  await open('preferences', () => {
    const dialog = new PreferencesDialog()
    dialog.setUiTierService(new UiTierService())
    dialog.setEditorDefaults(new EditorDefaultsService())
    dialog.setAudioSettings(new PlayerOptionsService())
    dialog.setCollabIdentity(new CollabIdentityService())
    dialog.setCoachMarks(new CoachMarksService(), new PlayerOptionsService())
    dialog.present(window)
  })

  const game = parts._game_view
  act('mode', 'game')
  await open('start map', () => game._pickStartMap())
  await open('hero', () => game._pickHero())
  await open('language', () => game._addLanguage())
  await open('new item', () => game._editItem(null))
  await open('item', () => act('edit-item', 'potion'))
  await open('texts', () => game.openTexts('de'))
  await open('routine', () => act('edit-routine', 'snail-race-1b96df43'))
  await open('credit', () => act('edit-credit', 'link-graphics'))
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

  act('mode', 'library')
  act('library-chip', 'characters')
  await open('new person', () => act('new-character'))
  await open('animation', () => act('new-animation', ''))
  await open('look of a person', () => act('new-spriteset'))
  act('library-chip', 'things')
  await open('speed of several', () => presentSpeedOfMany(window, [2, 4], () => {}))
  await open('new thing', () => act('new-thing'))
  for (const template of offeredTemplates()) {
    await open(`new ${template.id}`, () => parts._library_view.objectsView.presentNewThing(template))
  }
  act('library-chip', 'graphics')
  await open('add graphics', () => act('add-graphics'))
  await open('own graphics', () => act('new-tileset'))
  act('open-tileset', MAP)
  await pause(500)
  settle()
  await open('ground brushes', () => act('edit-terrains', ''))
  await open('new ground brush', () => act('edit-terrains', 'new'))
  const tiles = parts._library_view.tilesView
  tiles._selectedSpriteId = 1
  await open('shape of a tile', () => tiles._presentShapeEditor())

  act('open-scene-by-id', MAP)
  const map = await mapIsOpen(parts)
  await open('music of a map', () => act('map-music'))
  await open('mood of a map', () => act('map-mood', ''))
  await open('zone', () => parts._scene_editor_view._openZoneSettings(map.zones[0].id))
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
  act('select-placement', 'p-npc-forest-child')
  // On a phone it is on a sheet that is shut.
  act('sheet-page', 'selected')
  await pause(100)
  settle()
  await open('only there when', () => named(window, PRESENCE_ROW_NAME)?.activate())
  // The last ones still slide away.
  await pause(500)
  // One for as long as the window is there.
  closed.delete('together')
  const kept = await stillAlive(closed)
  close()
  return kept
}
