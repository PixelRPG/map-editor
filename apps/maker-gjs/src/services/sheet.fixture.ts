import type { SpriteSetData, SpriteSetResource } from '@pixelrpg/engine'

/** What the store asks of the sheet of an open game when somebody edits it. */
type EditedSheet = Pick<SpriteSetResource, 'data' | 'takeMovement'>

/** Stands in for a sheet of an open game in a spec that draws nothing of it. */
export const sheetOf = (data: SpriteSetData): EditedSheet => ({ data, takeMovement: () => false })
