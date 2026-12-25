import { type ImageReference, projectPathFrom, type SpriteSetData, type TitleConfig } from '@pixelrpg/engine'

import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** Smaller ones would fill the screen with squares. */
const SMALLEST_SIDE = 64

/** A picture of the project that can stand behind the title page. */
export interface TitleDrawing {
  readonly value: string
  readonly label: string
  /** Seen from the project folder. */
  readonly path: string
}

/** The pictures somebody brought: a sheet that is one picture, and large enough. */
export function titleDrawings(sets: Iterable<SpriteSetData | undefined>): TitleDrawing[] {
  return [...sets].flatMap((set) => {
    if (set?.sprites.length !== 1 || Math.min(set.spriteWidth, set.spriteHeight) < SMALLEST_SIDE) return []
    const path = set.image?.path ? projectPathFrom('spritesets', set.image.path) : null
    return path ? [{ value: set.id, label: set.name, path }] : []
  })
}

/** Change a part of the title page and offer the way back; another person's edit of the other part stays. */
export function editTitle(
  store: Pick<ProjectStore, 'data' | 'title' | 'setTitle'>,
  change: { skip?: boolean; image?: ImageReference | null },
  report: (offer: UndoOffer) => void,
): void {
  const data = store.data
  const before = store.title()
  const put = ({ skip, image }: typeof change) => {
    const next: Record<string, unknown> = { ...store.title() }
    if (skip !== undefined) next.skip = skip
    if (image !== undefined) next.image = image ?? undefined
    return store.setTitle(next as TitleConfig)
  }
  if (!put(change)) return
  const back = {
    ...('skip' in change ? { skip: before?.skip === true } : {}),
    ...('image' in change ? { image: (before?.image ?? null) as ImageReference | null } : {}),
  }
  report({
    undo: () => {
      // The toast can outlive its project.
      if (store.data === data) put(back)
    },
    left: () => {
      const { skip, image } = store.title() ?? {}
      return store.data === data && JSON.stringify(['skip' in change && skip, 'image' in change && image])
    },
  })
}
