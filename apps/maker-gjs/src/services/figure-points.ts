import { type EntityDefinition, heroIds } from '@pixelrpg/engine'
import { type FigurePointsHost, type GdkSpriteSetResource, pointedFigure } from '@pixelrpg/gjs'

import { visualOf } from './entity-visuals.ts'
import type { ProjectStore } from './project-store.ts'

/** Where the hand and the head of a figure are, for the page that asks it: of heroes, and of whoever wears or holds something. */
export function figurePoints(
  store: ProjectStore,
  sheetOf: (id: string) => Promise<GdkSpriteSetResource | null>,
): FigurePointsHost {
  return {
    isAsked: (id) => id !== '' && dressedSheets(store).has(id),
    read: async (id) => pointedFigure(await sheetOf(id), store.resource?.spriteSets.get(id)?.data),
    change: (id, from, to) => void store.sheets.changePoints(id, from, to),
  }
}

function dressedSheets({ data }: Pick<ProjectStore, 'data'>): ReadonlySet<string | undefined> {
  if (!data) return new Set()
  const heroes = heroIds(data)
  const dressed = (data.entityLibrary ?? []).filter((def) => heroes.has(def.id) || hasOutfit(def))
  return new Set(dressed.map((def) => visualOf(def)?.spriteSetId))
}

const hasOutfit = ({ components, states = [] }: EntityDefinition): boolean =>
  [components, ...states.map((state) => state.components ?? [])].some((all) =>
    all.some(({ type }) => type === 'outfit'),
  )
