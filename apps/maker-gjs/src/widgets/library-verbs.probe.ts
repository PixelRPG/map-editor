/** The widget half of `library-verbs.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import type { EntityDefinition, GameProjectData } from '@pixelrpg/engine'

import type { LibraryChip } from '../services/library-chip.ts'
import { loadLibraryPage } from '../services/library-page-store.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { scaffoldProjectFrom } from '../services/project-scaffold.ts'
import { loadStarterPacks } from '../services/starter-pack-catalog.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { openWindow } from './application-window.probe.ts'
import type { LibraryView } from './library-view.ts'
import type { AddGraphicsDialog } from './tiles/add-graphics-dialog.ts'

type Methods = Record<string, (...told: unknown[]) => unknown>

/** The window's parts around the Library. */
interface Parts {
  _projects: { ctx: { adoptProject(p: unknown): void; setProject(p: unknown): void } }
  _library_view: LibraryView
  _scene_editor_view: object
  _castCtl: object
  _objectsCtl: object
  _hand: object
  _mapPictures: object
  _projectStore: { mapSheets: object; comingSheets: object }
  _scenes: object
  _router: { setView(view: string): void; readonly currentView: string | null }
  _toasts: { _liveToasts: Set<Adw.Toast> }
}

/** A game of its own, because the window saves at once: the starter game and somebody beside the hero. */
export function newGame(): string {
  const folder = `${GLib.dir_make_tmp('pixelrpg-library-XXXXXX')}/game`
  scaffoldProjectFrom(`${TEMPLATES_ROOT}/blank-starter`, folder)
  const path = `${folder}/game-project.json`
  const data = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path)[1])) as GameProjectData
  const hero = data.entityLibrary?.find(({ id }) => id === 'hero')
  if (hero) data.entityLibrary?.push({ ...hero, id: 'granny', name: 'Granny $& Co' })
  GLib.file_set_contents(path, JSON.stringify(data))
  return path
}

/** What a toast says, which wraps its words itself on a phone. */
export function wordsOf(toast: Adw.Toast | undefined): string | null {
  const wrapped = toast?.get_custom_title() as Gtk.Label | null | undefined
  return wrapped?.get_text() ?? toast?.get_title() ?? null
}

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

async function until(isThere: () => boolean): Promise<void> {
  const end = GLib.get_monotonic_time() + 5_000_000
  while (!isThere() && GLib.get_monotonic_time() < end) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    settle()
  }
  if (!isThere()) throw new Error('That did not come')
}

/** A window on the World page of a game; `map`: as if that map was open. What the Library asks of the others is noted, and not done. */
export async function openLibrary({
  isFullView = true,
  map = null as string | null,
  game = newGame() as string | null,
} = {}) {
  const { window, internals } = openWindow()
  window.present()
  settle()
  internals._uiTier.fullView = isFullView
  const parts = internals as unknown as Parts
  const { castView, objectsView, tilesView } = parts._library_view
  parts._router.setView('world')
  const project = game ? await loadProjectAsAtlas(game) : null
  if (project) {
    parts._projects.ctx.adoptProject(project)
    parts._projects.ctx.setProject(project)
    await until(() => castView.activeItemId !== '' && objectsView.activeItemId !== '' && tilesView.activeItemId !== '')
  }
  const scene = { id: map }
  Object.defineProperty(parts._scenes, 'currentSceneId', { get: () => scene.id })

  const asked: unknown[][] = []
  const note = (who: string, owner: object, answers: Record<string, unknown>) => {
    for (const [name, answer] of Object.entries(answers)) {
      ;(owner as Methods)[name] = (...told) => {
        asked.push([`${who}.${name}`, ...told.filter((one) => typeof one !== 'function' && one !== undefined)])
        return typeof answer === 'function' ? answer(...told) : answer
      }
    }
  }
  note('cast', castView, {
    presentNewCharacterDialog: undefined,
    focusCharacter: undefined,
    focusCharacterBySheet: true,
    presentNewAnimationForSheet: true,
    popupAnimationMenu: true,
    deleteCharacter: undefined,
  })
  note('things', objectsView, { focusObject: undefined, deleteThing: undefined, presentNewThing: undefined })
  note('tiles', tilesView, {
    presentAppearanceImportDialog: undefined,
    presentTilesetImportDialog: undefined,
    presentAddGraphicsDialog: undefined,
    focusTileset: undefined,
    focusAppearance: undefined,
    editTerrains: undefined,
    setStarterPackBusy: undefined,
  })
  note('hand', parts._hand, { placeThing: undefined })
  note('pictures', parts._mapPictures, {
    import: undefined,
    draw: undefined,
    pullLarger: undefined,
    paintWith: undefined,
  })
  note('objects', parts._objectsCtl, { createFromTemplate: undefined, toggleCastMember: undefined, refresh: undefined })
  note('people', parts._castCtl, { refresh: async () => {} })
  note('map', parts._scene_editor_view, {
    loadTileset: undefined,
    showTilesOf: undefined,
    setStarterPackBusy: undefined,
    showAddedTileset: undefined,
  })

  /** Runs an action; answers what was asked of whom, where that led and what was said. */
  const act = (name: string, target?: string) => {
    asked.length = 0
    parts._router.setView('world')
    parts._library_view.chip = 'characters'
    return there(() => window.activateAction('win', name, target))
  }
  const there = (go: () => void) => {
    const before = new Set(parts._toasts._liveToasts)
    asked.length = 0
    go()
    settle()
    return {
      asked: [...asked],
      page: parts._router.currentView === 'library' ? parts._library_view.chip : parts._router.currentView,
      said: [...parts._toasts._liveToasts].filter((toast) => !before.has(toast)).length,
    }
  }
  const standOnMap = () => Object.defineProperty(parts._router, 'currentView', { configurable: true, value: 'map' })

  return {
    window,
    project,
    asked,
    act,
    there,
    scene,
    standOnMap,
    note,
    parts,
    chip: () => parts._library_view.chip,
    pick: (chip: LibraryChip) => {
      parts._library_view.chip = chip
    },
    page: (view: 'world' | 'library') => {
      parts._router.setView(view)
      settle()
    },
    library: () => project?.resource.data.entityLibrary ?? [],
    setLibrary: (all: EntityDefinition[]) => {
      if (project) project.resource.data.entityLibrary = all
    },
    remembered: () => loadLibraryPage(game ?? ''),
    isFullView: () => internals._uiTier.fullView,
    toasts: () => [...parts._toasts._liveToasts],
    close: () => window.destroy(),
  }
}

