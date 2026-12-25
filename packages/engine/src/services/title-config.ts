import { isProjectRelativePath } from '../types/data/SoundEntry.ts'
import type { TitleConfig } from '../types/GameStartupConfig.ts'
import type { FileReference } from '../types/reference/index.ts'

/** A title with nothing left open. */
export interface ResolvedTitle {
  readonly skip: boolean
  readonly image: FileReference | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isTitleImage(value: unknown): value is FileReference {
  return isRecord(value) && value.type === 'image' && typeof value.id === 'string' && isProjectRelativePath(value.path)
}

/** What a game opens with. A value that is not usable counts as absent; never throws, whatever the file holds. */
export function resolveTitle(title: TitleConfig | undefined): ResolvedTitle {
  const given: Record<string, unknown> = isRecord(title) ? title : {}
  return { skip: given.skip === true, image: isTitleImage(given.image) ? given.image : null }
}

/** `title` as a project keeps it: only what says something, `null` when nothing does. */
export function storedTitle(title: TitleConfig | null | undefined): TitleConfig | null {
  const { skip, image } = resolveTitle(title ?? undefined)
  return skip || image ? { ...(skip ? { skip } : {}), ...(image ? { image } : {}) } : null
}

/** What a load reports about `startup.title`, one line each. Nothing here stops the project from opening. */
export function titleWarnings(title: unknown): string[] {
  if (title === undefined) return []
  if (!isRecord(title)) return ['title is not an object']
  const warnings: string[] = []
  if (title.skip !== undefined && typeof title.skip !== 'boolean') warnings.push('title.skip must be true or false')
  if (title.image !== undefined && !isTitleImage(title.image)) {
    warnings.push('title.image must be an image reference inside the project directory')
  }
  return warnings
}
