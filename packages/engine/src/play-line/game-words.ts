import type { RecordEdit } from '../engine/project-of-run.ts'
import { validateEntityDefinitionDetailed } from '../entity/validate.ts'
import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { SpriteSetFormat } from '../format/SpriteSetFormat.ts'
import { MAX_PICTURE_SIDE, receivedFile } from '../services/received-file.ts'
import {
  ENTITY_REMOVE_KIND,
  ENTITY_UPSERT_KIND,
  FLAG_UPSERT_KIND,
  ITEM_UPSERT_KIND,
  ROUTINE_UPSERT_KIND,
} from '../sync/project-operations.ts'
import { assertProjectPaths, isPlainFilename } from '../sync/project-paths.ts'
import { sanitizeFlags } from '../types/data/FlagData.ts'
import { type GameProjectData, isEntityDefinition, type SpriteSetData } from '../types/data/index.ts'
import { sanitizeItems } from '../types/data/items.ts'
import { sanitizeRoutines } from '../types/data/routines.ts'
import { listIn, nameIn, type Raw, rawOf } from './read.ts'

/**
 * What the leader of a run says of the game while it goes on: what was changed of it since
 * (`edits`), or the whole of it, for whoever has another one.
 */
export type ProjectWord = { readonly edits: readonly RecordEdit[] } | { readonly whole: GameProjectData }

/** A sheet as the leader has it now. */
export interface SheetWord {
  readonly id: string
  readonly data: SpriteSetData
  /** Its picture, a PNG as base64; absent = the leader has none, or a larger one than a run waits for. */
  readonly picture?: string
}

/** A longer picture would hold up the run for whoever gets it: some seconds on a slow line. */
export const MAX_PICTURE_LENGTH = 4 * 1024 * 1024

const isOne = (sanitize: (list: readonly unknown[]) => readonly unknown[]) => (value: unknown) =>
  sanitize([value]).length === 1

/** Somebody who can be built: no component this app does not know. */
const isBuildable = (value: unknown): boolean =>
  isEntityDefinition(value) && validateEntityDefinitionDetailed(value).errors.length === 0

/** Of every edit: the field of its payload, and whether what is in it can be used. */
const EDITS: Readonly<Record<string, readonly [field: string, isGood: (value: unknown) => boolean]>> = {
  [ENTITY_UPSERT_KIND]: ['entity', isBuildable],
  [ENTITY_REMOVE_KIND]: ['entityId', (value) => nameIn(value) !== null],
  [ITEM_UPSERT_KIND]: ['item', isOne(sanitizeItems)],
  [FLAG_UPSERT_KIND]: ['flag', isOne(sanitizeFlags)],
  [ROUTINE_UPSERT_KIND]: ['routine', isOne(sanitizeRoutines)],
}

function editIn(value: unknown): RecordEdit | null {
  const raw = rawOf(value)
  const kind = nameIn(raw?.kind)
  if (kind === null || !Object.hasOwn(EDITS, kind)) return null
  const [field, isGood] = EDITS[kind]
  const content = rawOf(raw?.payload)?.[field]
  // Nothing beside it gets in, such as a `before`: the leader is right.
  return isGood(content) ? ({ kind, payload: { [field]: content } } as unknown as RecordEdit) : null
}

/** Checked like the file of a game, or like what a friend who builds along sends; `null` = nothing a leader says. */
export function projectWordIn(value: unknown): ProjectWord | null {
  const raw = rawOf(value)
  if (!raw) return null
  if (raw.whole !== undefined) return wholeIn(raw)
  const edits = listIn(raw.edits, editIn)
  return edits && { edits }
}

function wholeIn({ whole }: Raw): ProjectWord | null {
  try {
    const project = GameProjectFormat.open(JSON.stringify(whole))
    assertProjectPaths(project)
    return { whole: project }
  } catch {
    return null
  }
}

/** More cells than the largest picture has in tiles of 16 pixels. */
const MAX_CELLS = (MAX_PICTURE_SIDE / 16) ** 2

/** Whether it takes no more to cut the pictures out than any sheet does: each cell becomes one. */
function isCuttable({ columns, rows, spriteWidth, spriteHeight, sprites, margin = 0, spacing = 0 }: SpriteSetData) {
  const isSize = (size: number) => Number.isFinite(size) && size >= 1 && size <= MAX_PICTURE_SIDE
  const isGap = (gap: number) => Number.isFinite(gap) && gap >= 0 && gap <= MAX_PICTURE_SIDE
  return (
    [columns, rows].every((count) => Number.isInteger(count) && isSize(count)) &&
    [spriteWidth, spriteHeight].every(isSize) &&
    [margin, spacing].every(isGap) &&
    Math.max(columns * rows, sprites.length) <= MAX_CELLS
  )
}

/**
 * Checked like a sheet that is brought with a game. Where its picture lies at the leader's nobody asks:
 * the one that came with it is taken, or the one that is here.
 */
export function sheetWordIn(value: unknown): SheetWord | null {
  const raw = rawOf(value)
  if (!raw || !isPlainFilename(raw.id)) return null
  try {
    const sheet = SpriteSetFormat.open(JSON.stringify(raw.data))
    if (!isCuttable(sheet)) return null
    const data = sheet.image ? { ...sheet, image: { ...sheet.image, path: 'missing.png' } } : sheet
    const isGood = receivedFile('sheet.png', 'picture', raw.picture) !== null
    return { id: raw.id, data, ...(isGood && { picture: raw.picture as string }) }
  } catch {
    return null
  }
}
