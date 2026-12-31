import { heroIds } from '@pixelrpg/engine'
import { type FigurePointsHost, type GdkSpriteSetResource, pointedFigure } from '@pixelrpg/gjs'

import { visualOf } from './entity-visuals.ts'
import type { ProjectStore } from './project-store.ts'

/** Where the hand and the head of a figure are, for the page that asks it. Only heroes hold things and wear hats. */
export function figurePoints(
  store: ProjectStore,
  sheetOf: (id: string) => Promise<GdkSpriteSetResource | null>,
): FigurePointsHost {
  return {
    isAsked: (id) => id !== '' && heroSheets(store).has(id),
    read: async (id) => pointedFigure(await sheetOf(id), store.resource?.spriteSets.get(id)?.data),
    change: (id, from, to) => void store.sheets.changePoints(id, from, to),
  }
}

function heroSheets({ data }: ProjectStore): ReadonlySet<string | undefined> {
  if (!data) return new Set()
  const heroes = heroIds(data)
  const worn = (data.entityLibrary ?? []).filter(({ id }) => heroes.has(id)).map((def) => visualOf(def)?.spriteSetId)
  return new Set(worn)
}
