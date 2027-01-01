import {
  type Area,
  changeBetween,
  drawingOf,
  emptyPicture,
  leftToTake,
  packedChange,
  type Picture,
  type PixelChange,
  ProposalState,
  withChange,
} from '@pixelrpg/drawing'

import { deleteFile } from '../services/file-io.ts'
import {
  answerFile,
  changeOf,
  isSamePlace,
  type Proposal,
  type ProposalAnswer,
  readAnswer,
} from '../services/proposals.ts'
import type { Asked } from './asked.ts'
import { gone, paperOver, readOf, seenAt } from './keep-instead.ts'
import { inWords } from './looks.ts'
import { NumberedFiles } from './numbered-files.ts'
import type { Paper } from './papers.ts'
import { type Answer, Refusal } from './tool.ts'
import type { Workbench } from './workbench.ts'

/** It stands beside the picture, on a phone in up to three lines. */
const LONGEST_WHY = 90

/** What the assistant proposes for pictures of a game, beside the game, with what the person said to it. */
export class KeptProposals extends NumberedFiles<Proposal> {
  protected readonly letter = 'p'
  protected readonly kind = { name: 'proposal', madeBy: '"keep_picture" with "propose_for"' }

  override keep(proposal: Proposal): string {
    const older = this.names().filter((name) => isSamePlace(this.find(name).place, proposal.place))
    // First the new one: its number is above all there are, so no name means two proposals.
    const name = super.keep(proposal)
    for (const one of older) this.drop(one)
    return name
  }

  override drop(name: string): void {
    const folder = this.folder()
    super.drop(name)
    if (folder) deleteFile(answerFile(folder, name))
  }

  answerTo(name: string): ProposalAnswer {
    const folder = this.folder()
    return folder ? readAnswer(folder, name) : { state: ProposalState.Open }
  }
}

/** Shows `paper` to the person beside the picture `called`, and changes nothing. */
export async function proposed(bench: Workbench, paper: Paper, called: string, asked: Asked): Promise<Answer> {
  const why = asked.neededText('why').replace(/\s+/g, ' ').trim() || asked.refuse('why', 'is empty')
  if (why.length > LONGEST_WHY) asked.refuse('why', `has ${why.length} letters, and there is room for ${LONGEST_WHY}`)
  const { found, place, now, next, change } = await paperOver(bench, paper, called, 'propose_for')
  const name = bench.proposals.keep({
    ...{ called: found, place, why },
    ...{ width: now.width, height: now.height },
    change: packedChange(change),
    whole: packedChange(changeBetween(emptyPicture(now), next)),
    at: Date.now(),
  })
  return {
    text:
      `Proposed as ${name} for "${found}", ${seenAt(bench, place)}. Nothing is changed: the person sees it when they ` +
      `draw on that picture in the maker. {"proposal": "${name}"} says what they did with it.`,
  }
}

export function withdrawn({ proposals }: Workbench, name: string): Answer {
  const { called } = proposals.find(name)
  const { state } = proposals.answerTo(name)
  proposals.drop(name)
  const isIn = state === ProposalState.Taken || state === ProposalState.Part
  return { text: `"${name}" for "${called}" is not shown any more.${isIn ? ' What was taken of it stays.' : ''}` }
}

/** What the person did with it, for whoever asks: nobody can tell a model by itself. */
export function answerTo(bench: Workbench, name: string): Answer {
  const proposal = bench.proposals.find(name)
  const { called, place, why } = proposal
  const now = readOf(bench, place) ?? gone(called)
  const [change, whole] = [changeOf(proposal.change, proposal), changeOf(proposal.whole, proposal)]
  if (!change || !whole || now.width !== proposal.width || now.height !== proposal.height) {
    throw new Refusal(`"${name}" does not fit "${called}" any more. Propose again for it as it is now.`)
  }
  const { state, wish } = bench.proposals.answerTo(name)
  const isAsIs = changeBetween(now, withChange(emptyPicture(now), whole)).cells.length === 0
  const said = wish && `The person says what should be different: "${wish.words}"${whereWords(wish.part)}.`
  const text = [
    `"${name}" for "${called}" ("${why}"): ${stateWords(state, isAsIs, countWords(change, now))}`,
    ...(said ? [said, 'Propose again for the same picture; it takes the place of this one.'] : []),
    ...(isIn(state) && !isAsIs ? ['As it is now:', inWords([{ name: called, drawing: drawingOf(now) }], null)] : []),
  ]
  return { text: text.join('\n') }
}

const isIn = (state: ProposalState) => state === ProposalState.Taken || state === ProposalState.Part

function stateWords(state: ProposalState, isAsIs: boolean, count: string): string {
  switch (state) {
    case ProposalState.Taken:
      return isAsIs ? 'taken as it is.' : `taken, and drawn on besides. ${count}`
    case ProposalState.Part:
      return `a part of it was taken. ${count}`
    case ProposalState.TurnedDown:
      return 'turned down.'
    default:
      return 'neither taken nor turned down yet. It is seen when the person draws on that picture in the maker.'
  }
}

function countWords(change: PixelChange, now: Picture): string {
  const [all, left] = [change.cells.length, leftToTake(change, now).cells.length]
  return left === all ? 'Nothing of it is there any more.' : `${all - left} of its ${all} pixels are there.`
}

function whereWords(part: Area | null): string {
  if (!part) return ''
  const { row, column, width, height } = part
  return `, and marked row ${row}-${row + height - 1} column ${column}-${column + width - 1}`
}
