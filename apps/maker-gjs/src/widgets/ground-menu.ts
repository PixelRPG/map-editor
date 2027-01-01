import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { gettext as _ } from 'gettext'

import { canDrawOn } from '../services/draw-on-picture.ts'
import type { AskedGround } from '../services/engine-event-bridge.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { wholePicture } from '../services/whole-picture.ts'
import type { CarriedThings } from './carried-things.ts'
import type { SceneEditorView } from './scene-editor-view.ts'

/** The menu of what is painted on a tile. One with nothing to choose does not open. */
export function openGroundMenu(
  store: Pick<ProjectStore, 'resource'>,
  view: Pick<SceneEditorView, 'showGroundMenu'>,
  carried: Pick<CarriedThings, 'offersFor'>,
  { layerId, coords, spriteSetId, spriteId, screenPos, isHouse }: AskedGround,
): void {
  const { data, path } = store.resource?.spriteSets.get(spriteSetId) ?? {}
  if (!data || !path) return
  const menu = new Gio.Menu()
  const picture = { spriteSetId, spriteId }
  // The words of a thing, in their order.
  if (isHouse) {
    menu.append(_('Copy'), 'win.copy-placement')
    menu.append(_('Move'), 'win.move-placement')
  }
  const offer = (words: string, action: string, target: GLib.Variant) => {
    const entry = Gio.MenuItem.new(words, null)
    entry.set_action_and_target_value(action, target)
    menu.append_item(entry)
  }
  const drawing = (isAlone: boolean) =>
    new GLib.Variant('(siisib)', [layerId, coords.x, coords.y, spriteSetId, spriteId, isAlone])
  if (canDrawOn(data)) offer(_('Draw on this picture'), 'win.draw-on-tile', drawing(false))
  if (canDrawOn(data) && wholePicture({ data, path }, picture)) {
    // Translators: in the menu of a tile that is a part of a larger picture, below "Draw on this picture".
    offer(_('Draw on just this tile'), 'win.draw-on-tile', drawing(true))
  }
  if (carried.offersFor({ layerId, tileX: coords.x, tileY: coords.y }, picture)) {
    const target = new GLib.Variant('(siisi)', [layerId, coords.x, coords.y, spriteSetId, spriteId])
    offer(_('Can be carried'), 'win.carry-tile', target)
  }
  if (isHouse) menu.append(_('Delete'), 'win.delete-placement')
  if (menu.get_n_items() > 0) view.showGroundMenu(screenPos.x, screenPos.y, menu)
}
