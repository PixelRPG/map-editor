import type { EntityDefinition, GameProjectData } from '@pixelrpg/engine'

import { duplicateMapName } from './project-store-maps.ts'
import type { ProjectStore } from './project-store.ts'
import { sheetsNamedIn } from './sheet-users.ts'

/** Who of the library looks like that, in any of their states. */
export function whoLooksLike(
  { entityLibrary = [] }: Pick<GameProjectData, 'entityLibrary'>,
  spriteSetId: string,
): EntityDefinition[] {
  return entityLibrary.filter(({ components, states }) => sheetsNamedIn([components, states ?? []]).has(spriteSetId))
}

type FigureStore = Pick<
  ProjectStore,
  'resource' | 'pictures' | 'comingSheets' | 'findEntity' | 'upsertEntity' | 'items' | 'upsertItem'
>

/**
 * Give the figure `id` a copy of the sheet `spriteSetId` it wears, so what is
 * drawn there changes nobody else. What it can put on still fits: clothes are
 * drawn for a look, and the copy is another one. Answers the new sheet, `null`
 * when it could not be stored; the store has said so then.
 */
export async function giveOwnSheet(store: FigureStore, id: string, spriteSetId: string): Promise<string | null> {
  const { resource } = store
  const now = store.pictures.readSheet(spriteSetId)
  const name = store.findEntity(id)?.name
  if (!resource || !now || !name) return null
  const names = [...resource.spriteSets.values()].map(({ data }) => data.name)
  const data = {
    ...structuredClone(now.data),
    id: 'own-figure',
    // The list of looks would have two that nobody can tell apart.
    name: names.includes(name) ? duplicateMapName(name, names, '%s') : name,
  }
  const added = await store.comingSheets.import({ sourcePath: '', image: now.image, data }, { isShown: true })
  const entity = store.findEntity(id)
  if (!added || !entity || store.resource !== resource) return null
  const inIt = <T>(parts: T): T =>
    JSON.parse(
      JSON.stringify(parts, (key, value: unknown) =>
        key === 'spriteSetId' && value === spriteSetId ? added.id : value,
      ),
    ) as T
  // First, or somebody would stand there without their clothes for a moment.
  for (const item of store.items()) {
    const sheets = item.look?.sheets ?? []
    const worn = sheets.find(({ figure }) => figure === spriteSetId)
    if (worn)
      store.upsertItem({ ...item, look: { ...item.look, sheets: [...sheets, { ...worn, figure: added.id }] } }, item)
  }
  const states = entity.states && { states: inIt(entity.states) }
  store.upsertEntity({ ...entity, components: inIt(entity.components), ...states }, 'game', entity)
  return added.id
}
