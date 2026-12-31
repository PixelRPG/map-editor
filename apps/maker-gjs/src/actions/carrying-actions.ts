import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'

import type { GroundCell } from '../services/ground-cell.ts'
import type { PictureRef } from '../services/sheet-users.ts'
import { addAction } from './action-registry.ts'

export interface CarryingContext {
  /** Show everything of the game that could be carried. */
  presentList(): void
  /** Let the hero carry the chosen thing, or no longer. */
  toggleChosen(): void
  /** Make a thing to carry of what is painted on a cell of the open map. */
  carryPainted(cell: GroundCell, picture: PictureRef): void
}

/**
 * What there is about carrying. The answer is `win.carry-placement`: its state is that of the chosen
 * thing, and it is off for one that cannot be carried, so that the menu leaves the entry out.
 */
export function installCarrying(group: Gio.SimpleActionGroup, ctx: CarryingContext): Gio.SimpleAction {
  const list = new Gio.SimpleAction({ name: 'carried-things' })
  list.connect('activate', () => ctx.presentList())
  addAction(group, list)

  const chosen = Gio.SimpleAction.new_stateful('carry-placement', null, GLib.Variant.new_boolean(false))
  chosen.set_enabled(false)
  chosen.connect('activate', () => ctx.toggleChosen())
  addAction(group, chosen)

  const painted = Gio.SimpleAction.new('carry-tile', GLib.VariantType.new('(siisi)'))
  painted.connect('activate', (_a, parameter) => {
    if (!parameter) return
    const [layerId, tileX, tileY, spriteSetId, spriteId] = parameter.deepUnpack() as [
      string,
      number,
      number,
      string,
      number,
    ]
    ctx.carryPainted({ layerId, tileX, tileY }, { spriteSetId, spriteId })
  })
  addAction(group, painted)
  return chosen
}
