import type Gtk from '@girs/gtk-4.0'
import { GdkSpriteSetResource, type StarterPackCard } from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import { coverOfDrawn } from '../../services/drawn-cover.ts'
import type { LoadedProject } from '../../services/project-loader.ts'
import { type MapSheet, offeredSheets, type SheetFit, sheetsNotOnMap } from '../../services/map-sheets.ts'
import { loadTilesetPacks, packCards } from '../../services/starter-pack-catalog.ts'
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
    draw(): void
  },
): Promise<void> {
  const map = resource.maps.get(mapId)?.mapData
  if (!map) return
  const cards = packCards(loadTilesetPacks(), resource.data?.spriteSets, map.spriteSets ?? [])
  const others = offeredSheets(sheetsNotOnMap(resource, map, new Set(cards.map(({ id }) => id))))
  const sheets = await Promise.all(
    others.map(async ({ id, name, fit }) => {
      const set = resource.spriteSets.get(id)
      const gdk = set ? await GdkSpriteSetResource.fromEngineResource(set).catch(() => null) : null
      const preview = gdk?.imageTexture?.texture ?? null
      const cover = gdk ? coverOfDrawn(id, gdk.data) : undefined
      return { id, name, license: fitText(fit), state: 'attach', preview, cover } satisfies StarterPackCard
    }),
  )
  const dialog = new AddGraphicsDialog()
  dialog.offerForMap(sheets, cards, onMap)
  dialog.connect('sheet-selected', (_d: AddGraphicsDialog, id: string) => on.sheet(id))
  dialog.connect('pack-selected', (_d: AddGraphicsDialog, id: string) => on.pack(id))
  dialog.connect('sheet-taken-off', (_d: AddGraphicsDialog, id: string) => {
    if (on.takeOff(id)) dialog.close()
    else dialog.keepOnMap(id, on.onMap())
  })
  dialog.connect('tiles-shown', (_d: AddGraphicsDialog, id: string) => on.showTiles(id))
  dialog.connect('import-requested', () => on.import())
  dialog.connect('draw-requested', () => on.draw())
  dialog.present(parent)
}
