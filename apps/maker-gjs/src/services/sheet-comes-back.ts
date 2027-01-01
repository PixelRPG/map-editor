import type { DeletedPart } from './deleted-parts.ts'
import type { ProjectStore } from './project-store.ts'
import { sheetsDrawnOn, sheetsNamedIn } from './sheet-users.ts'

type Store = Pick<ProjectStore, 'comingSheets' | 'data' | 'deletedSheets' | 'resource'>

/**
 * Bring the sheets back that `part` draws with and that were deleted after it:
 * a sheet nothing draws with can go, also when a deleted map is full of it.
 * One whose id is another sheet by now stays away. `false` when another game
 * is open by the time they are loaded.
 */
export async function bringItsSheetsBack(store: Store, part: DeletedPart): Promise<boolean> {
  const { resource } = store
  const drawn = part.kind === 'map' ? sheetsDrawnOn(part.mapData) : sheetsNamedIn(part)
  const isThere = (id: string) => store.data?.spriteSets?.some((ref) => ref.id === id)
  for (const { sheet } of store.deletedSheets.toBringBack()) {
    if (drawn.has(sheet.id) && !isThere(sheet.id)) await store.comingSheets.bringBack(sheet.id)
    if (store.resource !== resource) return false
  }
  return true
}
