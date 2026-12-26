/** The widget half of `names.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Adw from '@girs/adw-1'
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
import type { ObjectsView } from './objects-view.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { offerEarlierDays, presentEarlierDays } from './earlier-days-dialog.ts'
import { notMendedWords, notReturnedWords, presentDeleted, tellWhatIsMissing } from './deleted-parts-dialog.ts'
import { messagesOf } from './dialog-messages.ts'
import { PreferencesDialog } from './preferences-dialog.ts'
import { presentDoorTargetDialog } from './scene-editor/door-target-dialog.ts'
import { loudMenuButtons, unnamedControls } from './unnamed-controls.probe.ts'

export { hasDisplay } from './display.probe.ts'
export { canReadNames, unnamedControls } from './unnamed-controls.probe.ts'

/** Place → the controls without a name there, and the menu buttons whose tip is in the way. Only places that have any. */
export type Unnamed = Record<string, string[]>

interface Parts {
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
  _library_view: { objectsView: ObjectsView; tilesView: { _selectedSpriteId: number; _presentShapeEditor(): void } }
  _scene_editor_view: {
    populateFromProject(project: LoadedProject, sceneId: string): Promise<void>
    _openZoneSettings(id: string): void
    _mapData: { zones: { id: string }[] } | null
  }
  _atlas_view: { _atlas: { selectedId: string | null } }
}

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 300 && context.iteration(false); i++);
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function openGame() {
  const { window, internals } = openWindow()
  window.set_default_size(1280, 800)
  window.present()
  const parts = internals as unknown as Parts
  // Not into the list of the person who runs this.
  parts._projects.remember = () => {}
  // A copy: some dialogs write what one does in them at once.
  const folder = mkdtempSync(join(tmpdir(), 'names-'))
  for (const part of ['game-project.json', 'maps', 'spritesets']) {
    cpSync(join(TEMPLATES_ROOT, 'zelda-like', part), join(folder, part), { recursive: true })
  }
  await parts._projects.load(join(folder, 'game-project.json'))
  settle()
  const act = (name: string, value?: string) => {
    parts._winActions.activate_action(name, value === undefined ? null : GLib.Variant.new_string(value))
    settle()
  }
  const found: Unnamed = {}
  // The hidden pages are walked each time: a control is told once, at the first place it was seen.
  const told = new Set<string>()
  const look = (place: string, root: Gtk.Widget = window) => {
    const list = [...new Set([...unnamedControls(root), ...loudMenuButtons(root)])].filter((path) => !told.has(path))
    for (const path of list) told.add(path)
    if (list.length > 0) found[place] = list
  }
  const close = () => {
    window.destroy()
    rmSync(folder, { recursive: true, force: true })
  }
  return { window, parts, act, look, found, close }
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

/** Every page of the window, the start page first. */
export async function unnamedOnPages(): Promise<Unnamed> {
  const { parts, act, look, found, close } = await openGame()
  look('world')
  for (const section of GAME_SECTIONS) {
    act('mode', 'game')
    act('game-section', section)
    look(`game: ${section}`)
  }
  act('mode', 'library')
  for (const chip of ['characters', 'things', 'graphics']) {
    act('library-chip', chip)
    await pause(100)
    settle()
    look(`library: ${chip}`)
  }
  act('open-scene-by-id', MAP)
  await mapIsOpen(parts)
  for (const page of ['brush', 'layers', 'selected']) {
    act('sheet-page', page)
    look(`map: ${page}`)
  }
  act('select-placement', 'p-npc-forest-child')
  look('map: a person')
  act('edit-zones', '')
  look('map: zones')
  close()
  return found
}

export interface Dialogs {
  /** A dialog that did not open is told as one, too. */
  readonly unnamed: Unnamed
  /** The dialogs that stay in memory once they are closed. */
  readonly kept: string[]
  /** The dialogs that cover the messages of the window and have no place of their own for them. */
  readonly mute: string[]
}

/** Every dialog the window opens over a page. */
export async function lookAtDialogs(): Promise<Dialogs> {
  const { window, parts, act, look, found, close } = await openGame()
  const closed = new Map<string, WeakRef<object>>()
  const mute: string[] = []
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
    if (!first) {
      found[name] = ['did not open']
      return
    }
    look(name, first)
    if (!(first instanceof Adw.AlertDialog) && !messagesOf(first)) mute.push(name)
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
  await open('only there when', () => named(window, PRESENCE_ROW_NAME)?.activate())
  // The last ones still slide away.
  await pause(500)
  // One for as long as the window is there.
  closed.delete('together')
  const kept = await stillAlive(closed)
  close()
  return { unnamed: found, kept, mute }
}
