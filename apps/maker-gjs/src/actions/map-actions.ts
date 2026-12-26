import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type GObject from '@girs/gobject-2.0'
import { gettext as _ } from 'gettext'
import { addAction } from './action-registry.ts'

/** What the map-CRUD actions need from the window. */
export interface MapActionsContext {
  hasProject(): boolean
  showToast(message: string): void
  /** Open the New map dialog — the atlas FAB's verb. */
  presentNewMap(): void
  /** Create a small map straight away; `floorSpriteId` < 0 leaves the ground empty. */
  createMapWith(name: string, spriteSetId: string, floorSpriteId: number): void
  /** Rename / duplicate / delete the selected atlas card. */
  presentRenameMap(): void
  presentDuplicateMap(): void
  confirmDeleteMap(): void
  /** Show the maps that were deleted, to bring one back. */
  presentDeletedMaps(): void
  /** Point `startup.initialMapId` at the selected map. */
  startHere(): void
  /** Choose the music of the map that is open. */
  presentMapMusic(): void
  presentMapSize(): void
  /** Choose the light of the map `id`; of the one that is open or selected for `''`. */
  presentMapMood(id: string): void
  /** The split view whose `show-sidebar` `win.toggle-map-sidebar` flips. */
  mapSidebarOwner: GObject.Object
  /** F9: hide or show the side panel of the page one is on. */
  toggleSidebar(): void
  /** F6: move the keyboard from the canvas to the side panel and back. */
  nextPane(): void
}

/**
 * The map-level verbs of the World view: create, rename, duplicate,
 * delete, start here, and the music and the mood of the open one. Grouped per noun like `cast` / `tile` /
 * `object` rather than folded into `project:`, which owns the project
 * lifecycle.
 *
 * `new-map` replaces the placeholder `new-scene` the atlas FAB used to
 * fire. The other five act on the card the atlas has selected, so the
 * window keeps their handles and re-checks sensitivity whenever the
 * selection or the map list changes — a verb with no target must be
 * visibly unavailable, not a toast after the fact.
 */
export function installMapActions(
  group: Gio.SimpleActionGroup,
  ctx: MapActionsContext,
): {
  renameMap: Gio.SimpleAction
  duplicateMap: Gio.SimpleAction
  deleteMap: Gio.SimpleAction
  startMap: Gio.SimpleAction
} {
  // No enabled toggling: the FAB lives in the atlas, which is only
  // reachable with a project open, and the MCP bridge can still fire
  // this without one — mirroring `installCastActions`.
  const newMap = new Gio.SimpleAction({ name: 'new-map' })
  newMap.connect('activate', () => {
    if (!ctx.hasProject()) {
      ctx.showToast(_('Open a project first'))
      return
    }
    ctx.presentNewMap()
  })
  addAction(group, newMap)

  // The dialog's answer without the dialog: the keyboard-free path for
  // Control callers and the screenshot driver, which cannot tap a modal.
  const newMapWith = Gio.SimpleAction.new('new-map-with', GLib.VariantType.new('(ssi)'))
  newMapWith.connect('activate', (_a, parameter) => {
    if (!ctx.hasProject()) {
      ctx.showToast(_('Open a project first'))
      return
    }
    const [name, spriteSetId, floor] = (parameter?.deepUnpack() as [string, string, number] | undefined) ?? []
    if (name && spriteSetId && floor !== undefined) ctx.createMapWith(name, spriteSetId, floor)
  })
  addAction(group, newMapWith)

  const renameMap = new Gio.SimpleAction({ name: 'rename-map', enabled: false })
  renameMap.connect('activate', () => ctx.presentRenameMap())
  addAction(group, renameMap)

  const duplicateMap = new Gio.SimpleAction({ name: 'duplicate-map', enabled: false })
  duplicateMap.connect('activate', () => ctx.presentDuplicateMap())
  addAction(group, duplicateMap)

  const deleteMap = new Gio.SimpleAction({ name: 'delete-map', enabled: false })
  deleteMap.connect('activate', () => ctx.confirmDeleteMap())
  addAction(group, deleteMap)

  const deletedMaps = new Gio.SimpleAction({ name: 'deleted-maps' })
  deletedMaps.connect('activate', () => ctx.presentDeletedMaps())
  addAction(group, deletedMaps)

  const startMap = new Gio.SimpleAction({ name: 'start-map', enabled: false })
  startMap.connect('activate', () => ctx.startHere())
  addAction(group, startMap)

  const mapMusic = new Gio.SimpleAction({ name: 'map-music' })
  mapMusic.connect('activate', () => ctx.presentMapMusic())
  addAction(group, mapMusic)

  const mapSize = new Gio.SimpleAction({ name: 'map-size' })
  mapSize.connect('activate', () => ctx.presentMapSize())
  addAction(group, mapSize)

  const mapMood = Gio.SimpleAction.new('map-mood', GLib.VariantType.new('s'))
  mapMood.connect('activate', (_a, parameter) => ctx.presentMapMood(parameter?.get_string()[0] ?? ''))
  addAction(group, mapMood)

  // A PropertyAction carries boolean state, so the header toggle shows
  // whether the sidebar is up without extra plumbing (F9).
  addAction(
    group,
    new Gio.PropertyAction({ name: 'toggle-map-sidebar', object: ctx.mapSidebarOwner, property_name: 'show-sidebar' }),
  )

  for (const [name, run] of [
    ['toggle-sidebar', () => ctx.toggleSidebar()],
    ['next-pane', () => ctx.nextPane()],
  ] as const) {
    const action = new Gio.SimpleAction({ name })
    action.connect('activate', () => run())
    addAction(group, action)
  }

  return { renameMap, duplicateMap, deleteMap, startMap }
}
