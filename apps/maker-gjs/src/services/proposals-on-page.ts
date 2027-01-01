import { leftToTake, type PixelChange, type Size } from '@pixelrpg/drawing'
import type { ProposalSource } from '@pixelrpg/gjs'

import { type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'
import { Proposals, type ProposalThere } from './proposals.ts'

/** What the assistant proposes for this picture, for the page it is drawn on. */
export function proposedForPicture(projectPath: string, place: PicturePlace | PiecePlace, size: Size): ProposalSource {
  const proposals = new Proposals(projectPath)
  return onPage(proposals, [tilesOf(place)[0]], () => proposals.for(place, size))
}

/** The same for a figure; `spriteIds` are the pictures on the page, and it may be for others of the sheet, too. */
export function proposedForFigure(
  { pictures }: Pick<ProjectStore, 'pictures'>,
  projectPath: string,
  spriteSetId: string,
  { spriteIds, size }: { readonly spriteIds: readonly number[]; readonly size: Size },
): ProposalSource {
  const proposals = new Proposals(projectPath)
  const read = () => proposals.forFigure(spriteSetId, size)
  return {
    ...onPage(proposals, spriteIds, read),
    takeAll(id) {
      const there = read()
      if (!there || idOf(there) !== id) return false
      const left = [...there.changes].map(([spriteId, change]) => {
        const now = pictures.read({ spriteSetId, spriteId })
        return [spriteId, now ? leftToTake(change, now) : NOTHING] as const
      })
      return pictures.changeAll(spriteSetId, new Map(left)) !== null
    },
  }
}

const NOTHING: PixelChange = { cells: [] }

/** A name comes again after a proposal was withdrawn. */
const idOf = ({ name, at }: ProposalThere) => `${name} ${at}`

function onPage(proposals: Proposals, spriteIds: readonly number[], find: () => ProposalThere | null): ProposalSource {
  const names = new Map<string, string>()
  return {
    read() {
      const there = find()
      if (!there) return null
      const id = idOf(there)
      names.set(id, there.name)
      // Whoever has it before them needs no line that says so.
      proposals.tell(there.at)
      const { why, changes, answer } = there
      const wish = answer.wish && { ...answer.wish, at: Math.max(0, spriteIds.indexOf(answer.wish.spriteId ?? -1)) }
      return { id, why, changes: spriteIds.map((one) => changes.get(one) ?? NOTHING), answer: { ...answer, wish } }
    },
    answer(id, { state, wish }) {
      const said = wish && { words: wish.words, part: wish.part, spriteId: spriteIds[wish.at] }
      proposals.answer(names.get(id) ?? '', { state, ...(said ? { wish: said } : {}) })
    },
    follow: (changed) => proposals.follow(changed),
  }
}