type Opened = Awaited<ReturnType<typeof openLibrary>>

/** Asks for a copy of `id` and answers the question for its name with `name`, or calls it off. */
export async function copyOf(at: Opened, action: 'copy-character' | 'copy-thing', id: string, name: string | null) {
  const before = new Set(at.library().map((one) => one.id))
  const toasts = new Set(at.toasts())
  at.window.activateAction('win', action, id)
  settle()
  const dialog = at.window.get_visible_dialog() as Adw.AlertDialog | null
  if (!dialog) return null
  const entry = dialog.extraChild as Gtk.Entry
  const question = {
    heading: dialog.heading,
    offered: entry.text,
    button: dialog.get_response_label('rename'),
  }
  at.asked.length = 0
  if (name !== null) entry.text = name
  dialog.emit('response', name === null ? 'cancel' : 'rename')
  // The promise of the question, and the refresh of the list after it.
  for (let i = 0; i < 5; i++) await Promise.resolve()
  settle()
  const made = at.library().filter((one) => !before.has(one.id))
  const toast = at.toasts().find((one) => !toasts.has(one))
  const result = { question, made, asked: [...at.asked], said: wordsOf(toast) }
  toast?.emit('button-clicked')
  dialog.force_close()
  settle()
  return { ...result, afterUndo: at.library().length - before.size }
}

/** The dialog behind the "+" beside the tilesets of the open map, over a map with the sheets `village` and `garden`. */
export async function moreTiles(
  at: Opened,
  takesOff: 'off' | 'painted' | 'gone',
  sheets: readonly { id: string; name: string; tiles?: number }[] = [
    { id: 'village', name: 'The $& village' },
    { id: 'garden', name: 'Garden' },
  ],
) {
  const offer = { undo: () => {}, left: () => null }
  at.note('sheets', at.parts._projectStore.mapSheets, {
    of: () => sheets,
    takeOff: takesOff === 'off' ? offer : null,
    has: takesOff === 'painted',
  })
  at.window.activateAction('win', 'add-tiles')
  const shown = () => at.window.get_visible_dialog() as AddGraphicsDialog | null
  await until(() => shown() !== null)
  const dialog = shown() as AddGraphicsDialog
  const did: string[] = []
  const close = dialog.close.bind(dialog)
  dialog.close = () => {
    did.push('closed')
    return close()
  }
  dialog.keepOnMap = (id, onMap) => void did.push(`kept ${id} of ${onMap.length}`)
  const { _rows } = dialog as unknown as { _rows: Map<string, Adw.ActionRow> }
  return { dialog, did, listed: [..._rows.values()].map((row) => row.title) }
}

/** A pack with tiles and one with figures, as the app has them. */
export function packs(): { tiles: string; figure: string } {
  const named = (isFigure: boolean) => loadStarterPacks().find(({ pack }) => Boolean(pack.figure) === isFigure)?.pack.id
  return { tiles: named(false) ?? '', figure: named(true) ?? '' }
}
