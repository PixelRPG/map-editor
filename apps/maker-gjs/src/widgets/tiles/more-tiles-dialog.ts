import type Gtk from '@girs/gtk-4.0'
import { GdkSpriteSetResource, type StarterPackCard } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { LoadedProject } from '../../services/project-loader.ts'
import { type MapSheet, type SheetFit, sheetsNotOnMap } from '../../services/map-sheets.ts'
import { loadTilesetPacks } from '../../services/starter-pack-catalog.ts'
import { shelfModel } from '../../services/starter-packs.ts'
import { AddGraphicsDialog } from './add-graphics-dialog.ts'

/** What to say of a sheet whose tiles lie over their neighbours, or leave a gap. */
function fitText(fit: SheetFit): string {
  switch (fit) {
    case 'bigger':
      return _('Bigger tiles')
    case 'smaller':
      return _('Smaller tiles')
    case 'same':
      return ''
  }
}

/**
 * Everything the open map could be painted with and is not yet, to put on it
 * with one tap, and the sheets it has, to take off or to find.
 */
export async function presentMoreTilesDialog(
  parent: Gtk.Widget,
  { resource }: LoadedProject,
  mapId: string,
  onMap: readonly MapSheet[],
  on: {
    sheet(spriteSetId: string): void
    /** Answers whether it is off now: somebody else may have painted with it meanwhile. */
    takeOff(spriteSetId: string): boolean
    /** The sheets the map has by now. */
    onMap(): readonly MapSheet[]
    showTiles(spriteSetId: string): void
    pack(packId: string): void
    import(): void
  },
): Promise<void> {
  const map = resource.maps.get(mapId)?.mapData
  if (!map) return
  const packs = loadTilesetPacks()
  const cards = shelfModel(
    packs.map(({ pack }) => pack),
    new Set((resource.data?.spriteSets ?? []).map(({ id }) => id)),
    new Set((map.spriteSets ?? []).map(({ id }) => id)),
  )
  const sheets = await Promise.all(
    sheetsNotOnMap(resource, map, new Set(cards.map(({ id }) => id))).map(async ({ id, name, fit }) => {
      const set = resource.spriteSets.get(id)
      const gdk = set ? await GdkSpriteSetResource.fromEngineResource(set).catch(() => null) : null
      const preview = gdk?.imageTexture?.texture ?? null
      return { id, name, license: fitText(fit), state: 'attach', preview } satisfies StarterPackCard
    }),
  )
  const dialog = new AddGraphicsDialog()
  dialog.offerForMap(
    sheets,
    cards.map((card, i) => ({ ...card, name: _(card.name), preview: packs[i].preview })),
    onMap,
  )
  dialog.connect('sheet-selected', (_d: AddGraphicsDialog, id: string) => on.sheet(id))
  dialog.connect('pack-selected', (_d: AddGraphicsDialog, id: string) => on.pack(id))
  dialog.connect('sheet-taken-off', (_d: AddGraphicsDialog, id: string) => {
    if (on.takeOff(id)) dialog.close()
    else dialog.keepOnMap(id, on.onMap())
  })
  dialog.connect('tiles-shown', (_d: AddGraphicsDialog, id: string) => on.showTiles(id))
  dialog.connect('import-requested', () => on.import())
  dialog.present(parent)
}
