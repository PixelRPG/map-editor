import { type ComponentData, pieceOfSprite, type SpriteRef } from '@pixelrpg/engine'

import { spriteCalled, whatIsOn } from '../picture-names.ts'
import { standingCell } from '../workbench.ts'
import { refuse } from './faults.ts'
import { namesLike } from './near-words.ts'
import type { Work } from './work.ts'

const NEW_PICTURE = 'For a new one: "draw" it on a paper, then "keep_picture".'
const NEW_FIGURE =
  'For a new one: "draw" it from below, above and the side, "make_set" makes it walk, and "keep_picture" brings it into the game.'

/** One picture of a sheet: `"garden#188"` by its number, `"garden:Sign"` by its name. */
export function pictureAsked(name: string, at: string, { sheets, names }: Work): SpriteRef {
  const [, id = '', sign, rest = ''] = /^([^#:]+)([#:])(.+)$/.exec(name.trim()) ?? []
  if (!sign) return refuse(at, `expected one picture, "garden#188" or "garden:Sign", not "${name}"`)
  const data = sheets.get(id)?.data
  if (!data) return refuse(at, `the game has no sheet "${id}". Sheets: ${namesLike(id, [...sheets.keys()])}`)
  const spriteId = spriteCalled(data, sign, rest)
  if (spriteId === undefined)
    return refuse(at, `there is no picture "${name}". ${whatIsOn({ id, data })} ${NEW_PICTURE}`)
  const piece = pieceOfSprite(data, spriteId)?.piece
  if (piece && piece.columns * piece.rows > 1) {
    names.draft.notes.push(`"${name}" is one tile of a larger picture, and only that tile is seen.`)
  }
  return { spriteSetId: id, spriteId }
}

/** What somebody or something looks like: a figure by its sheet, or one picture. */
export function lookAsked(name: string, at: string, work: Work): ComponentData {
  if (/[#:]/.test(name)) return { type: 'visual', ...pictureAsked(name, at, work) }
  const data = work.sheets.get(name)?.data
  if (data?.kind === 'character') {
    return { type: 'visual', spriteSetId: name, spriteId: standingCell(data, 'down'), animationId: 'idle-down' }
  }
  if (data) return refuse(at, `"${name}" is a sheet with many pictures. Say which, "${name}#0"`)
  const figures = [...work.sheets].flatMap(([id, sheet]) => (sheet.data?.kind === 'character' ? [id] : []))
  return refuse(at, `the game has no figure "${name}". Figures: ${namesLike(name, figures)}. ${NEW_FIGURE}`)
}

/** The words {@link lookAsked} takes for it. */
export const lookSaid = ({ spriteSetId, spriteId, animationId }: ComponentData): string =>
  animationId === undefined ? `${spriteSetId}#${spriteId}` : String(spriteSetId)
