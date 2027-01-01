import { leftToTake, type PixelChange, type Size } from '@pixelrpg/drawing'
import type { ProposalSource } from '@pixelrpg/gjs'

import { CLOTHES_SIDES } from './clothes-drawing.ts'
import { tilesOf } from './picture-edits.ts'
import type { ProjectStore } from './project-store.ts'
import { type ClothesOnFigure, type DrawnPlace, Proposals, type ProposalThere } from './proposals.ts'

/** What the assistant proposes for this picture, for the page it is drawn on. A copy made for one place brings that of its picture along. */
export function proposedForPicture(projectPath: string, drawn: DrawnPlace, size: Size): ProposalSource {
  const proposals = new Proposals(projectPath)
  return onPage(proposals, [tilesOf(drawn.place)[0]], () => proposals.for(drawn, size))
}

/** The same for a figure; `spriteIds` are the pictures on the page, and it may be for others of the sheet, too. */
export function proposedForFigure(
  { pictures }: Pick<ProjectStore, 'pictures'>,
  projectPath: string,
  spriteSetId: string,
  { spriteIds, size, copyOf }: { readonly spriteIds: readonly number[]; readonly size: Size; readonly copyOf?: string },
): ProposalSource {
  const proposals = new Proposals(projectPath)
  const read = () => proposals.forFigure(spriteSetId, size, copyOf)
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

/**
 * The same for clothes, side by side on the page. `places` are their pictures where they are drawn on in the
 * game; without them they are on paper still, and the page takes all sides itself.
 */
export function proposedForClothes(
  { pictures }: Pick<ProjectStore, 'pictures'>,
  projectPath: string,
  clothes: ClothesOnFigure,
  { size, there }: { readonly size: Size; readonly there?: { spriteSetId: string; places: readonly number[] } },
): ProposalSource {
  const proposals = new Proposals(projectPath)
  const read = () => proposals.forClothes(clothes, size)
  const source = onPage(
    proposals,
    CLOTHES_SIDES.map((_side, at) => at),
    read,
  )
  if (!there) return source
  const { spriteSetId, places } = there
  return {
    ...source,
    takeAll(id) {
      const proposal = read()
      if (!proposal || idOf(proposal) !== id) return false
      const left = places.map((spriteId, side) => {
        const now = pictures.read({ spriteSetId, spriteId })
        return [spriteId, now ? leftToTake(proposal.changes.get(side) ?? NOTHING, now) : NOTHING] as const
      })
      return pictures.changeAll(spriteSetId, new Map(left)) !== null
    },
  }
}

/** A name comes again after a proposal was withdrawn. */
const idOf = ({ name, at }: ProposalThere) => `${name} ${at}`

function onPage(proposals: Proposals, spriteIds: readonly number[], find: () => ProposalThere | null): ProposalSource {
  const shown = new Map<string, ProposalThere>()
  return {
    read() {
      const there = find()
      if (!there) return null
      const id = idOf(there)
      shown.set(id, there)
      // Whoever has it before them needs no line that says so.
      proposals.tell(there.at)
      const { why, changes, answer } = there
      const wish = answer.wish && { ...answer.wish, at: Math.max(0, spriteIds.indexOf(answer.wish.spriteId ?? -1)) }
      return { id, why, changes: spriteIds.map((one) => changes.get(one) ?? NOTHING), answer: { ...answer, wish } }
    },
    answer(id, { state, wish }) {
      const said = wish && { words: wish.words, part: wish.part, spriteId: spriteIds[wish.at] }
      const { name = '', copy } = shown.get(id) ?? {}
      proposals.answer(name, { state, ...(said ? { wish: said } : {}), ...(copy ? { place: copy } : {}) })
    },
    follow: (changed) => proposals.follow(changed),
  }
}
