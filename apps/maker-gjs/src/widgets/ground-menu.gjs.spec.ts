import type Gio from '@girs/gio-2.0'
import { describe, expect, it } from '@gjsify/unit'

import type { AskedGround } from '../services/engine-event-bridge.ts'
import type { ProjectStore } from '../services/project-store.ts'
import { openGroundMenu } from './ground-menu.ts'

const data = { id: 's', columns: 2, rows: 1, sprites: [] }
const store = { resource: { spriteSets: new Map([['s', { data, path: 's.json' }]]) } } as unknown as ProjectStore

/** The actions of the menu on a tile, or `null` where none opens. */
function offered(isHouse: boolean): string[] | null {
  const menus: Gio.MenuModel[] = []
  const view = { showGroundMenu: (_x: number, _y: number, model: Gio.MenuModel) => void menus.push(model) }
  const at = { layerId: 'l', coords: { x: 1, y: 1 }, spriteSetId: 's', spriteId: 0, screenPos: { x: 0, y: 0 } }
  openGroundMenu(store, view, { offersFor: () => false }, { ...at, isHouse } as AskedGround)
  const [opened] = menus
  if (!opened) return null
  return Array.from(
    { length: opened.get_n_items() },
    (_all, i) => opened.get_item_attribute_value(i, 'action', null)?.deepUnpack() as string,
  )
}

export default async () => {
  await describe('the menu of the ground', async () => {
    await it('has the verbs of a thing on a house, and none of them on bare ground', async () => {
      const verbs = ['win.copy-placement', 'win.move-placement', 'win.delete-placement']
      const onHouse = offered(true) ?? []
      expect([...onHouse.slice(0, 2), onHouse.at(-1)]).toStrictEqual(verbs)
      expect((offered(false) ?? []).filter((action) => verbs.includes(action))).toStrictEqual([])
    })
  })
}
